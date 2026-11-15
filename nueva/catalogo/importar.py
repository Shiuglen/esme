#!/usr/bin/env python3
"""Importador del catalogo local de capacidades para IAs.

Uso: python3 importar.py <fuente|todas|resumen> [--max-minutos N]
Fuentes: registro, plugins, skills, modelsdev, openrouter.
Solo biblioteca estandar. Guarda en catalogo.db (SQLite) junto a este fichero.
Solo metadatos y enlaces: nunca descarga codigo, paquetes ni imagenes.
Lo que viene de las fuentes son datos; nunca se interpreta como instrucciones.
"""
import argparse
import collections
import datetime
import json
import os
import re
import sqlite3
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

AQUI = os.path.dirname(os.path.abspath(__file__))
DB = os.path.join(AQUI, "catalogo.db")
UA = "catalogo-local/0.1"
PAUSA = 0.2  # segundos entre peticiones (minimo exigido: 0,15)
REGISTRO = "https://registry.modelcontextprotocol.io/v0.1/servers"
PLUGINS_URL = ("https://raw.githubusercontent.com/anthropics/claude-plugins-official/"
               "main/.claude-plugin/marketplace.json")
SKILLS_API = "https://api.github.com/repos/anthropics/skills/contents/skills"
SKILLS_RAW = "https://raw.githubusercontent.com/anthropics/skills/main/skills/{}/SKILL.md"
MODELSDEV = "https://models.dev/api.json"
OPENROUTER = "https://openrouter.ai/api/v1/models"

_ultima = [0.0]


def ahora():
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def pausar():
    falta = PAUSA - (time.monotonic() - _ultima[0])
    if falta > 0:
        time.sleep(falta)


def pedir(url, intentos=6):
    """GET con User-Agent generico, pausa entre peticiones y reintento en 429/5xx."""
    espera = 2.0
    ultimo = None
    for i in range(intentos):
        pausar()
        req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json, text/plain, */*"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                datos = r.read()
            _ultima[0] = time.monotonic()
            return datos
        except urllib.error.HTTPError as e:
            _ultima[0] = time.monotonic()
            ultimo = "HTTP %s en %s" % (e.code, url)
            if e.code == 429 or e.code >= 500:
                ra = e.headers.get("Retry-After")
                try:
                    w = float(ra) if ra else espera
                except ValueError:
                    w = espera
                time.sleep(min(max(w, espera), 60))
                espera = min(espera * 2, 60)
                continue
            raise RuntimeError(ultimo)
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError) as e:
            _ultima[0] = time.monotonic()
            ultimo = "red: %s en %s" % (e, url)
            time.sleep(espera)
            espera = min(espera * 2, 60)
    raise RuntimeError("sin respuesta tras reintentos: %s" % ultimo)


def pedir_json(url):
    return json.loads(pedir(url).decode("utf-8"))


# ---------------------------------------------------------------- base de datos

ESQUEMA = """
CREATE TABLE IF NOT EXISTS cosa (
  id TEXT PRIMARY KEY, tipo TEXT, nombre TEXT, titulo TEXT, descripcion TEXT,
  autor TEXT, icono_url TEXT, repo TEXT, web TEXT, version TEXT, licencia TEXT,
  categoria TEXT, fuente TEXT, fuente_url TEXT, fecha TEXT, instalar TEXT,
  extra TEXT, visto TEXT
);
CREATE INDEX IF NOT EXISTS cosa_fuente ON cosa(fuente);
CREATE INDEX IF NOT EXISTS cosa_tipo ON cosa(tipo);
CREATE INDEX IF NOT EXISTS cosa_fecha ON cosa(fecha);
CREATE TABLE IF NOT EXISTS estado (
  fuente TEXT PRIMARY KEY, cursor TEXT, paginas INTEGER, filas INTEGER,
  terminado INTEGER, actualizado TEXT
);
CREATE VIRTUAL TABLE IF NOT EXISTS busca USING fts5(
  nombre, titulo, descripcion, autor,
  content='cosa', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS cosa_ai AFTER INSERT ON cosa BEGIN
  INSERT INTO busca(rowid,nombre,titulo,descripcion,autor)
  VALUES (new.rowid,new.nombre,new.titulo,new.descripcion,new.autor);
END;
CREATE TRIGGER IF NOT EXISTS cosa_ad AFTER DELETE ON cosa BEGIN
  INSERT INTO busca(busca,rowid,nombre,titulo,descripcion,autor)
  VALUES ('delete',old.rowid,old.nombre,old.titulo,old.descripcion,old.autor);
END;
CREATE TRIGGER IF NOT EXISTS cosa_au AFTER UPDATE ON cosa BEGIN
  INSERT INTO busca(busca,rowid,nombre,titulo,descripcion,autor)
  VALUES ('delete',old.rowid,old.nombre,old.titulo,old.descripcion,old.autor);
  INSERT INTO busca(rowid,nombre,titulo,descripcion,autor)
  VALUES (new.rowid,new.nombre,new.titulo,new.descripcion,new.autor);
END;
"""

CAMPOS = ["id", "tipo", "nombre", "titulo", "descripcion", "autor", "icono_url", "repo", "web",
          "version", "licencia", "categoria", "fuente", "fuente_url", "fecha", "instalar", "extra", "visto"]


def abrir():
    con = sqlite3.connect(DB)
    con.executescript(ESQUEMA)
    return con


def s(v):
    """Texto limpio o None; nunca inventa."""
    if v is None:
        return None
    if isinstance(v, (dict, list)):
        return None
    v = str(v).strip()
    return v or None


def js(v):
    if v in (None, {}, [], ""):
        return None
    return json.dumps(v, ensure_ascii=False, sort_keys=True)


def guardar(con, fila):
    fila.setdefault("visto", ahora())
    cols = CAMPOS
    vals = [fila.get(c) for c in cols]
    sets = ",".join("%s=excluded.%s" % (c, c) for c in cols if c != "id")
    con.execute("INSERT INTO cosa(%s) VALUES (%s) ON CONFLICT(id) DO UPDATE SET %s"
                % (",".join(cols), ",".join("?" * len(cols)), sets), vals)


def estado_get(con, fuente):
    r = con.execute("SELECT cursor,paginas,filas,terminado FROM estado WHERE fuente=?", (fuente,)).fetchone()
    return r or (None, 0, 0, 0)


def estado_set(con, fuente, cursor, paginas, filas, terminado):
    con.execute("INSERT INTO estado(fuente,cursor,paginas,filas,terminado,actualizado) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(fuente) DO UPDATE SET cursor=excluded.cursor,paginas=excluded.paginas,"
                "filas=excluded.filas,terminado=excluded.terminado,actualizado=excluded.actualizado",
                (fuente, cursor, paginas, filas, terminado, ahora()))
    con.commit()


# ---------------------------------------------------------------- fuentes

def importar_registro(con, limite_t):
    cursor, paginas, filas, term = estado_get(con, "registro")
    if term:  # ya completo: nueva pasada de refresco desde el principio
        cursor, paginas, filas = None, 0, 0
    while True:
        if time.monotonic() >= limite_t:
            print("registro: corte por --max-minutos; paginas=%d filas=%d (se reanuda)" % (paginas, filas))
            return False
        q = {"limit": "100", "version": "latest"}
        if cursor:
            q["cursor"] = cursor
        url = REGISTRO + "?" + urllib.parse.urlencode(q)
        d = pedir_json(url)
        for it in d.get("servers", []):
            sv = it.get("server") or {}
            meta = it.get("_meta") or {}
            oficial = meta.get("io.modelcontextprotocol.registry/official") or {}
            nombre = s(sv.get("name"))
            if not nombre:
                continue
            repo = sv.get("repository") or {}
            icons = sv.get("icons") or []
            icono = None
            for ic in icons:
                if isinstance(ic, dict) and s(ic.get("src")):
                    icono = s(ic.get("src"))
                    break
            otros_meta = {k: v for k, v in meta.items() if k != "io.modelcontextprotocol.registry/official"}
            extra = {
                "estado_registro": oficial.get("status"),
                "publicado": oficial.get("publishedAt"),
                "actualizado": oficial.get("updatedAt"),
                "repositorio": {k: v for k, v in repo.items() if k != "url"} or None,
                "iconos": icons or None,
                "meta_otros": otros_meta or None,
            }
            guardar(con, dict(
                id="registro:" + nombre, tipo="servidor", nombre=nombre, titulo=s(sv.get("title")),
                descripcion=s(sv.get("description")), autor=None, icono_url=icono,
                repo=s(repo.get("url")), web=s(sv.get("websiteUrl")), version=s(sv.get("version")),
                licencia=None, categoria=None, fuente="registro", fuente_url=url,
                fecha=s(oficial.get("updatedAt") or oficial.get("publishedAt")),
                instalar=js({"packages": sv.get("packages"), "remotes": sv.get("remotes")}),
                extra=js({k: v for k, v in extra.items() if v not in (None, {}, [])})))
            filas += 1
        paginas += 1
        cursor = (d.get("metadata") or {}).get("nextCursor")
        fin = 0 if cursor else 1
        estado_set(con, "registro", cursor, paginas, filas, fin)
        if paginas % 20 == 0:
            print("registro: pagina %d, filas %d" % (paginas, filas), flush=True)
        if fin:
            print("registro: terminado; paginas=%d filas=%d" % (paginas, filas))
            return True


def importar_plugins(con, limite_t):
    d = pedir_json(PLUGINS_URL)
    n = 0
    repo_base = "https://github.com/anthropics/claude-plugins-official"
    for p in d.get("plugins", []):
        nombre = s(p.get("name"))
        if not nombre:
            continue
        a = p.get("author")
        autor = s(a.get("name")) if isinstance(a, dict) else s(a)
        src = p.get("source")
        if isinstance(src, dict):
            repo = s(src.get("url"))
            if repo and not repo.startswith("http") and re.match(r"^[\w.-]+/[\w.-]+$", repo):
                repo = "https://github.com/" + repo
        else:
            repo = repo_base
        extra = {k: p.get(k) for k in ("tags", "keywords", "strict", "lspServers", "mcpServers", "commands",
                                        "agents", "skills", "hooks", "dependencies") if p.get(k)}
        if isinstance(a, dict):
            extra["autor_datos"] = a
        guardar(con, dict(
            id="plugins:" + nombre, tipo="paquete", nombre=nombre, titulo=s(p.get("displayName")),
            descripcion=s(p.get("description")), autor=autor, icono_url=s(p.get("icon")),
            repo=repo, web=s(p.get("homepage")), version=s(p.get("version")), licencia=s(p.get("license")),
            categoria=s(p.get("category")), fuente="plugins", fuente_url=PLUGINS_URL,
            fecha=s(p.get("lastUpdated") or p.get("updatedAt")),
            instalar=js({"source": src}), extra=js(extra)))
        n += 1
    estado_set(con, "plugins", None, 1, n, 1)
    print("plugins: terminado; filas=%d" % n)
    return True


def frontmatter(txt):
    m = re.match(r"^---\s*\n(.*?)\n---\s*(\n|$)", txt, re.S)
    if not m:
        return {}
    out, clave, buf, modo = {}, None, [], None
    for linea in m.group(1).split("\n"):
        mk = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", linea)
        if mk and not linea.startswith(" "):
            if clave:
                out[clave] = " ".join(x.strip() for x in buf).strip() if modo else (buf[0] if buf else "")
            clave, v = mk.group(1), mk.group(2).strip()
            if v in (">", "|", ">-", "|-", ">+", "|+"):
                modo, buf = True, []
            else:
                modo = False
                if len(v) >= 2 and v[0] == v[-1] and v[0] in "\"'":
                    v = v[1:-1]
                buf = [v]
        elif clave:
            modo = True if modo is not None else True
            buf.append(linea)
    if clave:
        out[clave] = " ".join(x.strip() for x in buf).strip() if modo else (buf[0] if buf else "")
    return out


def importar_skills(con, limite_t):
    lista = pedir_json(SKILLS_API)
    n = 0
    for it in lista:
        if it.get("type") != "dir":
            continue
        carp = it["name"]
        url = SKILLS_RAW.format(urllib.parse.quote(carp))
        try:
            txt = pedir(url).decode("utf-8", "replace")
        except RuntimeError as e:
            print("skills: sin SKILL.md en %s (%s)" % (carp, e))
            continue
        fm = frontmatter(txt)
        guardar(con, dict(
            id="skills:" + carp, tipo="skill", nombre=s(fm.get("name")) or carp, titulo=None,
            descripcion=s(fm.get("description")), autor=None, icono_url=None,
            repo="https://github.com/anthropics/skills", web=s(it.get("html_url")), version=None,
            licencia=s(fm.get("license")), categoria=None, fuente="skills", fuente_url=url, fecha=None,
            instalar=js({"ruta_repo": "skills/" + carp, "git": "https://github.com/anthropics/skills.git"}),
            extra=js({k: v for k, v in fm.items() if k not in ("name", "description", "license")})))
        n += 1
    estado_set(con, "skills", None, 1, n, 1)
    print("skills: terminado; filas=%d" % n)
    return True


def importar_modelsdev(con, limite_t):
    d = pedir_json(MODELSDEV)
    n = 0
    for pid, prov in d.items():
        if not isinstance(prov, dict):
            continue
        pnom = s(prov.get("name")) or pid
        for mid, m in (prov.get("models") or {}).items():
            if not isinstance(m, dict):
                continue
            extra = {k: m.get(k) for k in ("attachment", "reasoning", "reasoning_options", "tool_call",
                                            "structured_output", "temperature", "knowledge", "release_date",
                                            "modalities", "open_weights", "limit", "cost", "status",
                                            "canonical_model_id", "interleaved") if m.get(k) is not None}
            guardar(con, dict(
                id="modelsdev:%s/%s" % (pid, mid), tipo="modelo", nombre=s(m.get("id")) or mid,
                titulo=s(m.get("name")), descripcion=s(m.get("description")), autor=pnom,
                icono_url=None, repo=None, web=s(prov.get("doc")), version=None, licencia=None,
                categoria=s(m.get("family")), fuente="modelsdev", fuente_url=MODELSDEV,
                fecha=s(m.get("last_updated") or m.get("release_date")),
                instalar=js({"proveedor": pid, "modelo": mid, "npm": prov.get("npm"), "api": prov.get("api"),
                             "env": prov.get("env")}), extra=js(extra)))
            n += 1
    estado_set(con, "modelsdev", None, 1, n, 1)
    print("modelsdev: terminado; filas=%d" % n)
    return True


def importar_openrouter(con, limite_t):
    d = pedir_json(OPENROUTER)
    n = 0
    for m in d.get("data", []):
        mid = s(m.get("id"))
        if not mid:
            continue
        creado = m.get("created")
        fecha = None
        if isinstance(creado, (int, float)) and creado > 0:
            fecha = datetime.datetime.fromtimestamp(creado, datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        autor = mid.split("/")[0] if "/" in mid else None
        hf = s(m.get("hugging_face_id"))
        extra = {k: m.get(k) for k in ("canonical_slug", "context_length", "architecture", "pricing",
                                        "top_provider", "supported_parameters", "knowledge_cutoff",
                                        "expiration_date", "hugging_face_id") if m.get(k) not in (None, "", [], {})}
        guardar(con, dict(
            id="openrouter:" + mid, tipo="modelo", nombre=mid, titulo=s(m.get("name")),
            descripcion=s(m.get("description")), autor=autor, icono_url=None, repo=None,
            web="https://openrouter.ai/" + mid, version=None, licencia=None, categoria=None,
            fuente="openrouter", fuente_url=OPENROUTER, fecha=fecha,
            instalar=js({"base_url": "https://openrouter.ai/api/v1", "modelo": mid,
                         "endpoints": m.get("endpoints")}), extra=js(extra)))
        n += 1
    estado_set(con, "openrouter", None, 1, n, 1)
    print("openrouter: terminado; filas=%d" % n)
    return True


FUENTES = collections.OrderedDict([
    ("registro", importar_registro), ("plugins", importar_plugins), ("skills", importar_skills),
    ("modelsdev", importar_modelsdev), ("openrouter", importar_openrouter),
])

# ---------------------------------------------------------------- resumen

PATRONES_SECRETOS = [
    ("Bearer ", re.compile(r"Bearer ", re.I)),
    ("sk-+letras", re.compile(r"sk-[A-Za-z]")),
    ("token=+valor largo", re.compile(r"token=[A-Za-z0-9_\-\.]{16,}", re.I)),
]
CAMPOS_TEXTO = ["id", "nombre", "titulo", "descripcion", "autor", "icono_url", "repo", "web", "version",
                "licencia", "categoria", "fuente_url", "instalar", "extra"]


def norm_repo(u):
    if not u:
        return None
    u = u.strip().lower()
    u = re.sub(r"^git\+", "", u)
    u = re.sub(r"/+$", "", u)
    u = re.sub(r"\.git$", "", u)
    u = re.sub(r"/+$", "", u)
    return u or None


def resumen(con):
    q = lambda sql, *a: con.execute(sql, a).fetchall()
    r = {"generado": ahora(), "db_bytes": os.path.getsize(DB)}
    r["total"] = q("SELECT count(*) FROM cosa")[0][0]
    r["por_fuente"] = dict(q("SELECT fuente,count(*) FROM cosa GROUP BY fuente"))
    r["por_tipo"] = dict(q("SELECT tipo,count(*) FROM cosa GROUP BY tipo"))
    r["por_fuente_y_tipo"] = {"%s/%s" % (a, b): c for a, b, c in q(
        "SELECT fuente,tipo,count(*) FROM cosa GROUP BY fuente,tipo")}
    r["con_icono"] = {"total": q("SELECT count(*) FROM cosa WHERE icono_url IS NOT NULL")[0][0],
                      "por_fuente": dict(q("SELECT fuente,count(*) FROM cosa WHERE icono_url IS NOT NULL GROUP BY fuente"))}
    r["con_licencia"] = {"total": q("SELECT count(*) FROM cosa WHERE licencia IS NOT NULL")[0][0],
                         "por_fuente": dict(q("SELECT fuente,count(*) FROM cosa WHERE licencia IS NOT NULL GROUP BY fuente"))}
    r["con_fecha"] = dict(q("SELECT fuente,count(*) FROM cosa WHERE fecha IS NOT NULL GROUP BY fuente"))
    # repetidos por repositorio
    grupos = collections.defaultdict(list)
    for id_, f, repo in q("SELECT id,fuente,repo FROM cosa WHERE repo IS NOT NULL"):
        nr = norm_repo(repo)
        if nr:
            grupos[nr].append((id_, f))
    rep = {k: v for k, v in grupos.items() if len(v) > 1}
    dentro_reg = {k: v for k, v in rep.items() if sum(1 for _, f in v if f == "registro") > 1}
    entre = {k: v for k, v in rep.items() if len({f for _, f in v}) > 1}
    r["repos_repetidos"] = {
        "grupos_total": len(rep), "filas_en_grupos": sum(len(v) for v in rep.values()),
        "grupos_dentro_del_registro": len(dentro_reg),
        "filas_en_grupos_del_registro": sum(sum(1 for _, f in v if f == "registro") for v in dentro_reg.values()),
        "grupos_entre_fuentes": len(entre),
        "mayores": sorted(((k, len(v)) for k, v in rep.items()), key=lambda x: -x[1])[:5],
        "nota": "un monorepo con varios servidores cuenta como repetido sin ser duplicado real",
    }
    # nombres repetidos entre fuentes (minusculas)
    nom = collections.defaultdict(set)
    for f, n in q("SELECT fuente,lower(nombre) FROM cosa WHERE nombre IS NOT NULL AND tipo!='modelo'"):
        nom[n].add(f)
    r["nombres_repetidos_entre_fuentes_no_modelo"] = sum(1 for v in nom.values() if len(v) > 1)
    nm = collections.defaultdict(set)
    for f, n in q("SELECT fuente,lower(nombre) FROM cosa WHERE tipo='modelo'"):
        nm[n].add(f)
    r["nombres_modelo_en_mas_de_una_fuente"] = sum(1 for v in nm.values() if len(v) > 1)
    r["nombres_modelo_repetidos_dentro_de_modelsdev"] = q(
        "SELECT count(*) FROM (SELECT lower(nombre) n FROM cosa WHERE fuente='modelsdev' GROUP BY n HAVING count(*)>1)")[0][0]
    r["mas_recientes"] = [{"id": a, "titulo_o_nombre": b or c, "fecha": d, "fuente": e} for a, b, c, d, e in q(
        "SELECT id,titulo,nombre,fecha,fuente FROM cosa WHERE fecha IS NOT NULL ORDER BY fecha DESC LIMIT 20")]
    r["estado"] = {f: {"paginas": p, "filas": fi, "terminado": bool(t), "actualizado": a}
                   for f, p, fi, t, a in q("SELECT fuente,paginas,filas,terminado,actualizado FROM estado")}
    # secretos
    hall = collections.Counter()
    ejemplos = {}
    for fila in con.execute("SELECT id,%s FROM cosa" % ",".join(CAMPOS_TEXTO)):
        txt = "\n".join(str(x) for x in fila[1:] if x)
        for nombre, rx in PATRONES_SECRETOS:
            if rx.search(txt):
                hall[nombre] += 1
                ejemplos.setdefault(nombre, []).append(fila[0])
    r["secretos_aparentes"] = {"filas_por_patron": dict(hall),
                               "ids_ejemplo": {k: v[:5] for k, v in ejemplos.items()},
                               "nota": "texto de la fuente; no se copia aqui"}
    # FTS
    r["busquedas_fts"] = {}
    for term in ("figma", "postgres", "pdf"):
        n = q("SELECT count(*) FROM busca WHERE busca MATCH ?", term)[0][0]
        top = q("SELECT c.id FROM busca b JOIN cosa c ON c.rowid=b.rowid WHERE busca MATCH ? ORDER BY bm25(busca) LIMIT 5", term)
        r["busquedas_fts"][term] = {"resultados": n, "top5": [x[0] for x in top]}
    with open(os.path.join(AQUI, "resumen.json"), "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: r[k] for k in ("total", "por_fuente", "por_tipo", "db_bytes")}, ensure_ascii=False))
    return r


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("fuente", help="registro|plugins|skills|modelsdev|openrouter|todas|resumen")
    ap.add_argument("--max-minutos", type=float, default=0, help="corta limpio tras N minutos (0 = sin limite)")
    a = ap.parse_args()
    con = abrir()
    if a.fuente == "resumen":
        resumen(con)
        return 0
    if a.fuente == "todas":
        nombres = list(FUENTES)
    elif a.fuente in FUENTES:
        nombres = [a.fuente]
    else:
        print("fuente desconocida: %s" % a.fuente, file=sys.stderr)
        return 2
    limite = time.monotonic() + a.max_minutos * 60 if a.max_minutos > 0 else float("inf")
    rc = 0
    for n in nombres:
        if time.monotonic() >= limite:
            print("%s: omitida por --max-minutos" % n)
            rc = 3
            continue
        try:
            ok = FUENTES[n](con, limite)
            if not ok:
                rc = 3
        except Exception as e:  # el estado ya guardado permite reanudar
            con.commit()
            print("%s: ERROR %s" % (n, e), file=sys.stderr)
            rc = 1
    con.commit()
    return rc


if __name__ == "__main__":
    sys.exit(main())
