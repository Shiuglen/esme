#!/usr/bin/env python3
"""Prepara el catalogo para la Tienda: fragmentos JSON, colecciones y destacados con imagen.

Solo biblioteca estandar, mas ImageMagick (`convert`) por linea de ordenes.
Lee catalogo.db (solo lectura). No ejecuta nada de lo que baja.
Uso: python3 para_tienda.py [--sin-imagenes]
"""
import base64, concurrent.futures as cf, datetime, hashlib, ipaddress, json, os, random
import re, shutil, socket, sqlite3, subprocess, sys, urllib.error, urllib.parse, urllib.request
from collections import Counter, defaultdict

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
DB = os.path.join(AQUI, "catalogo.db")
SALIDA = os.path.join(RAIZ, "tienda-app", "salida", "catalogo")
DATOS = os.path.join(RAIZ, "tienda-app", "src", "datos")
ICONOS = ("/tmp/claude-1000/esme-worktree/"
          "28978bed-dd14-4906-89c8-68f4b95b8a44/scratchpad/iconos")

CAMPOS = ["id", "tipo", "nombre", "titulo", "descripcion", "autor", "fuente", "origen", "orden"]
CAMPOS_DEST = CAMPOS + ["imagen"]
MAX_FRAGMENTO = 10_500_000  # bytes, por debajo de 12 MB
NOMBRE_FICHERO = {"servidor": "servidores", "modelo": "modelos", "paquete": "paquetes", "skill": "skills"}

# ---------- limpieza de texto ----------
RE_BEARER = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]{16,}")
RE_SK = re.compile(r"sk-[A-Za-z0-9]{20,}")
RE_TOKEN = re.compile(r"(token=)[^\s<&\"')\]]+", re.I)
hard_cuts = 0


def limpia(s):
    if not s:
        return ""
    s = " ".join(str(s).split())
    s = RE_BEARER.sub(r"\1<TOKEN>", s)
    s = RE_SK.sub("sk-<CLAVE>", s)
    s = RE_TOKEN.sub(r"\1<TOKEN>", s)
    return s


def corta(s, n=170):
    """Hasta n caracteres, por frase si hay una desde el caracter 50, si no por palabra."""
    global hard_cuts
    s = limpia(s)
    if len(s) <= n:
        return s
    mejor = -1
    for m in re.finditer(r"[.!?](?=\s)|[。！？]", s[:n]):
        mejor = m.end()
    if mejor >= 50:
        return s[:mejor]
    cut = s[:n - 1]
    if s[n - 1] != " ":
        if " " in cut:
            cut = cut.rsplit(" ", 1)[0]
        else:
            hard_cuts += 1
    return cut.rstrip(" ,;:-–—(") + "…"


def url_segura(u):
    """Solo http(s), sin usuario, sin consulta ni fragmento con aspecto de secreto."""
    if not u:
        return ""
    u = str(u).strip()
    if u.endswith(".git"):
        u = u[:-4]
    try:
        p = urllib.parse.urlsplit(u)
    except ValueError:
        return ""
    if p.scheme not in ("http", "https") or not p.hostname or p.username or p.password:
        return ""
    q = p.query
    if q and re.search(r"token|key|secret|auth|pass|sig|jwt|bearer", q, re.I):
        q = ""
    out = urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, q, ""))
    return limpia(out)[:200]


# ---------- orden de instalacion ----------
RE_PKG = re.compile(r"^(@[A-Za-z0-9._-]+/)?[A-Za-z0-9][A-Za-z0-9._-]*$")
RE_ENV = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def nombre_corto(n):
    return re.sub(r"[^A-Za-z0-9_-]+", "-", n or "").strip("-")[:60] or "servidor"


def orden_paquete(p):
    """Orden de un paquete del registro o None si no es inequivoca."""
    tipo, ident = p.get("registryType"), p.get("identifier")
    if not isinstance(ident, str) or not RE_PKG.match(ident) or ident.startswith("-"):
        return None
    if (p.get("transport") or {}).get("type") != "stdio":
        return None
    if p.get("runtimeArguments"):
        return None
    if any(a.get("isRequired") for a in (p.get("packageArguments") or []) if isinstance(a, dict)):
        return None
    base = (p.get("registryBaseUrl") or "").rstrip("/")
    hint = p.get("runtimeHint")
    if tipo == "npm":
        if base not in ("", "https://registry.npmjs.org") or hint not in (None, "npx"):
            return None
        cmd = f"npx -y {ident}"
    elif tipo == "pypi":
        if base not in ("", "https://pypi.org") or hint not in (None, "uvx"):
            return None
        cmd = f"uvx {ident}"
    else:
        return None
    pref = []
    for e in p.get("environmentVariables") or []:
        if isinstance(e, dict) and e.get("isRequired"):
            nm = e.get("name")
            if not isinstance(nm, str) or not RE_ENV.match(nm):
                return None
            pref.append(f"{nm}=<{nm}>")  # solo el NOMBRE de la variable, nunca un valor
    return " ".join(pref + [cmd])


def orden_remoto(r, nombre):
    url = r.get("url")
    if not isinstance(url, str) or "{" in url or not url.startswith("https://"):
        return None
    try:
        p = urllib.parse.urlsplit(url)
    except ValueError:
        return None
    if not p.hostname or p.username or p.password or p.query or p.fragment or " " in url or "?" in url or "#" in url:
        return None
    if any(h.get("isRequired") for h in (r.get("headers") or []) if isinstance(h, dict)):
        return None
    tr = r.get("type")
    if tr == "streamable-http":
        t = "http"
    elif tr == "sse":
        t = "sse"
    else:
        return None
    return f"claude mcp add --transport {t} {nombre_corto(nombre)} {url}"


def orden_de(fila):
    try:
        ins = json.loads(fila["instalar"]) if fila["instalar"] else {}
    except ValueError:
        return ""
    t = fila["tipo"]
    if t == "servidor":
        paq = [o for o in (orden_paquete(p) for p in (ins.get("packages") or []) if isinstance(p, dict)) if o]
        if len(paq) == 1:
            return paq[0]
        if len(paq) > 1:
            return ""
        rem = [r for r in (ins.get("remotes") or []) if isinstance(r, dict)]
        http = [r for r in rem if r.get("type") == "streamable-http"]
        cand = http if len(http) == 1 else (rem if len(rem) == 1 else [])
        if cand:
            return orden_remoto(cand[0], fila["nombre"]) or ""
        return ""
    if t == "paquete" and fila["fuente"] == "plugins":
        n = fila["nombre"]
        if n and RE_PKG.match(n):
            return f"claude plugin install {n}@claude-plugins-official"
    return ""


# ---------- lectura y dedupe ----------
def leer(con):
    con.row_factory = sqlite3.Row
    filas = con.execute("SELECT id,tipo,nombre,titulo,descripcion,autor,icono_url,repo,web,version,fuente,"
                        "fuente_url,fecha,instalar FROM cosa").fetchall()
    mejor = {}
    quitadas = 0
    for f in filas:
        o = mejor.get(f["id"])
        if o is None:
            mejor[f["id"]] = f
        else:
            quitadas += 1
            if (f["fecha"] or "") > (o["fecha"] or ""):
                mejor[f["id"]] = f
    return list(mejor.values()), len(filas), quitadas


def lista(f):
    origen = url_segura(f["repo"]) or url_segura(f["web"])
    if not origen and f["fuente"] in ("openrouter", "modelsdev"):
        origen = url_segura(f["fuente_url"]) if f["fuente"] == "modelsdev" else ""
    return [f["id"], f["tipo"], limpia(f["nombre"])[:120], limpia(f["titulo"])[:120], corta(f["descripcion"]),
            limpia(f["autor"])[:80], f["fuente"], origen, orden_de(f)]


# ---------- imagenes ----------
class SinRedireccionesRaras(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not publica(newurl):
            raise urllib.error.URLError("redireccion no permitida")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def publica(url):
    try:
        p = urllib.parse.urlsplit(url)
        if p.scheme not in ("http", "https") or not p.hostname:
            return False
        for info in socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80)):
            ip = ipaddress.ip_address(info[4][0])
            if not ip.is_global:
                return False
        return True
    except Exception:
        return False


def tipo_imagen(b):
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if b[:3] == b"\xff\xd8\xff":
        return "jpeg"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "webp"
    if b[:4] == b"\x00\x00\x01\x00":
        return "ico"
    return None


def bajar_icono(id_, url):
    """Devuelve (data_uri | None, motivo)."""
    if not publica(url):
        return None, "no_publica"
    ruta = ""
    try:
        op = urllib.request.build_opener(SinRedireccionesRaras())
        req = urllib.request.Request(url, headers={"User-Agent": "catalogo-local/0.1", "Accept": "image/*"})
        with op.open(req, timeout=8) as r:
            datos = r.read(400 * 1024 + 1)
        if len(datos) > 400 * 1024:
            return None, "grande"
        t = tipo_imagen(datos)
        if not t:
            return None, "formato"
        ruta = os.path.join(ICONOS, hashlib.sha1(id_.encode()).hexdigest() + "." + t)
        with open(ruta, "wb") as fh:
            fh.write(datos)
        r = subprocess.run(["convert", "-limit", "memory", "64MiB", "-limit", "map", "64MiB", "-limit", "time", "10",
                            f"{t}:{ruta}[0]", "-resize", "96x96>", "-strip", "png:-"],
                           capture_output=True, timeout=20)
        if r.returncode != 0 or not r.stdout.startswith(b"\x89PNG"):
            return None, "convert"
        if len(r.stdout) > 60_000:
            return None, "png_grande"
        return "data:image/png;base64," + base64.b64encode(r.stdout).decode(), "ok"
    except Exception as e:
        return None, type(e).__name__
    finally:
        if ruta and os.path.exists(ruta):
            os.remove(ruta)


# ---------- colecciones ----------
COLECCIONES = [
    ("diseno-figma", "Diseño y Figma", 'figma OR penpot OR canva OR sketch OR "design system"'),
    ("bases-de-datos", "Bases de datos", "postgres OR postgresql OR mysql OR sqlite OR mongodb OR redis OR supabase OR database"),
    ("pdf-documentos", "PDF y documentos", "pdf OR docx OR ocr OR \"google docs\" OR \"word document\""),
    ("navegador", "Navegador", "browser OR playwright OR puppeteer OR selenium OR chrome"),
    ("github-codigo", "GitHub y código", "{titulo descripcion}: (github OR gitlab OR \"pull request\" OR commits OR codebase)"),
    ("correo-calendario", "Correo y calendario", "gmail OR email OR calendar OR outlook OR imap"),
    ("pagos", "Pagos", "stripe OR payment OR payments OR paypal OR invoice"),
    ("busqueda-web", "Búsqueda en la web", "\"web search\" OR brave OR tavily OR serp OR crawl OR scrape"),
    ("memoria", "Memoria", "memory OR \"knowledge graph\" OR mem0 OR \"long-term memory\""),
    ("video-audio", "Vídeo y audio", "video OR audio OR speech OR transcription OR youtube OR ffmpeg"),
    ("datos-hojas", "Datos y hojas de cálculo", "spreadsheet OR excel OR csv OR \"google sheets\" OR airtable OR pandas"),
    ("seguridad", "Seguridad", "security OR vulnerability OR pentest OR cve OR sast OR secrets"),
    ("mensajeria", "Mensajería", "slack OR discord OR telegram OR whatsapp OR teams"),
]


def colecciones(con, ids_validos):
    out = []
    for clave, titulo, q in COLECCIONES:
        filas = con.execute("SELECT c.id FROM busca b JOIN cosa c ON c.rowid=b.rowid WHERE busca MATCH ? "
                            "AND c.tipo != 'modelo' ORDER BY bm25(busca)", (q,)).fetchall()
        ids, vistos = [], set()
        for (i,) in filas:
            if i in ids_validos and i not in vistos:
                vistos.add(i)
                ids.append(i)
        out.append({"clave": clave, "titulo": titulo, "consulta": q, "total": len(ids), "ids": ids[:24]})
    return out


# ---------- destacados ----------
MODELOS_CONOCIDOS = ["anthropic", "openai", "google", "meta-llama", "mistralai", "deepseek", "x-ai", "qwen",
                     "cohere", "nvidia", "microsoft", "amazon", "moonshotai", "z-ai", "perplexity", "ai21",
                     "minimax", "baidu", "tencent", "xiaomi"]


def ns(nombre):
    return (nombre or "").split("/")[0].lower()


def repo_norm(u):
    u = (u or "").lower().rstrip("/")
    return u[:-4] if u.endswith(".git") else u


def escoger_servidores(filas, n=300):
    cand = [f for f in filas if f["tipo"] == "servidor" and (f["icono_url"] or "").startswith(("http://", "https://"))
            and len(f["descripcion"] or "") >= 50 and url_segura(f["repo"]) and
            not re.search(r"\.svg(\?|$)", f["icono_url"], re.I)
            and not re.search(r"token|key|secret|sig=", f["icono_url"], re.I)]
    cand.sort(key=lambda f: f["id"])
    random.Random(2026).shuffle(cand)
    vistos_ns, vistos_repo, out = set(), set(), []
    for f in cand:
        k1, k2 = ns(f["nombre"]), repo_norm(f["repo"])
        if k1 in vistos_ns or k2 in vistos_repo:
            continue
        vistos_ns.add(k1)
        vistos_repo.add(k2)
        out.append(f)
        if len(out) == n:
            break
    return out, len(cand)


def escoger_modelos(filas, n=60):
    por = defaultdict(list)
    for f in filas:
        if f["fuente"] != "openrouter":
            continue
        pre = f["nombre"].split("/")[0]
        if pre in MODELOS_CONOCIDOS and ":" not in f["nombre"]:
            por[pre].append(f)
    out = []
    for pre in MODELOS_CONOCIDOS:
        fs = sorted(por.get(pre, []), key=lambda f: (f["fecha"] or "", f["id"]), reverse=True)
        out.extend(fs[:3])
    return out[:n]


def main():
    sin_img = "--sin-imagenes" in sys.argv
    os.makedirs(SALIDA, exist_ok=True)
    os.makedirs(DATOS, exist_ok=True)
    os.makedirs(ICONOS, exist_ok=True)
    for f in os.listdir(SALIDA):
        if f.endswith(".json"):
            os.remove(os.path.join(SALIDA, f))
    con = sqlite3.connect("file:" + DB + "?mode=ro", uri=True)
    filas, leidas, quitadas = leer(con)
    filas.sort(key=lambda f: ((f["fecha"] or ""), f["id"]), reverse=True)
    por_tipo = defaultdict(list)
    for f in filas:
        por_tipo[f["tipo"]].append(lista(f))

    fragmentos, totales = [], {}
    for tipo, rows in sorted(por_tipo.items()):
        totales[tipo] = len(rows)
        trozos, actual, tam = [], [], 2
        for r in rows:
            b = len(json.dumps(r, ensure_ascii=False, separators=(",", ":")).encode()) + 1
            if actual and tam + b > MAX_FRAGMENTO:
                trozos.append(actual)
                actual, tam = [], 2
            actual.append(r)
            tam += b
        if actual:
            trozos.append(actual)
        base = NOMBRE_FICHERO.get(tipo, tipo)
        for i, t in enumerate(trozos, 1):
            nombre = f"{base}-{i}.json" if len(trozos) > 1 else f"{base}.json"
            with open(os.path.join(SALIDA, nombre), "w", encoding="utf-8") as fh:
                json.dump(t, fh, ensure_ascii=False, separators=(",", ":"))
            fragmentos.append({"fichero": nombre, "tipo": tipo, "filas": len(t),
                               "bytes": os.path.getsize(os.path.join(SALIDA, nombre))})

    cols = colecciones(con, {f["id"] for f in filas})

    # destacados
    srv, ncand = escoger_servidores(filas)
    plug = [f for f in filas if f["fuente"] == "plugins"]
    skl = [f for f in filas if f["fuente"] == "skills"]
    mod = escoger_modelos(filas)
    grupos = [("servidor", srv), ("paquete", plug), ("skill", skl), ("modelo", mod)]
    imagenes, motivos = {}, Counter()
    if not sin_img:
        tareas = {f["id"]: f["icono_url"] for f in srv + plug + skl + mod if (f["icono_url"] or "").startswith(("http://", "https://"))
                  and not re.search(r"\.svg(\?|$)|token|secret|sig=", f["icono_url"], re.I)}
        for f in srv + plug + skl + mod:
            if f["id"] not in tareas and f["icono_url"]:
                motivos["svg_o_secreto"] += 1
        with cf.ThreadPoolExecutor(12) as ex:
            futs = {ex.submit(bajar_icono, i, u): i for i, u in tareas.items()}
            for fu in cf.as_completed(futs):
                d, m = fu.result()
                motivos[m] += 1
                if d:
                    imagenes[futs[fu]] = d
    dest = []
    for _, fs in grupos:
        for f in fs:
            dest.append(lista(f) + [imagenes.get(f["id"], "")])
    with open(os.path.join(DATOS, "destacados.json"), "w", encoding="utf-8") as fh:
        json.dump(dest, fh, ensure_ascii=False, separators=(",", ":"))

    indice = {
        "generado": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "fuente_db": "catalogo/catalogo.db",
        "total": sum(totales.values()),
        "leidas": leidas, "repetidas_quitadas": quitadas,
        "campos": CAMPOS, "campos_destacados": CAMPOS_DEST,
        "por_tipo": totales, "fragmentos": fragmentos, "colecciones": cols,
        "destacados": {"total": len(dest), "con_imagen": sum(1 for d in dest if d[-1]),
                       "servidores": len(srv), "paquetes": len(plug), "skills": len(skl), "modelos": len(mod)},
    }
    for d in (SALIDA, DATOS):
        with open(os.path.join(d, "indice.json"), "w", encoding="utf-8") as fh:
            json.dump(indice, fh, ensure_ascii=False, indent=1)
    shutil.rmtree(ICONOS, ignore_errors=True)
    print(json.dumps({"total": indice["total"], "quitadas": quitadas, "por_tipo": totales,
                      "fragmentos": fragmentos, "destacados": indice["destacados"],
                      "candidatos_servidor": ncand, "imagenes_motivos": dict(motivos),
                      "cortes_sin_espacios": hard_cuts,
                      "colecciones": [(c["clave"], c["total"]) for c in cols]}, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
