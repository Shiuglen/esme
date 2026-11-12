"""La mochila de Claude Code: qué se usa de verdad y cuánto pesa cada forma de abrirlo."""
import importlib.util
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("mochila_sesiones", RAIZ / "scripts" / "mochila_sesiones.py")
mochila = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mochila)


def _llamada(ident, nombre, entrada=None, tipo="assistant"):
    return json.dumps({"type": tipo, "message": {"content": [{"type": "text", "text": "voy"},
                      {"type": "tool_use", "id": ident, "name": nombre, "input": entrada or {}}]}})


def test_cuenta_cada_clase_con_su_nombre_y_sus_sesiones(tmp_path):
    a, b = tmp_path / "a.jsonl", tmp_path / "b.jsonl"
    a.write_text("\n".join([
        _llamada("1", "Bash", {"command": "ls"}),
        _llamada("2", "Skill", {"skill": "/superpowers:brainstorming"}),
        _llamada("3", "Agent", {"subagent_type": "investigador"}),
        _llamada("4", "Agent"),
        _llamada("5", "mcp__shadcn__buscar"),
        "esto no es json pero dice \"tool_use\"",
        json.dumps({"type": "assistant", "message": {"content": "un texto que nombra \"tool_use\""}}),
        _llamada("6", "Bash", tipo="user"),            # lo que no dijo el modelo no cuenta
    ]), encoding="utf-8")
    # la sesión retomada copia las llamadas 1 y 2 y añade una
    b.write_text("\n".join([_llamada("1", "Bash"), _llamada("2", "Skill", {"skill": "superpowers:brainstorming"}),
                            _llamada("7", "Bash")]), encoding="utf-8")
    r = mochila.contar_usos([a, b])
    assert r["ficheros"] == 2 and r["usos"] == 6
    assert r["clases"]["nativa"] == {"Bash": {"usos": 2, "sesiones": 2}}
    assert r["clases"]["skill"] == {"superpowers:brainstorming": {"usos": 1, "sesiones": 1}}
    assert r["clases"]["subagente"] == {"investigador": {"usos": 1, "sesiones": 1}, "general-purpose": {"usos": 1, "sesiones": 1}}
    assert r["clases"]["conector"] == {"shadcn": {"usos": 1, "sesiones": 1}}
    texto = mochila.pintar_usos(r, 5)
    assert "6 llamadas a herramientas en 2 ficheros" in texto
    assert "nativa: 1 distintas, 2 llamadas (33,3 %)" in texto
    assert "ls" not in texto.split() and "voy" not in texto      # ni la orden ni lo que dijo el modelo


def test_pesa_cada_mochila_y_sigue_si_una_falla():
    pedidas = []
    fichas = {(): (2, 66_050, 11_382), tuple(mochila.JUSTA[:2]): (2, 24_483, 17_022), tuple(mochila.JUSTA_DE_ANTES): (2, 0, 17_861),
              tuple(mochila.JUSTA): (2, 0, 14_000), tuple(mochila.SIN_HERRAMIENTAS): (2, 0, 9_000)}

    def lanzar(extra, cwd):
        pedidas.append(extra)
        if extra == mochila.JUSTA[:1]:
            return "Claude Code se cerró"
        return json.dumps({"usage": dict(zip(("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"), fichas[tuple(extra)]),
                                         output_tokens=4)})

    filas = mochila.pesar(lanzar, "/vacia")
    assert pedidas == [[], mochila.JUSTA[:1], mochila.JUSTA[:2], mochila.JUSTA_DE_ANTES, mochila.JUSTA, mochila.SIN_HERRAMIENTAS]
    assert [f["contexto"] for f in filas] == [77_434, None, 41_507, 17_863, 14_002, 9_002]
    texto = mochila.pintar_peso(filas)
    assert "77.434" in texto and "sin medida" in texto
    assert "17.863  −76,9 %" in texto and "14.002  −81,9 %" in texto


def test_lo_que_anade_cada_herramienta_sale_de_abrirla_sola():
    # sin nativas la sesión pesa 9.000 (500 son del conector); Bash añade 2.000, Read 400 y CronCreate 900
    pesa = {"Bash": 2_000, "CronCreate": 900, "Read": 400}
    pedidas = []

    def abrir(extra, cwd):
        pedidas.append(extra)
        v = {"version": "2.1.319", "herramientas": ["Read", "Bash", "CronCreate", "mcp__de_un_plugin__x"], "ganchos": 8_000, "contexto": 12_300}
        if "--tools" in extra:
            juego = [n for n in extra[extra.index("--tools") + 1].split(",") if n]
            v["contexto"] = (9_000 + sum(pesa[n] for n in juego)) if juego else 8_500
        return v

    r = mochila.pesar_herramientas(abrir, "/vacia", hilos=1)
    assert pedidas[0] == mochila.JUSTA_DE_ANTES                       # la lista de herramientas sale de la justa de antes
    assert all(p[:4] == mochila.JUSTA_DE_ANTES for p in pedidas)
    assert sorted(p[5] for p in pedidas[1:]) == ["", "Bash", "Bash,CronCreate", "CronCreate", "Read"]   # ninguna de conector
    assert r["sin_nativas"] == 9_000 and r["nada"] == 8_500 and r["antes"] == 12_300
    assert r["pesos"] == pesa
    texto = mochila.pintar_herramientas(r)
    assert "anuncia 4 herramientas (3 nativas)" in texto and "12.300" in texto
    assert texto.index("Bash") < texto.index("CronCreate") < texto.index("Read")     # de la que más añade a la que menos
    assert "8.000 caracteres, unas 2.000 fichas" in texto and "3.300" in texto


def test_una_herramienta_sin_medida_no_tumba_las_demas():
    def abrir(extra, cwd):
        juego = extra[extra.index("--tools") + 1] if "--tools" in extra else None
        return {"version": None, "herramientas": ["Bash", "Edit", "Read"], "ganchos": 0,
                "contexto": None if juego == "Read" else 10_000 if juego is None else 5_000 + 1_000 * len([n for n in juego.split(",") if n])}

    r = mochila.pesar_herramientas(abrir, "/vacia", hilos=2)
    assert r["pesos"] == {"Bash": 1_000, "Edit": 1_000, "Read": None}
    assert "sin medida" in mochila.pintar_herramientas(r)


def _lista_ts(fuente: str, nombre: str) -> list[str]:
    literal = re.search(nombre + r" = \[([^\]]*)\]", fuente)
    assert literal, f"falta {nombre} en claude-cli.ts"
    return re.findall(r"'([^']*)'", literal.group(1))


def test_la_mochila_justa_es_la_misma_que_abre_la_app():
    fuente = (RAIZ / "app" / "src" / "main" / "motores" / "claude-cli.ts").read_text(encoding="utf-8")
    assert _lista_ts(fuente, "FUERA_DE_LA_TAREA") == mochila.FUERA_DE_LA_TAREA
    assert "MOCHILA_JUSTA = ['--strict-mcp-config', '--disable-slash-commands', '--disallowedTools', FUERA_DE_LA_TAREA.join(',')]" in fuente
    assert mochila.JUSTA == ["--strict-mcp-config", "--disable-slash-commands", "--disallowedTools", ",".join(mochila.FUERA_DE_LA_TAREA)]
    assert _lista_ts(fuente, "SIN_HERRAMIENTAS") == mochila.SIN_HERRAMIENTAS
    assert mochila.JUSTA_DE_ANTES[:3] == mochila.JUSTA[:3] and mochila.JUSTA_DE_ANTES[3] == "Agent,Workflow"
    # y la medida abre Claude Code con las mismas órdenes que el Taller
    base = re.search(r"ARGS_CLAUDE_CLI = \[([^\]]*)\]", (RAIZ / "app" / "src" / "main" / "motores" / "acp-motores.ts").read_text(encoding="utf-8"))
    assert re.findall(r"'([^']*)'", base.group(1)) == mochila.ARGS_DE_ESME[:6]
    assert "'--permission-prompt-tool', 'stdio'" in fuente and mochila.ARGS_DE_ESME[6:] == ["--permission-mode", "default", "--permission-prompt-tool", "stdio"]


def test_abre_el_binario_y_solo_mira_cifras_nombres_y_tamanos(tmp_path):
    import sys
    if sys.platform == "win32":
        return      # el binario de mentira es un guion con `#!`
    falso = tmp_path / "claude"
    falso.write_text('''#!/usr/bin/env python3
import json, sys
args = sys.argv[1:]
sys.stdin.readline()
print("aviso que no es json")
print(json.dumps({"type": "system", "subtype": "hook_response", "hook_event": "SessionStart", "stdout": "x" * 400, "stderr": "ruido"}))
print(json.dumps({"type": "system", "subtype": "hook_response", "hook_event": "Stop", "stdout": "y" * 50}))
print(json.dumps({"type": "system", "subtype": "init", "claude_code_version": "9.9.9", "tools": ["Bash", "mcp__a__b"], "visto": args}))
print(json.dumps({"type": "result", "usage": {"input_tokens": 2, "cache_creation_input_tokens": 100, "cache_read_input_tokens": 898, "output_tokens": 1}}))
print(json.dumps({"type": "system", "subtype": "hook_response", "hook_event": "SessionStart", "stdout": "tarde"}), flush=True)
''', encoding="utf-8")
    falso.chmod(0o755)
    v = mochila.abrir_claude(str(falso))(["--tools", "Bash"], str(tmp_path))
    assert v == {"version": "9.9.9", "herramientas": ["Bash", "mcp__a__b"], "ganchos": 400, "contexto": 1_000}
    assert json.loads(mochila.lanzar_claude(str(falso))([], str(tmp_path)))["usage"]["output_tokens"] == 1
