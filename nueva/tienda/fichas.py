"""Fichas reales de los paquetes (plugins) instalados en este PC. Solo lectura.
Uso: python3 fichas.py   (escribe fichas.json junto a este fichero)"""
from __future__ import annotations
import base64, json, os, re, subprocess, glob
from datetime import datetime
from pathlib import Path

CASA = Path.home()
AQUI = Path(__file__).resolve().parent
INV = Path(os.environ.get("ESME_TIENDA_INVENTARIO") or (Path.cwd() / "inventario.json"))
CAB = re.compile(r"^---\s*\n(.*?)\n---", re.S)
SECRETO = [re.compile(p) for p in (r"sk-[A-Za-z0-9_\-]{12,}", r"ghp_[A-Za-z0-9]{8,}", r"Bearer\s+[A-Za-z0-9._\-]{8,}", r"token=[^\s&\"')]+")]
IMG = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
PROG = {".sh", ".py", ".js", ".mjs"}


def limpia(t) -> str:
    t = re.sub(r"\s+", " ", str(t or "")).strip()
    for r in SECRETO:
        t = r.sub("[SECRETO]", t)
    return t


def corta(t: str, n: int) -> str:
    t = limpia(t)
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def frases(t: str, n: int) -> str:
    """Hasta n caracteres, pero por frases enteras: nunca a media palabra ni con un signo colgando."""
    t = limpia(t)
    if len(t) <= n:
        return t
    out = ""
    for p in re.split(r"(?<=[.!?])\s+", t):
        if len(out) + len(p) + 1 > n:
            break
        out = (out + " " + p).strip()
    if out:
        return out
    return t[:n].rsplit(" ", 1)[0].rstrip(" ,;:—–-(") + "…"


SIGLAS = {"ai": "AI", "adr": "ADR", "api": "API", "ui": "UI", "ux": "UX", "mcp": "MCP", "seo": "SEO", "sdk": "SDK",
          "cli": "CLI", "ci": "CI", "pr": "PR", "qa": "QA", "tdd": "TDD", "gdpr": "GDPR", "pdf": "PDF", "sql": "SQL",
          "ado": "ADO", "ag2": "AG2", "b2b": "B2B", "hq": "HQ", "md": "MD", "db": "DB", "ml": "ML", "llm": "LLM", "ios": "iOS"}


def titulo(nombre: str) -> str:
    """«searchfit-seo» → «Searchfit SEO»: mayúscula inicial y las siglas, como siglas."""
    palabras = nombre.replace("-", " ").replace("_", " ").split()
    # «21st» se queda «21st»: title() lo dejaría en «21St»
    return " ".join(SIGLAS.get(p.lower()) or (p.lower() if re.fullmatch(r"\d+(st|nd|rd|th)", p.lower()) else p.title()) for p in palabras)


MOMENTOS = {"SessionStart": "al empezar una sesión", "SessionEnd": "al cerrar la sesión",
            "UserPromptSubmit": "cuando envías un mensaje", "PreToolUse": "antes de usar una herramienta",
            "PostToolUse": "después de usar una herramienta", "Stop": "al terminar una respuesta",
            "SubagentStop": "cuando termina un ayudante", "PreCompact": "antes de resumir la conversación",
            "Notification": "cuando hay un aviso"}


def momentos(r: Path, man: dict) -> str:
    """En qué momentos se pone en marcha sola, leído de lo que declara; vacío si no se puede leer."""
    h = man.get("hooks")
    if isinstance(h, str):
        h = jload(r / h.lstrip("./"))
    if not isinstance(h, dict):
        h = jload(r / "hooks" / "hooks.json")
    if isinstance(h, dict) and isinstance(h.get("hooks"), dict):
        h = h["hooks"]
    if not isinstance(h, dict):
        return ""
    ms = [MOMENTOS[k] for k in h if k in MOMENTOS]
    if not ms:
        return ""
    t = ms[0] if len(ms) == 1 else ", ".join(ms[:-1]) + " y " + ms[-1]
    return t[0].upper() + t[1:]


def campo(cab: str, nombre: str) -> str:
    m = re.search(rf"^{nombre}:\s*(.*)$", cab, re.M)
    if not m:
        return ""
    v = m.group(1).strip()
    if v in (">", "|", ">-", "|-", "") :
        ls = []
        for ln in cab[m.end():].lstrip("\n").splitlines():
            if ln.startswith((" ", "\t", "-")):
                ls.append(ln.strip())
            else:
                break
        v = " ".join(ls)
    return v.strip().strip("\"'")


def cabecera(f: Path, n=6000) -> str:
    try:
        m = CAB.match(f.read_text(errors="replace")[:n])
        return m.group(1) if m else ""
    except Exception:
        return ""


def jload(f: Path):
    try:
        return json.loads(f.read_text(errors="replace"))
    except Exception:
        return None


def recorre(raiz: Path):
    for d, ds, fs in os.walk(raiz):
        ds[:] = [x for x in ds if x not in ("node_modules", ".git")]
        for f in fs:
            yield Path(d) / f


def origen(r: Path) -> str:
    s = str(r)
    m = re.search(r"/\.claude/plugins/(?:marketplaces|cache)/([^/]+)/", s)
    if m:
        return f"El marketplace {m.group(1)}"
    if "/local-agent-mode-sessions/" in s:
        return "La aplicación de Claude"
    if "/.claude/plugins/" in s:
        return "La carpeta de plugins de Claude Code"
    return "Tu carpeta personal"


def frase(t: str) -> str:
    t = limpia(t)
    m = re.match(r"(.+?[.!?])(\s|$)", t)
    f = m.group(1) if m else t
    if len(f) < 24 and len(t) > len(f):  # «e.g.» y abreviaturas: una frase tan corta no es la idea entera
        m2 = re.match(r"(.+?[.!?]\s+.+?[.!?])(\s|$)", t)
        f = m2.group(1) if m2 else t
    return f  # entera: quien la enseña la acorta por frases, no por caracteres


def plano(md: str) -> str:
    md = re.sub(r"```.*?```", " ", md, flags=re.S)
    md = re.sub(r"<!--.*?-->", " ", md, flags=re.S)
    md = re.sub(r"!\[[^\]]*\]\([^)]*\)", " ", md)
    md = re.sub(r"\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)", " ", md)
    md = re.sub(r"<[^>]+>", " ", md)
    md = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", md)
    md = re.sub(r"^\s{0,3}#{1,6}\s*", "", md, flags=re.M)
    md = re.sub(r"[*_`>|]+", " ", md)
    md = re.sub(r"^\s*[-=]{3,}\s*$", " ", md, flags=re.M)
    return md


def icono(r: Path, man: dict):
    cands = []
    ic = man.get("icon")
    if isinstance(ic, str) and ic and "://" not in ic and not ic.startswith("data:"):
        cands.append(r / ic.lstrip("./"))
    for sub in ("", ".claude-plugin", "assets"):
        for base in ("icon", "logo"):
            for e in (".png", ".svg", ".jpg", ".jpeg", ".webp"):
                cands.append(r / sub / (base + e))
    for c in cands:
        try:
            if not c.is_file() or c.stat().st_size == 0 or not c.resolve().is_relative_to(r.resolve()):
                continue
            if c.suffix.lower() == ".svg" and c.stat().st_size < 60_000:
                return "data:image/svg+xml;base64," + base64.b64encode(c.read_bytes()).decode()
            p = subprocess.run(["convert", str(c) + ("[0]" if c.suffix.lower() == ".gif" else ""), "-resize", "256x256>", "-strip", "png:-"],
                               capture_output=True, timeout=30)
            if p.returncode == 0 and p.stdout:
                return "data:image/png;base64," + base64.b64encode(p.stdout).decode()
        except Exception:
            continue
    return None


def servidores(r: Path, man: dict) -> list[str]:
    nombres = []
    for d in (jload(r / ".mcp.json"), {"mcpServers": man.get("mcpServers")}):
        if isinstance(d, dict):
            s = d.get("mcpServers") if isinstance(d.get("mcpServers"), dict) else (d if d is not None and "mcpServers" not in d else None)
            if isinstance(s, dict):
                nombres += [str(k) for k, v in s.items() if isinstance(v, dict)]
    return sorted(set(nombres))


def paquete(r: Path, man: dict, uso: dict, mkt_nombre=None):
    nombre = str(man.get("name") or r.name)
    sk = []
    permisos = []
    for f in sorted((r / "skills").glob("*/SKILL.md")):
        c = cabecera(f)
        n = campo(c, "name") or f.parent.name
        sk.append((n, campo(c, "description")))
        at = campo(c, "allowed-tools")
        if at:
            permisos += [x.strip().strip("\"'") for x in re.split(r"[,\s\[\]]+", at) if x.strip().strip("\"'")]
        else:
            m = re.search(r"^allowed-tools:\s*\n((?:\s*-.*\n?)+)", c, re.M)
            if m:
                permisos += [x.strip("- \t\"'") for x in m.group(1).splitlines() if x.strip()]
    ag = []
    for f in sorted((r / "agents").glob("*.md")):
        c = cabecera(f, 4000)
        ag.append((campo(c, "name") or f.stem, campo(c, "description")))
    orden = sorted(f.stem for f in (r / "commands").glob("*.md")) if (r / "commands").is_dir() else []
    srv = servidores(r, man)
    if not (sk or ag or srv):
        return None
    skills = []
    for n, d in sk:
        u = uso.get((nombre, n), {})
        skills.append({"n": limpia(n), "d": limpia(d), "u": int(u.get("u", 0)), "ult": u.get("ult", "") or ""})
    skills.sort(key=lambda s: (-s["u"], s["n"]))
    agentes = [{"n": limpia(n), "d": frases(d, 280)} for n, d in ag]
    peso = round(sum(len(limpia(n)) + len(limpia(d)) for n, d in sk + ag) / 4)
    # toca
    toca = []
    hooks = man.get("hooks") or (r / "hooks" / "hooks.json").is_file()
    progs = imgs = 0
    for f in recorre(r):
        e = f.suffix.lower()
        if e in PROG:
            progs += 1
        if e in IMG:
            imgs += 1
    if hooks:
        toca.append({"clave": "hooks", "texto": "Se pone en marcha sola en ciertos momentos", "detalle": momentos(r, man if isinstance(man, dict) else {})})
    if srv:
        toca.append({"clave": "servicios", "texto": "Se conecta a servicios de fuera", "detalle": ", ".join(srv)})
    if progs:
        toca.append({"clave": "programas", "texto": "Trae programas que puede ejecutar", "detalle": f"{progs} fichero{'' if progs == 1 else 's'} de programa"})
    pu = sorted({p for p in permisos if re.match(r"[A-Za-z]", p)})
    if pu:
        toca.append({"clave": "herramientas", "texto": "Pide estas herramientas", "detalle": limpia(", ".join(pu))[:300]})
    if not toca:
        toca.append({"clave": "solo_texto", "texto": "Solo instrucciones: no trae programas", "detalle": ""})
    nov = None
    cl = r / "CHANGELOG.md"
    if cl.is_file():
        t = cl.read_text(errors="replace")
        partes = re.split(r"^##\s+", t, flags=re.M)
        if len(partes) > 1:
            p = partes[1]
            tit, _, cuerpo = p.partition("\n")
            v = re.search(r"v?\d+\.\d+(?:\.\d+)?[\w.\-]*", tit)
            nov = {"version": limpia(v.group(0) if v else tit)[:40], "texto": frases(plano(cuerpo), 420)}
    leeme = None
    rd = next((r / x for x in ("README.md", "readme.md", "Readme.md") if (r / x).is_file()), None)
    if rd:
        tx = limpia(plano(rd.read_text(errors="replace")[:6000]))
        leeme = tx[:900] if tx else None
    desc = str(man.get("description") or "") or (sk[0][1] if sk else "")
    a = man.get("author")
    autor = a.get("name") if isinstance(a, dict) else a
    rep = man.get("repository")
    rep = rep.get("url") if isinstance(rep, dict) else rep
    def url(x):
        x = limpia(x) if isinstance(x, str) else ""
        return x if x.startswith("http") and "@" not in x.split("/")[2] else None
    kw = man.get("keywords") if isinstance(man.get("keywords"), list) else []
    return {
        "id": limpia(nombre), "nombre": limpia(man.get("displayName") or titulo(nombre)),
        "autor": limpia(autor) or None, "linea": frase(desc), "descripcion": frases(desc, 900),
        "icono": icono(r, man), "version": limpia(man.get("version")) or None, "licencia": limpia(man.get("license")) or None,
        "web": url(man.get("homepage")), "repositorio": url(rep),
        "categorias": [limpia(k) for k in kw if isinstance(k, str)][:6], "origen": origen(r),
        "skills": skills, "agentes": agentes, "ordenes": [limpia(o) for o in orden], "servidores": srv,
        "usos": sum(s["u"] for s in skills), "ult": max([s["ult"] for s in skills] or [""]),
        "peso": peso, "toca": toca, "novedades": nov, "leeme": leeme, "imagenes": imgs,
    }


def main():
    inv = jload(INV) or {}
    uso = {(s["p"], s["n"]): s for s in inv.get("skills", [])}
    if not uso:  # sin inventario a mano, los usos ya contados no se pierden: salen de la ficha anterior
        antes = jload(AQUI / "fichas.json") or {}
        for a in antes.get("apps", []):
            for s in a.get("skills", []):
                uso[(a["id"], s["n"])] = {"u": s.get("u", 0), "ult": s.get("ult", "")}
    manifiestos = []
    for g in sorted(glob.glob(str(CASA / ".config/Claude/local-agent-mode-sessions/*/*/rpm/plugin_*/.claude-plugin/plugin.json"))):
        manifiestos.append(Path(g))
    base = CASA / ".claude" / "plugins"
    for d, ds, fs in os.walk(base):
        ds[:] = sorted(x for x in ds if x not in ("node_modules", ".git"))
        if os.path.basename(d) == ".claude-plugin" and "plugin.json" in fs:
            manifiestos.append(Path(d) / "plugin.json")
    apps, vistos = [], set()
    for mf in manifiestos:
        man = jload(mf)
        if not isinstance(man, dict):
            continue
        r = mf.parent.parent
        nombre = str(man.get("name") or r.name)
        if nombre in vistos:
            continue
        ficha = paquete(r, man, uso)
        if ficha:
            vistos.add(nombre)
            apps.append(ficha)
    # skills sueltas
    sueltas = []
    for f in sorted((CASA / ".claude" / "skills").glob("*/SKILL.md")):
        c = cabecera(f)
        n = campo(c, "name") or f.parent.name
        at = campo(c, "allowed-tools")
        sueltas.append((n, campo(c, "description"), at))
    if sueltas:
        sk = []
        for n, d, _ in sueltas:
            u = uso.get(("tuyas", n), {})
            sk.append({"n": limpia(n), "d": limpia(d), "u": int(u.get("u", 0)), "ult": u.get("ult", "") or ""})
        sk.sort(key=lambda s: (-s["u"], s["n"]))
        pu = sorted({x.strip("[]\"' ") for _, _, a in sueltas for x in re.split(r"[,\s]+", a) if re.match(r"[A-Za-z]", x.strip("[]\"' "))})
        toca = [{"clave": "herramientas", "texto": "Pide estas herramientas", "detalle": limpia(", ".join(pu))[:300]}] if pu else \
               [{"clave": "solo_texto", "texto": "Solo instrucciones: no trae programas", "detalle": ""}]
        apps.append({"id": "tuyas", "nombre": "Tuyas", "autor": None, "linea": "Las skills sueltas de tu carpeta personal.",
                     "descripcion": "Skills sueltas que guardas en tu carpeta personal de Claude Code, fuera de cualquier paquete.",
                     "icono": None, "version": None, "licencia": None, "web": None, "repositorio": None, "categorias": [],
                     "origen": "Tu carpeta personal", "skills": sk, "agentes": [], "ordenes": [], "servidores": [],
                     "usos": sum(s["u"] for s in sk), "ult": max([s["ult"] for s in sk] or [""]),
                     "peso": round(sum(len(limpia(n)) + len(limpia(d)) for n, d, _ in sueltas) / 4), "toca": toca,
                     "novedades": None, "leeme": None, "imagenes": 0})
    apps.sort(key=lambda a: (-a["usos"], -len(a["skills"]), a["id"]))
    tot = inv.get("totales", {})
    out = {"generado": datetime.now().strftime("%Y-%m-%d %H:%M"),
           "totales": {"apps": len(apps), "con_icono": sum(1 for a in apps if a["icono"]),
                       "skills": sum(len(a["skills"]) for a in apps),
                       "usadas": sum(1 for a in apps for s in a["skills"] if s["u"] > 0),
                       "sesiones": int(tot.get("sesiones", 0)) if isinstance(tot, dict) else 0},
           "apps": apps}
    (AQUI / "fichas.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(out["totales"])


main()
