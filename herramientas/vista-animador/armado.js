// Armado por tipología (armado.json, lo exporta Chassis): reproduce en la vista previa la secuencia de armado
// con la MISMA lógica que scripts/animador.py (generar_armado). Formato: docs/ARMADO_JSON.md
//
//   · unidad  = piezas que viajan juntas (cuerpo, lateral, faldón, entrepaño, cenefa, aplique). Puede colgar de otra
//               («padre»): el lateral va con el cuerpo, la cenefa con su entrepaño.
//   · canal   = un movimiento posible de la unidad: «giro» (sobre un punto y un eje, en grados) o «traslado» (mm).
//               El valor 0 es el mueble ARMADO; «inicio» es cómo está la pieza suelta.
//   · paso    = lista de movimientos, cada uno lleva un canal a un valor («a»). Van uno tras otro, salvo «junto».
//
// Todo va en milímetros y en las coordenadas de Rhino del mueble armado (frente = −Y, arriba = +Z).
import * as THREE from 'three';

export const TIEMPOS = { inicio: 1.0, entre: 0.15, pausa: 0.7, final: 2.5 };   // segundos; igual en animador.py
const suave = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
const cero = c => c.tipo === 'giro' ? 0 : [0, 0, 0];

// ── Línea de tiempo: igual que tiempos_armado() de animador.py ──
export function lineaDeTiempo(a) {
  const T = { ...TIEMPOS, ...(a.tiempos || {}) };
  const canales = new Map();          // «unidad/canal» → { c, valor, tramos }
  for (const u of a.unidades) for (const c of u.canales || [])
    canales.set(u.id + '/' + c.id, { c, valor: c.inicio ?? cero(c), tramos: [] });
  const pasos = [], avisos = [];
  const porId = new Map(a.unidades.map(u => [u.id, u]));
  const cima = id => { for (let k = 0; k < 50 && porId.get(id) && porId.has(porId.get(id).padre); k++) id = porId.get(id).padre; return id; };
  const raiz = (a.unidades.find(u => !u.padre) || {}).id;      // el mueble: lo que se arma primero
  let t = T.inicio;
  for (const p of a.pasos || []) {
    const paso = { nombre: p.nombre || `Paso ${pasos.length + 1}`, texto: p.texto || '', camara: p.camara || null,
                   inicio: t, fin: t, unidades: new Set(), tomas: [], movs: [], cortes: [] };
    let cursor = t, previo = null;
    const porCima = new Map();      // pieza suelta (unidad sin padre que no es el mueble) → lo que se mueve con ella
    for (const m of p.movimientos || []) {
      const k = canales.get(m.unidad + '/' + m.canal);
      if (!k) { avisos.push(`El paso «${paso.nombre}» mueve «${m.unidad}/${m.canal}», que no existe.`); continue; }
      const dur = Math.max(0.1, +(m.duracion ?? 1));
      const ini = m.junto && previo ? previo.ini : cursor;
      const tramo = { ini, fin: ini + dur, de: k.valor, a: m.a };
      paso.movs.push({ m, tramo });                               // para el editor: qué tramo es cada movimiento
      // «camara» en un movimiento: desde ahí la vista cambia a esa (la pone el editor de la vista previa)
      if (m.camara && m.camara.posicion && m.camara.objetivo) paso.cortes.push({ t: ini, camara: m.camara });
      k.tramos.push(tramo);
      k.valor = m.a;
      previo = tramo;
      cursor = Math.max(cursor, tramo.fin + T.entre);
      paso.fin = Math.max(paso.fin, tramo.fin);
      paso.unidades.add(m.unidad);
      const ci = cima(m.unidad);
      if (ci !== raiz) {
        const g = porCima.get(ci) || { inicio: tramo.ini, fin: tramo.fin, unidades: new Set() };
        g.inicio = Math.min(g.inicio, tramo.ini); g.fin = Math.max(g.fin, tramo.fin); g.unidades.add(m.unidad);
        porCima.set(ci, g);
      }
    }
    // Varias piezas sueltas en un mismo paso (los apliques): una toma por pieza, para que la cámara siga a cada una
    paso.tomas = porCima.size > 1 ? [...porCima.values()] : [{ inicio: paso.inicio, fin: paso.fin, unidades: paso.unidades }];
    pasos.push(paso);
    t = paso.fin + T.pausa;
  }
  for (const [id, k] of canales)
    if ([].concat(k.valor).some(v => Math.abs(v) > 1e-6)) avisos.push(`«${id}» no termina en su sitio (queda en ${JSON.stringify(k.valor)}).`);
  const total = (pasos.length ? pasos[pasos.length - 1].fin : T.inicio) + T.final;
  // Unidades que no se ven hasta que empieza su primer movimiento (los productos: estorban mientras se arma)
  const aparecen = new Map();         // unidad → segundo en que aparece
  for (const u of a.unidades) {
    if (!apareceTarde(u)) continue;
    const inis = (u.canales || []).flatMap(c => canales.get(u.id + '/' + c.id).tramos.map(tr => tr.ini));
    if (inis.length && Math.min(...inis) > T.inicio + 1e-6) aparecen.set(u.id, Math.min(...inis));
  }
  return { canales, pasos, total, avisos, aparecen };
}

// «aparece»: true = la unidad está oculta hasta su primer movimiento. Si no se dice, lo hacen los productos
export const apareceTarde = u => u.aparece ?? /^producto/i.test(u.id);

export function valorEn(k, t) {
  let v = k.c.inicio ?? cero(k.c);
  for (const tr of k.tramos) {
    if (t < tr.ini) break;
    const s = suave((t - tr.ini) / (tr.fin - tr.ini));
    v = Array.isArray(tr.a) ? tr.a.map((b, i) => tr.de[i] + (b - tr.de[i]) * s) : tr.de + (tr.a - tr.de) * s;
  }
  return v;
}

// ── Qué pieza del .glb es cada pieza del armado: por su caja en el mueble armado ──
// El .glb de Rhino trae las piezas sin nombre (Mesh_0…), pero están en el mismo sitio que en Chassis.
// cajas: [{ nombre, min:[x,y,z], max:[x,y,z] }] en mm de Rhino. Devuelve Map nombre → unidad, y avisos.
export function emparejar(a, cajas) {
  const TOLERANCIA = 6;               // mm sumados entre las dos esquinas
  const libres = a.piezas.map(p => ({ ...p, usada: false }));
  const unidad = new Map(), sueltas = [];
  const dif = (c, p) => {
    let s = 0;
    for (let i = 0; i < 3; i++) s += Math.abs(c.min[i] - p.caja[0][i]) + Math.abs(c.max[i] - p.caja[1][i]);
    return s;
  };
  // primero las más parecidas, para que dos piezas casi iguales no se roben el sitio
  const pares = [];
  cajas.forEach((c, i) => libres.forEach((p, j) => { const d = dif(c, p); if (d <= TOLERANCIA) pares.push([d, i, j]); }));
  pares.sort((x, y) => x[0] - y[0]);
  const hecha = new Set();
  for (const [, i, j] of pares) {
    if (hecha.has(i) || libres[j].usada) continue;
    hecha.add(i); libres[j].usada = true;
    unidad.set(cajas[i].nombre, libres[j].unidad);
  }
  // Lo que Chassis no listó (producto, por ejemplo) viaja con la pieza que lo sostiene o que toca
  cajas.forEach((c, i) => {
    if (hecha.has(i)) return;
    let mejor = null, nota = Infinity;
    for (const p of a.piezas) {
      let hueco = 0;
      for (let k = 0; k < 3; k++) hueco = Math.max(hueco, p.caja[0][k] - c.max[k], c.min[k] - p.caja[1][k]);
      const debajo = Math.abs(p.caja[1][2] - c.min[2]) < 2 ? -0.5 : 0;      // apoyada encima: gana
      if (hueco + debajo < nota) { nota = hueco + debajo; mejor = p; }
    }
    if (mejor && nota <= 30) unidad.set(c.nombre, mejor.unidad);
    else sueltas.push(c.nombre);
  });
  const avisos = [];
  const sinPar = libres.filter(p => !p.usada).length;
  if (sinPar) avisos.push(`${sinPar} de ${libres.length} piezas del armado no se encontraron en el .glb (¿es el mismo exhibidor?).`);
  if (sueltas.length) avisos.push(`${sueltas.length} piezas del .glb no pertenecen a ninguna unidad: se quedan quietas.`);
  return { unidad, avisos };
}

// ── Escena: un nodo por canal, encadenados, con las piezas colgadas del último ──
// aMundo(p): punto en mm de Rhino → Vector3 de la escena.  aVector(v): vector en mm → Vector3.  aRhino(P): al revés.
export function construir({ escena, piezas, padreOriginal, aMundo, aVector, aRhino, datos }) {
  const linea = lineaDeTiempo(datos);
  const cajas = [...piezas].map(([nombre, obj]) => {
    const b = new THREE.Box3().setFromObject(obj);
    const p = aRhino(b.min), q = aRhino(b.max);
    return { nombre, min: p.map((v, i) => Math.min(v, q[i])), max: p.map((v, i) => Math.max(v, q[i])) };
  });
  const par = emparejar(datos, cajas);
  const avisos = [...linea.avisos, ...par.avisos];

  const nodos = new Map();            // unidad → { primero, ultimo }
  const canales = [];                 // { k, nodo, reposo, eje }
  const pendientes = [...datos.unidades];
  for (let vueltas = 0; pendientes.length && vueltas < 50; vueltas++) {
    for (const u of [...pendientes]) {
      if (u.padre && !nodos.has(u.padre) && datos.unidades.some(x => x.id === u.padre)) continue;   // primero el padre
      pendientes.splice(pendientes.indexOf(u), 1);
      let padre = u.padre && nodos.has(u.padre) ? nodos.get(u.padre).ultimo : escena;
      let primero = null;
      for (const c of (u.canales && u.canales.length ? u.canales : [{ id: '_', tipo: 'traslado' }])) {
        const nodo = new THREE.Object3D();
        nodo.name = `${u.id}/${c.id}`;
        if (c.tipo === 'giro') nodo.position.copy(aMundo(c.punto));
        escena.add(nodo);
        nodo.updateMatrixWorld(true);
        padre.attach(nodo);
        const k = linea.canales.get(u.id + '/' + c.id);
        if (k) canales.push({ k, nodo, reposo: nodo.position.clone(), eje: c.tipo === 'giro' ? aVector(c.eje).normalize() : null });
        primero = primero || nodo;
        padre = nodo;
      }
      nodos.set(u.id, { primero, ultimo: padre });
    }
  }
  escena.updateMatrixWorld(true);
  const colgadas = [];
  for (const [nombre, obj] of piezas) {
    const n = nodos.get(par.unidad.get(nombre));
    if (n) { n.ultimo.attach(obj); colgadas.push(obj); }
  }

  let verTodo = false;                // el editor, al ubicar las piezas sueltas, necesita ver también las ocultas
  const ver = todo => { verTodo = !!todo; };
  const oculta = (id, t) => !verTodo && linea.aparecen.has(id) && t < linea.aparecen.get(id) - 1e-6;
  function posar(t) {
    for (const [id, tA] of linea.aparecen) if (nodos.has(id)) nodos.get(id).primero.visible = !oculta(id, t);
    for (const { k, nodo, reposo, eje } of canales) {
      const v = valorEn(k, t);
      if (eje) nodo.quaternion.setFromAxisAngle(eje, THREE.MathUtils.degToRad(v));
      else nodo.position.copy(reposo).add(aVector(v));
    }
  }

  // Todo en 0 = mueble armado (aunque los pasos, a medio editar, no terminen ahí)
  function armada() {
    for (const { nodo, reposo, eje } of canales) { if (eje) nodo.quaternion.identity(); else nodo.position.copy(reposo); }
  }

  function desarmar() {
    armada();
    escena.updateMatrixWorld(true);
    for (const o of colgadas) padreOriginal.get(o).attach(o);
    for (const n of nodos.values()) n.primero.removeFromParent();
  }

  // Caja de lo que se mueve en un paso (al empezar y al terminar) + el mueble: para que la cámara lo muestre entero
  function cajaDe(i, j) {
    const caja = new THREE.Box3();
    const raiz = datos.unidades.find(u => !u.padre);
    const tomar = (t, ids) => {
      posar(t);
      escena.updateMatrixWorld(true);
      for (const id of ids) if (nodos.has(id) && !oculta(id, t)) caja.expandByObject(nodos.get(id).primero);
    };
    if (i < 0) tomar(0, nodos.keys());
    else if (i >= linea.pasos.length) tomar(Infinity, nodos.keys());
    else {
      const p = linea.pasos[i].tomas[j || 0] || linea.pasos[i];
      tomar(p.inicio, p.unidades);
      // con una toma por pieza la cámara se acerca a esa pieza; si no, entra el mueble entero
      tomar(p.fin, [...p.unidades, ...(raiz && linea.pasos[i].tomas.length < 2 ? [raiz.id] : [])]);
    }
    return caja;
  }

  // Desde dónde mirar el paso i: la dirección de la cámara grabada, a la distancia que deja ver todo lo que se mueve
  // c: número del último cambio de vista alcanzado dentro del paso (−1 = ninguno): ver «cortes»
  function vista(i, camara, tActual, j, c = -1) {
    const pasoV = linea.pasos[i];
    const cam = pasoV ? (c >= 0 && pasoV.cortes[c] ? pasoV.cortes[c].camara : pasoV.camara) : null;
    // «exacta»: la vista guardada tal cual (posición y objetivo), sin reencuadrar
    if (cam && cam.exacta && cam.posicion && cam.objetivo) return { objetivo: aMundo(cam.objetivo), posicion: aMundo(cam.posicion) };
    const caja = cajaDe(i, j);
    posar(tActual);
    if (caja.isEmpty()) return null;
    const esfera = caja.getBoundingSphere(new THREE.Sphere());
    const dir = cam && cam.posicion && cam.objetivo
      ? aMundo(cam.posicion).sub(aMundo(cam.objetivo)).normalize()
      : new THREE.Vector3(-0.55, 0.42, 0.72).normalize();        // tres cuartos desde el frente
    // Toma de una pieza suelta entre varias (un aplique): si queda al otro lado del mueble, la cámara pasa a ese lado
    const paso = linea.pasos[i];
    if (paso && paso.tomas.length > 1 && c < 0) {
      const raiz = datos.unidades.find(u => !u.padre);
      const mueble = new THREE.Box3(), pieza = new THREE.Box3();
      posar(Infinity);
      escena.updateMatrixWorld(true);
      if (raiz && nodos.has(raiz.id)) mueble.expandByObject(nodos.get(raiz.id).primero);
      for (const id of paso.tomas[j || 0].unidades) if (nodos.has(id)) pieza.expandByObject(nodos.get(id).primero);
      posar(tActual);
      if (!mueble.isEmpty() && !pieza.isEmpty()) {
        const lado = pieza.getCenter(new THREE.Vector3()).sub(mueble.getCenter(new THREE.Vector3()));
        lado.y = 0;
        if (lado.length() > 0.02) {
          lado.normalize();
          const hacia = dir.dot(lado);
          if (hacia < 0) dir.addScaledVector(lado, -2 * hacia).normalize();
        }
      }
    }
    const mitadV = THREE.MathUtils.degToRad(camara.fov / 2);
    const mitad = Math.min(mitadV, Math.atan(Math.tan(mitadV) * camara.aspect));
    const dist = esfera.radius / Math.sin(mitad) * 1.04;
    return { objetivo: esfera.center.clone(), posicion: esfera.center.clone().addScaledVector(dir, dist) };
  }

  // Para el editor: el nodo de un canal y la caja de una unidad en la pose actual
  const nodo = (unidad, canal) => (canales.find(x => x.nodo.name === unidad + '/' + canal) || {}).nodo || null;
  function cajaUnidad(id) {
    escena.updateMatrixWorld(true);
    const caja = new THREE.Box3();
    if (nodos.has(id)) caja.expandByObject(nodos.get(id).primero);
    return caja;
  }

  return { pasos: linea.pasos, total: linea.total, avisos, posar, desarmar, vista, ver, linea, nodo, cajaUnidad,
           unidades: datos.unidades.length, animadas: colgadas.length };
}
