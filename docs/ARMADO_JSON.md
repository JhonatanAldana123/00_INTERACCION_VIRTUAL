# `armado.json`: la secuencia de armado que Chassis le entrega al animador

Chassis (módulo «Manual de armado») sabe cómo se arma cada tipología: qué piezas viajan juntas, sobre qué
hendido gira cada una y en qué orden. Lo exporta en un archivo `armado.json`. El animador de Flujo AR
(paso 3 → «Pieza animada» → **Cargar armado de Chassis…**) lo lee y arma la animación sola, sin crear grupos.

Lo leen dos programas que deben dar lo mismo:

| Archivo | Para qué |
|---|---|
| `herramientas\vista-animador\armado.js` | Vista previa en vivo (navegador) |
| `scripts\animador.py` (`tiempos_armado`, `emparejar_armado`, `animar_armado`) | «Generar animación»: .blend, .glb y .usdz |

## Dónde dejarlo para que la animación quede preestablecida

Si el archivo está **en la misma carpeta que el `.glb`** y se llama `<nombre del glb>_armado.json`
(también valen `<nombre del glb>.armado.json` y `armado.json`), Flujo AR lo carga solo al pulsar «Analizar
pieza» y abre la vista previa con el exhibidor armándose. No hay que pulsar «Cargar armado de Chassis…».
Si el proyecto ya tiene un armado más reciente (con ajustes hechos en Flujo AR), no se pisa.

## Coordenadas

Milímetros, en las coordenadas de Rhino del **mueble armado**: frente = −Y, arriba = +Z. El `.glb` que se
anima debe ser ese mismo mueble exportado sin moverlo (Rhino lo escribe en metros y con Y arriba; el animador
hace la conversión).

## Estructura

```json
{
  "version": 1,
  "tipologia": "exhibidor_piso",
  "unidad_medida": "mm",
  "piezas": [
    { "nombre": "Late_Dere_001", "capa": "001_MODELADO_3D::lateral_dere",
      "caja": [[273.5, -193.4, 0.0], [280.1, 148.8, 1210.7]], "unidad": "lateral_dere" }
  ],
  "unidades": [
    { "id": "cuerpo", "nombre": "Cuerpo", "canales": [
        { "id": "levantar", "tipo": "giro", "punto": [0, 155.3, 0], "eje": [1, 0, 0], "inicio": -90 } ] },
    { "id": "lateral_dere", "nombre": "Lateral derecho", "padre": "cuerpo", "canales": [
        { "id": "hendido", "tipo": "giro", "punto": [276.8, 152.0, 0], "eje": [0, 0, 1], "inicio": 90 } ] },
    { "id": "entrepano_1", "nombre": "Entrepaño 1", "canales": [
        { "id": "sitio", "tipo": "traslado", "inicio": [-1040, -350, -160] } ] },
    { "id": "cenefa_1", "nombre": "Cenefa 1", "padre": "entrepano_1", "canales": [
        { "id": "hendido", "tipo": "giro", "punto": [0, -130.3, 163.0], "eje": [1, 0, 0], "inicio": -90 } ] }
  ],
  "pasos": [
    { "nombre": "Cuerpo", "texto": "Levante el cuerpo y pliegue los laterales.",
      "camara": { "posicion": [1485.9, -2889.4, 1304.0], "objetivo": [190.5, -473.4, 317.0] },
      "movimientos": [
        { "unidad": "cuerpo", "canal": "levantar", "a": 0, "duracion": 1.6 },
        { "unidad": "lateral_dere", "canal": "hendido", "a": 0, "duracion": 1.2 } ] }
  ]
}
```

### `piezas`

Todo lo que se ve y debe moverse: paneles, artes, Blanco/Gris, producto. Cada una con su **caja** (esquina
mínima y máxima) en el mueble armado y la **unidad** con la que viaja.

El `.glb` de Rhino trae las piezas sin nombre (`Mesh_0`, `Mesh_1`…). Por eso se emparejan **por la caja**: la
pieza del `.glb` cuya caja coincide (6 mm de tolerancia sumando las dos esquinas) toma esa unidad. Lo que el
`.glb` traiga y no esté en la lista viaja con la pieza que lo sostiene o que toca (hasta 30 mm); si no hay
ninguna, se queda quieto. La vista previa avisa cuando algo no cuadra.

### `unidades`

Una unidad es un conjunto de piezas que viajan juntas. Con `padre`, la unidad se mueve con otra y además hace
su propio movimiento: el lateral va con el cuerpo, la cenefa con su entrepaño.

Cada unidad tiene **canales**, que son los movimientos que puede hacer:

| `tipo` | Campos | Valor |
|---|---|---|
| `giro` | `punto` y `eje` de la bisagra (el hendido) | grados |
| `traslado` | — | `[x, y, z]` en mm |

- **El valor 0 es el mueble armado.** `inicio` es cómo está la pieza suelta, antes de empezar.
- Si una unidad tiene varios canales, se aplican en el orden escrito, el primero por fuera. Lo usual es
  `traslado` primero y los `giro` después: la pieza gira sobre sus propias bisagras y luego se lleva a su sitio.
- `punto`, `eje` y los traslados se escriben **con todo armado**. Si la unidad tiene padre, giran y viajan con él.
- El giro es positivo según la regla de la mano derecha sobre `eje`.

### `pasos`

Cada paso es lo que se ve como «Paso N» y tiene:

- `nombre` y `texto` (la instrucción que se muestra).
- `camara` (opcional): `posicion` y `objetivo` de la vista de ese paso. Se usa la **dirección**; la distancia
  la calcula el animador para que quepa todo lo que se mueve.
- `movimientos`: cada uno lleva un canal de una unidad al valor `a`, en `duracion` segundos (1 si no se dice).
  Van **uno tras otro**; con `"junto": true` empieza al mismo tiempo que el anterior.

Un mismo canal puede moverse en varios pasos: el lateral derecho se pliega (90 → 0), se abre (0 → 24) y se
cierra (24 → 0). Al terminar el último paso todos los canales deben quedar en 0; si no, la vista previa avisa.

**Cámara que sigue a cada pieza.** Si en un mismo paso se colocan varias piezas sueltas distintas (los
apliques, uno tras otro), la vista previa hace una toma por pieza: se acerca al recorrido de esa pieza y, si
queda al otro lado del mueble, pasa a ese lado. No hay que escribir nada: basta con que cada pieza sea su
propia unidad.

**Lo que añade el editor de la vista previa** (Chassis no necesita escribirlo):

- `"exacta": true` dentro de `camara`: la vista se usa tal cual (posición y objetivo), sin reencuadrar.
- `camara` dentro de un **movimiento**: desde que empieza ese movimiento, la vista cambia a esa.

## Editar el armado en Flujo AR

En la vista previa en vivo, «✎ Editar armado» abre un panel para: reordenar, duplicar, agregar o quitar
pasos; cambiar nombre y texto; mover cada pieza con el gumball o fijar su ángulo en cada movimiento; cambiar
duración y «junto con el anterior»; elegir dónde empieza cada pieza suelta («Piezas sueltas»); y guardar la
vista de cámara de un paso o de un movimiento («📷 Usar esta vista»).

Cada cambio se guarda en el `armado.json` del proyecto. La primera vez, el archivo de Chassis queda como
`armado_chassis.json`; «Volver al de Chassis» lo restaura. Solo guarda si la vista previa se abrió desde
Flujo AR (su servidor local recibe `POST /__animador/armado?p=<proyecto>`).

### Productos: el último paso

Los productos **se meten al final**, después de los apliques, y solo cuando el exhibidor trae productos.
Quien exporta debe:

- Poner cada producto (o cada grupo de productos de un entrepaño) como **unidad propia, sin padre**, con un
  canal `traslado` cuyo `inicio` lo deja fuera del mueble.
- Añadir un último paso «Productos» que lleve esos canales a 0.
- Si no hay productos, no escribir ni las unidades ni el paso.

**Los productos no se ven mientras se arma el mueble**: quedan ocultos y aparecen cuando empieza su primer
movimiento (el paso «Productos»). Lo hace solo toda unidad cuyo `id` empiece por `producto`. Para cualquier
otra unidad se puede pedir con `"aparece": true`, o evitarlo en un producto con `"aparece": false`. En el
`.glb` y el `.usdz` se logra con escala 0,001 → 1 (igual que «aparece» de los grupos).

Ojo: un producto que venga en el `.glb` y **no** esté en `piezas` viaja pegado al entrepaño que lo sostiene
(aparecería desde el comienzo, dentro de la pila de bandejas). Por eso deben ir listados.

### `tiempos` (opcional)

```json
"tiempos": { "inicio": 1.0, "entre": 0.15, "pausa": 0.7, "final": 2.5 }
```

Segundos quietos al inicio, entre un movimiento y el siguiente, entre pasos y con el mueble armado al final.

## Qué debe garantizar quien lo exporta

- Que funcione con cualquier cantidad de entrepaños y con 0, 1 o más apliques: solo cambian las unidades y
  los pasos que aparecen.
- Ángulos exactos (90°, 24°): la pose final es la del modelo armado, no la del giro hecho a mano.
- Las piezas sueltas (`inicio`) apoyadas en el piso (z ≥ 0 después de mover).

## Ejemplo de prueba

`001_ANIMACIÓN\EXHIBIDOR_PISO_PRUEBA\_origen\generar_prueba.py` genera un `.glb` y un `armado.json` del
Exhibidor de piso a partir del `.3dm` armado, con las reglas grabadas el 2026-12-03. Es un insumo provisional
(sin imágenes, y con las piezas sueltas ubicadas a ojo) mientras Chassis exporta el definitivo.
