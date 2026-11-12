#!/usr/bin/env python3
"""La mochila: qué carga Claude Code en cada sesión y qué se usa de verdad.

Dos medidas, las dos con cifras y nombres de herramientas, nunca con el texto de una conversación:

  usos   Lee las transcripciones (~/.claude/projects) y cuenta qué herramientas, skills, subagentes y
         conectores se llamaron, y en cuántas sesiones.
  peso   Abre Claude Code en una carpeta vacía, con las mismas órdenes que el Taller y una pregunta mínima,
         una vez por mochila, y apunta las fichas de la primera llamada. Gasta de tu plan cuatro llamadas cortas.

    python3 scripts/mochila_sesiones.py usos
    python3 scripts/mochila_sesiones.py peso
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

RAIZ = Path.home() / ".claude" / "projects"
PREGUNTA = "Responde solo con la palabra: ok"
# Lo mismo que quita la app al lanzar un motor: con esto dentro, la medida saldría con la cuenta de otra sesión.
FUERA_DEL_ENTORNO = ("ANTHROPIC_BASE_URL", "CLAUDE_CODE_MESSAGING_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDECODE")
# Las mismas banderas que `MOCHILA_JUSTA` en app/src/main/motores/claude-cli.ts (una prueba vigila que no se separen).
# Como abre Claude Code el Taller: `ARGS_CLAUDE_CLI` (acp-motores.ts) más el permiso por stdio (claude-cli.ts).
ARGS_DE_ESME = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
                "--permission-mode", "default", "--permission-prompt-tool", "stdio"]
JUSTA = ["--strict-mcp-config", "--disable-slash-commands", "--disallowedTools", "Agent,Workflow"]
MOCHILAS = [
    ("entera, como la abre Claude Code", []),
    ("sin tus conectores", JUSTA[:1]),
    ("sin conectores ni skills", JUSTA[:2]),
    ("justa, la que usa Esme", JUSTA),
]
CLASES = ("nativa", "conector", "subagente", "skill")
_CAMPOS = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")


def clase_de(nombre: str, entrada: dict) -> tuple[str, str]:
    """A qué clase pertenece una llamada y con qué nombre se cuenta."""
    if nombre == "Skill":
        return "skill", str(entrada.get("skill") or "?").lstrip("/")
    if nombre in ("Agent", "Task"):
        return "subagente", str(entrada.get("subagent_type") or "general-purpose")
    if nombre.startswith("mcp__"):
        return "conector", nombre.split("__")[1]
    return "nativa", nombre


def contar_usos(ficheros) -> dict:
    """Cuenta las llamadas a herramientas. Una sesión retomada copia sus mensajes a otro fichero: cada llamada cuenta una vez."""
    vistos: set[str] = set()
    clases: dict[str, dict[str, dict]] = {c: {} for c in CLASES}
    n = 0
    for f in ficheros:
        n += 1
        with open(f, encoding="utf-8", errors="replace") as fh:
            for linea in fh:
                if '"tool_use"' not in linea:
                    continue
                try:
                    o = json.loads(linea)
                except ValueError:
                    continue
                if not isinstance(o, dict) or o.get("type") != "assistant":
                    continue
                contenido = (o.get("message") or {}).get("content")
                for b in contenido if isinstance(contenido, list) else []:
                    if not isinstance(b, dict) or b.get("type") != "tool_use" or b.get("id") in vistos:
                        continue
                    if b.get("id"):
                        vistos.add(b["id"])
                    entrada = b.get("input") if isinstance(b.get("input"), dict) else {}
                    clase, clave = clase_de(str(b.get("name") or "?"), entrada)
                    d = clases[clase].setdefault(clave, {"usos": 0, "sesiones": set()})
                    d["usos"] += 1
                    d["sesiones"].add(str(f))
    for porclave in clases.values():
        for d in porclave.values():
            d["sesiones"] = len(d["sesiones"])
    return {"ficheros": n, "usos": sum(d["usos"] for p in clases.values() for d in p.values()), "clases": clases}


def lanzar_claude(claude: str):
    """Abre Claude Code como el Taller, le hace la pregunta y devuelve la línea `result` del turno."""
    def lanzar(extra: list[str], cwd: str) -> str:
        env = {k: v for k, v in os.environ.items() if k not in FUERA_DEL_ENTORNO}
        pregunta = {"type": "user", "message": {"role": "user", "content": [{"type": "text", "text": PREGUNTA}]}}
        p = subprocess.Popen([claude, *ARGS_DE_ESME, *extra, "--no-session-persistence"], cwd=cwd, env=env, text=True,
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        try:
            p.stdin.write(json.dumps(pregunta) + "\n")
            p.stdin.flush()
            for linea in p.stdout:
                if linea.startswith("{") and json.loads(linea).get("type") == "result":
                    return linea
            return ""
        finally:
            p.kill()
    return lanzar


def pesar(lanzar, cwd: str) -> list[dict]:
    """Las fichas de la primera llamada con cada mochila. Una que falla se apunta sin cifra y la medida sigue."""
    filas = []
    for nombre, extra in MOCHILAS:
        try:
            uso = json.loads(lanzar(list(extra), cwd)).get("usage") or {}
            contexto = sum(int(uso.get(k) or 0) for k in _CAMPOS) or None
            filas.append({"mochila": nombre, "contexto": contexto, "salida": int(uso.get("output_tokens") or 0)})
        except (ValueError, OSError, AttributeError, subprocess.SubprocessError):
            filas.append({"mochila": nombre, "contexto": None, "salida": 0})
    return filas


def _miles(n: int) -> str:
    return f"{n:,}".replace(",", ".")


def pintar_peso(filas: list[dict]) -> str:
    entera = filas[0]["contexto"] if filas else None
    lineas = ["Fichas de la primera llamada, en una carpeta vacía:"]
    for f in filas:
        if f["contexto"] is None:
            lineas.append(f"  {f['mochila']:<34} sin medida")
            continue
        cambio = ""
        if entera and f["contexto"] != entera:
            cambio = f"  {(f['contexto'] - entera) / entera * 100:+.1f} %".replace(".", ",").replace("-", "−")
        lineas.append(f"  {f['mochila']:<34} {_miles(f['contexto']):>9}{cambio}")
    return "\n".join(lineas)


def pintar_usos(r: dict, cuantas: int) -> str:
    lineas = [f"{_miles(r['usos'])} llamadas a herramientas en {_miles(r['ficheros'])} ficheros de sesión."]
    for clase in CLASES:
        porclave = r["clases"][clase]
        usos = sum(d["usos"] for d in porclave.values())
        parte = f"{usos / r['usos'] * 100:.1f} %".replace(".", ",") if r["usos"] else "0 %"
        lineas.append(f"\n{clase}: {len(porclave)} distintas, {_miles(usos)} llamadas ({parte})")
        orden = sorted(porclave.items(), key=lambda kv: (-kv[1]["usos"], kv[0]))[:cuantas]
        lineas += [f"  {clave:<40} {_miles(d['usos']):>7} en {d['sesiones']} sesiones" for clave, d in orden]
    return "\n".join(lineas)


def _ficheros(rutas: list[str]) -> list[Path]:
    salida: list[Path] = []
    for r in rutas or [str(RAIZ)]:
        p = Path(r).expanduser()
        salida += sorted(p.rglob("*.jsonl")) if p.is_dir() else [p]
    return salida


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="medida", required=True)
    u = sub.add_parser("usos", help="qué se llamó de verdad en tus sesiones")
    u.add_argument("rutas", nargs="*", help="carpetas o ficheros .jsonl (por defecto, ~/.claude/projects)")
    u.add_argument("--cuantas", type=int, default=12, help="cuántas enseñar de cada clase")
    p = sub.add_parser("peso", help="cuántas fichas lleva la primera llamada con cada mochila")
    p.add_argument("--claude", default="claude", help="el binario de Claude Code")
    for s in (u, p):
        s.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if a.medida == "usos":
        r = contar_usos(_ficheros(a.rutas))
        print(json.dumps(r, ensure_ascii=False, indent=1) if a.json else pintar_usos(r, a.cuantas))
        return 0
    with tempfile.TemporaryDirectory(prefix="esme-mochila-") as vacia:
        filas = pesar(lanzar_claude(a.claude), vacia)
    print(json.dumps(filas, ensure_ascii=False, indent=1) if a.json else pintar_peso(filas))
    return 0 if all(f["contexto"] for f in filas) else 1


if __name__ == "__main__":
    sys.exit(main())
