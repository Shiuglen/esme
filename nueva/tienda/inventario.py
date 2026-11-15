"""Inventario real de capacidades de este PC para la portada de la Tienda.

Solo lee. Cuenta qué hay instalado (skills, plugins, agentes, servidores MCP) y qué se ha
usado de verdad en las sesiones guardadas de Claude Code. No guarda texto de ninguna
conversación: solo nombres de herramientas, fechas y sumas de fichas.

Uso: python3 inventario.py <salida.json>
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

CASA = Path.home()
RAICES_SKILLS = [
    CASA / ".claude" / "skills",
    CASA / ".claude" / "plugins",
    CASA / ".config" / "Claude" / "local-agent-mode-sessions",
]
SESIONES = CASA / ".claude" / "projects"
CABECERA = re.compile(r"^---\s*\n(.*?)\n---", re.S)


def campo(cab: str, nombre: str) -> str:
    m = re.search(rf"^{nombre}:\s*(.*)$", cab, re.M)
    if not m:
        return ""
    v = m.group(1).strip()
    if v in (">", "|", ">-", "|-", ""):
        resto = cab[m.end():].lstrip("\n")
        lineas = []
        for ln in resto.splitlines():
            if ln.startswith((" ", "\t")):
                lineas.append(ln.strip())
            else:
                break
        v = " ".join(lineas)
    return v.strip().strip("\"'")


def plugin_de(ruta: Path) -> tuple[str, str]:
    """Nombre y descripción del plugin que contiene esta ruta (o «tuyas» si es suelta)."""
    for padre in ruta.parents:
        pj = padre / ".claude-plugin" / "plugin.json"
        if pj.is_file():
            try:
                d = json.loads(pj.read_text(errors="replace"))
                return str(d.get("name") or padre.name), str(d.get("description") or "")
            except Exception:
                return padre.name, ""
        if padre == CASA:
            break
    return "tuyas", "Skills sueltas de tu carpeta personal"


def corta(t: str, n: int) -> str:
    t = re.sub(r"\s+", " ", t).strip()
    return t if len(t) <= n else t[: n - 1].rstrip() + "…"


def instalado():
    skills: dict[tuple[str, str], dict] = {}
    plugins: dict[str, dict] = {}
    agentes: dict[tuple[str, str], dict] = {}
    for raiz in RAICES_SKILLS:
        if not raiz.is_dir():
            continue
        for f in raiz.rglob("SKILL.md"):
            try:
                cab = CABECERA.match(f.read_text(errors="replace")[:6000])
            except Exception:
                continue
            c = cab.group(1) if cab else ""
            nombre = campo(c, "name") or f.parent.name
            p, pd = plugin_de(f)
            plugins.setdefault(p, {"n": p, "d": corta(pd, 150), "skills": 0, "agentes": 0, "usos": 0})
            if (p, nombre) not in skills:
                skills[(p, nombre)] = {"n": nombre, "p": p, "d": corta(campo(c, "description"), 150), "u": 0, "ult": ""}
        for f in raiz.rglob("agents/*.md"):
            try:
                cab = CABECERA.match(f.read_text(errors="replace")[:4000])
            except Exception:
                continue
            c = cab.group(1) if cab else ""
            nombre = campo(c, "name") or f.stem
            p, pd = plugin_de(f)
            plugins.setdefault(p, {"n": p, "d": corta(pd, 150), "skills": 0, "agentes": 0, "usos": 0})
            agentes.setdefault((p, nombre), {"n": nombre, "p": p, "d": corta(campo(c, "description"), 120), "u": 0})
    sueltos = CASA / ".claude" / "agents"
    if sueltos.is_dir():
        for f in sueltos.glob("*.md"):
            cab = CABECERA.match(f.read_text(errors="replace")[:4000])
            c = cab.group(1) if cab else ""
            agentes.setdefault(("tuyas", campo(c, "name") or f.stem),
                               {"n": campo(c, "name") or f.stem, "p": "tuyas", "d": corta(campo(c, "description"), 120), "u": 0})
    for (p, _), _s in skills.items():
        plugins[p]["skills"] += 1
    for (p, _), _a in agentes.items():
        plugins[p]["agentes"] += 1
    return skills, plugins, agentes


def servidores_mcp() -> list[str]:
    try:
        d = json.loads((CASA / ".claude.json").read_text(errors="replace"))
        return sorted((d.get("mcpServers") or {}).keys())
    except Exception:
        return []


def uso():
    usos_skill: Counter = Counter()
    ult_skill: dict[str, str] = {}
    usos_mcp: Counter = Counter()
    herr_mcp: dict[str, set] = defaultdict(set)
    usos_agente: Counter = Counter()
    nativas: Counter = Counter()
    fichas = Counter()
    por_modelo: Counter = Counter()
    por_dia: Counter = Counter()
    vistos: set = set()
    sesiones = 0
    primera, ultima = "", ""
    for f in SESIONES.rglob("*.jsonl"):
        sesiones += 1
        try:
            fh = f.open(errors="replace")
        except Exception:
            continue
        with fh:
            for linea in fh:
                if '"assistant"' not in linea:
                    continue
                if '"tool_use"' not in linea and '"usage"' not in linea:
                    continue
                try:
                    o = json.loads(linea)
                except Exception:
                    continue
                msg = o.get("message") or {}
                if not isinstance(msg, dict):
                    continue
                ts = str(o.get("timestamp") or "")[:10]
                clave = (msg.get("id"), o.get("requestId"))
                repetido = clave in vistos and clave != (None, None)
                vistos.add(clave)
                if ts:
                    primera = ts if not primera or ts < primera else primera
                    ultima = ts if ts > ultima else ultima
                u = msg.get("usage")
                if isinstance(u, dict) and not repetido:
                    e = int(u.get("input_tokens") or 0)
                    cc = int(u.get("cache_creation_input_tokens") or 0)
                    cl = int(u.get("cache_read_input_tokens") or 0)
                    s = int(u.get("output_tokens") or 0)
                    fichas["entrada"] += e
                    fichas["cache_creada"] += cc
                    fichas["cache_leida"] += cl
                    fichas["salida"] += s
                    fichas["llamadas"] += 1
                    por_modelo[str(msg.get("model") or "?")] += e + cc + cl + s
                    if ts:
                        por_dia[ts] += e + cc + cl + s
                for b in msg.get("content") or []:
                    if not isinstance(b, dict) or b.get("type") != "tool_use":
                        continue
                    nombre = str(b.get("name") or "")
                    ent = b.get("input") if isinstance(b.get("input"), dict) else {}
                    if nombre == "Skill":
                        sk = str(ent.get("skill") or ent.get("command") or "").strip().lstrip("/")
                        if sk:
                            usos_skill[sk] += 1
                            if ts > ult_skill.get(sk, ""):
                                ult_skill[sk] = ts
                    elif nombre.startswith("mcp__"):
                        partes = nombre.split("__")
                        srv = partes[1] if len(partes) > 1 else nombre
                        usos_mcp[srv] += 1
                        herr_mcp[srv].add(partes[-1])
                    elif nombre in ("Agent", "Task"):
                        usos_agente[str(ent.get("subagent_type") or "general")] += 1
                    else:
                        nativas[nombre] += 1
    return dict(usos_skill=usos_skill, ult_skill=ult_skill, usos_mcp=usos_mcp, herr_mcp=herr_mcp,
                usos_agente=usos_agente, nativas=nativas, fichas=fichas, por_modelo=por_modelo,
                por_dia=por_dia, sesiones=sesiones, primera=primera, ultima=ultima)


def main() -> None:
    salida = Path(sys.argv[1])
    skills, plugins, agentes = instalado()
    u = uso()
    # Casar el uso con lo instalado: «plugin:skill» o «skill» a secas.
    por_nombre: dict[str, list] = defaultdict(list)
    for (p, n), s in skills.items():
        por_nombre[n].append(s)
    sin_casar = Counter()
    for sk, veces in u["usos_skill"].items():
        p, _, n = sk.rpartition(":")
        dest = None
        if p and (p, n) in skills:
            dest = skills[(p, n)]
        elif por_nombre.get(n):
            dest = por_nombre[n][0]
        if dest is None:
            sin_casar[sk] += veces
            continue
        dest["u"] += veces
        dest["ult"] = max(dest["ult"], u["ult_skill"].get(sk, ""))
    for s in skills.values():
        plugins[s["p"]]["usos"] += s["u"]
    for (p, n), a in agentes.items():
        a["u"] = u["usos_agente"].get(n, 0) + u["usos_agente"].get(f"{p}:{n}", 0)

    lista = sorted(skills.values(), key=lambda s: (-s["u"], s["p"], s["n"]))
    f = u["fichas"]
    total_fichas = f["entrada"] + f["cache_creada"] + f["cache_leida"] + f["salida"]
    dias = sorted(u["por_dia"].items())
    datos = {
        "generado": datetime.now(timezone.utc).astimezone().strftime("%Y-%m-%d %H:%M"),
        "totales": {
            "skills": len(lista),
            "skills_usadas": sum(1 for s in lista if s["u"]),
            "plugins": len(plugins),
            "plugins_usados": sum(1 for p in plugins.values() if p["usos"]),
            "agentes": len(agentes),
            "agentes_usados": sum(1 for a in agentes.values() if a["u"]),
            "servidores_mcp": len(servidores_mcp()),
            "sesiones": u["sesiones"],
            "llamadas": f["llamadas"],
            "fichas": total_fichas,
            "fichas_releer": f["cache_leida"],
            "fichas_salida": f["salida"],
            "desde": u["primera"],
            "hasta": u["ultima"],
        },
        "skills": lista,
        "plugins": sorted(plugins.values(), key=lambda p: (-p["usos"], -p["skills"], p["n"])),
        "agentes": sorted(agentes.values(), key=lambda a: (-a["u"], a["n"])),
        "mcp": [{"n": s, "u": u["usos_mcp"].get(s, 0), "h": len(u["herr_mcp"].get(s, ()))} for s in servidores_mcp()],
        "mcp_usados": [{"n": s, "u": c, "h": len(u["herr_mcp"][s])} for s, c in u["usos_mcp"].most_common(40)],
        "nativas": [{"n": n, "u": c} for n, c in u["nativas"].most_common(14)],
        "modelos": [{"n": n, "f": c} for n, c in u["por_modelo"].most_common(8)],
        "dias": [{"d": d, "f": c} for d, c in dias[-60:]],
        "skills_usadas_sin_instalar": [{"n": n, "u": c} for n, c in sin_casar.most_common(20)],
    }
    salida.write_text(json.dumps(datos, ensure_ascii=False, separators=(",", ":")))
    t = datos["totales"]
    print(f"skills: {t['skills']} (usadas {t['skills_usadas']}) | plugins: {t['plugins']} (usados {t['plugins_usados']}) | "
          f"agentes: {t['agentes']} (usados {t['agentes_usados']}) | servidores MCP: {t['servidores_mcp']}")
    print(f"sesiones: {t['sesiones']} | llamadas: {t['llamadas']} | fichas: {t['fichas']:,} "
          f"(releer {t['fichas_releer']:,}; salida {t['fichas_salida']:,}) | {t['desde']} a {t['hasta']}")
    print("más usadas:", ", ".join(f"{s['p']}:{s['n']}×{s['u']}" for s in lista[:14] if s["u"]))
    print("MCP usados:", ", ".join(f"{m['n']}×{m['u']}" for m in datos["mcp_usados"][:12]))
    print("nativas:", ", ".join(f"{m['n']}×{m['u']}" for m in datos["nativas"][:8]))
    print("modelos:", ", ".join(f"{m['n']}={m['f']:,}" for m in datos["modelos"][:5]))
    print("sin casar:", ", ".join(f"{m['n']}×{m['u']}" for m in datos["skills_usadas_sin_instalar"][:10]))
    print(f"tamaño del JSON: {salida.stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
