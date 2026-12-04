using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Threading;

namespace FlujoAR
{
    // Servidor web local mínimo para revisar el visor antes de publicar
    // (abrir index.html con doble clic no carga los modelos).
    public class Servidor
    {
        static readonly Dictionary<string, string> Tipos = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" },
            { ".js", "text/javascript; charset=utf-8" },
            { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" },
            { ".md", "text/plain; charset=utf-8" },
            { ".glb", "model/gltf-binary" },
            { ".gltf", "model/gltf+json" },
            { ".usdz", "model/vnd.usdz+zip" },
            { ".png", "image/png" },
            { ".jpg", "image/jpeg" },
            { ".svg", "image/svg+xml" },
            { ".jpeg", "image/jpeg" },
            { ".webp", "image/webp" },
            { ".mp4", "video/mp4" },
            { ".pdf", "application/pdf" },
        };

        HttpListener oyente;
        string raiz;
        string url;
        public string Error { get; private set; }

        // POST /__animador/guardar: la vista previa en vivo envía los ajustes hechos con el gumball.
        // Recibe el cuerpo (JSON) y devuelve null si salió bien o el mensaje de error.
        public Func<string, string> AlGuardarAnimacion;

        // Devuelve la URL base (http://localhost:PUERTO/) o null si no pudo iniciar
        public string Iniciar(string carpeta)
        {
            if (url != null) return url;
            raiz = Path.GetFullPath(carpeta).TrimEnd('\\') + "\\";

            for (int puerto = 8765; puerto < 8785; puerto++)
            {
                var l = new HttpListener();
                l.Prefixes.Add("http://localhost:" + puerto + "/");
                try { l.Start(); }
                catch (Exception ex) { Error = ex.Message; l.Close(); continue; }

                oyente = l;
                url = "http://localhost:" + puerto + "/";
                new Thread(Escuchar) { IsBackground = true }.Start();
                return url;
            }
            return null;
        }

        public void Detener()
        {
            if (oyente == null) return;
            try { oyente.Stop(); oyente.Close(); } catch { }
            oyente = null;
            url = null;
        }

        void Escuchar()
        {
            var l = oyente;
            while (l != null && l.IsListening)
            {
                HttpListenerContext ctx;
                try { ctx = l.GetContext(); }
                catch { return; }   // se detuvo el servidor
                ThreadPool.QueueUserWorkItem(Atender, ctx);
            }
        }

        // POST /__animador/armado?p=<carpeta del proyecto>[&restaurar=1]: el editor de la vista previa guarda el
        // armado.json del proyecto (el cuerpo es el archivo entero). La primera vez deja el de Chassis en
        // armado_chassis.json; «restaurar» lo devuelve. Devuelve null si salió bien.
        string GuardarArmado(HttpListenerContext ctx)
        {
            try
            {
                string consulta = ctx.Request.Url.Query;
                var mp = System.Text.RegularExpressions.Regex.Match(consulta, @"[?&]p=([^&]*)");
                string p = Uri.UnescapeDataString(mp.Groups[1].Value.Replace("+", " ")).Trim('/');
                string dir = Path.GetFullPath(Path.Combine(raiz, p.Replace('/', '\\')));
                if (p == "" || !dir.StartsWith(raiz, StringComparison.OrdinalIgnoreCase) || !File.Exists(Path.Combine(dir, "animacion.json")))
                    return "Ese proyecto del animador no existe.";
                string destino = Path.Combine(dir, "armado.json"), original = Path.Combine(dir, "armado_chassis.json");
                if (System.Text.RegularExpressions.Regex.IsMatch(consulta, @"[?&]restaurar=1"))
                {
                    if (!File.Exists(original)) return "Este armado no se ha editado: ya es el de Chassis.";
                    File.Copy(original, destino, true);
                    File.SetLastWriteTimeUtc(destino, DateTime.UtcNow);
                    return null;
                }
                string cuerpo;
                using (var r = new StreamReader(ctx.Request.InputStream, System.Text.Encoding.UTF8)) cuerpo = r.ReadToEnd();
                if (!cuerpo.Contains("\"pasos\"") || !cuerpo.Contains("\"unidades\"") || !cuerpo.Contains("\"piezas\"")) return "Datos inválidos.";
                if (File.Exists(destino) && !File.Exists(original)) File.Copy(destino, original);
                File.WriteAllText(destino, cuerpo, new System.Text.UTF8Encoding(false));
                return null;
            }
            catch (Exception ex) { return ex.Message; }
        }

        void Atender(object estado)
        {
            var ctx = (HttpListenerContext)estado;
            try
            {
                string relativa = Uri.UnescapeDataString(ctx.Request.Url.AbsolutePath).TrimStart('/');

                if (ctx.Request.HttpMethod == "POST")
                {
                    string error = "No disponible";
                    if (relativa == "__animador/guardar" && AlGuardarAnimacion != null)
                    {
                        string cuerpo;
                        using (var r = new StreamReader(ctx.Request.InputStream, System.Text.Encoding.UTF8)) cuerpo = r.ReadToEnd();
                        error = AlGuardarAnimacion(cuerpo);
                    }
                    else if (relativa == "__animador/armado") error = GuardarArmado(ctx);
                    ctx.Response.StatusCode = error == null ? 200 : 400;
                    byte[] respuesta = System.Text.Encoding.UTF8.GetBytes(error ?? "ok");
                    ctx.Response.ContentType = "text/plain; charset=utf-8";
                    ctx.Response.OutputStream.Write(respuesta, 0, respuesta.Length);
                    return;
                }

                string ruta = Path.GetFullPath(Path.Combine(raiz, relativa.Replace('/', '\\')));

                // Carpetas (direcciones limpias como /alpina/): se sirve su index.html
                if (Directory.Exists(ruta))
                {
                    if (!ctx.Request.Url.AbsolutePath.EndsWith("/"))
                    {
                        ctx.Response.Redirect(ctx.Request.Url.AbsolutePath + "/" + ctx.Request.Url.Query);
                        return;
                    }
                    ruta = Path.Combine(ruta, "index.html");
                }

                // Solo archivos dentro de la carpeta del proyecto
                if (!ruta.StartsWith(raiz, StringComparison.OrdinalIgnoreCase) || !File.Exists(ruta))
                {
                    ctx.Response.StatusCode = 404;
                    return;
                }

                string tipo;
                ctx.Response.ContentType = Tipos.TryGetValue(Path.GetExtension(ruta), out tipo) ? tipo : "application/octet-stream";
                ctx.Response.AddHeader("Cache-Control", "no-store");   // siempre la versión más reciente
                byte[] contenido = File.ReadAllBytes(ruta);
                // Los videos se piden por tramos («Range: bytes=a-b»): sin esto el navegador no puede devolverlos al inicio
                int desde = 0, cuantos = contenido.Length;
                ctx.Response.AddHeader("Accept-Ranges", "bytes");
                var tramo = System.Text.RegularExpressions.Regex.Match(ctx.Request.Headers["Range"] ?? "", @"^bytes=(\d+)-(\d*)$");
                if (tramo.Success && contenido.Length > 0)
                {
                    long a = long.Parse(tramo.Groups[1].Value);
                    long b = tramo.Groups[2].Value == "" ? contenido.Length - 1 : Math.Min(long.Parse(tramo.Groups[2].Value), contenido.Length - 1);
                    if (a > b)
                    {
                        ctx.Response.StatusCode = 416;
                        ctx.Response.AddHeader("Content-Range", "bytes */" + contenido.Length);
                        return;
                    }
                    desde = (int)a;
                    cuantos = (int)(b - a + 1);
                    ctx.Response.StatusCode = 206;
                    ctx.Response.AddHeader("Content-Range", "bytes " + a + "-" + b + "/" + contenido.Length);
                }
                ctx.Response.ContentLength64 = cuantos;
                if (ctx.Request.HttpMethod != "HEAD") ctx.Response.OutputStream.Write(contenido, desde, cuantos);
            }
            catch { ctx.Response.StatusCode = 500; }
            finally
            {
                try { ctx.Response.Close(); } catch { }
            }
        }
    }
}
