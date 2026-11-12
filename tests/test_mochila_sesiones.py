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

    def lanzar(extra, cwd):
        pedidas.append(extra)
        if extra == mochila.JUSTA[:1]:
            return "Claude Code se cerró"
        fichas = {0: (2, 66_050, 11_382), 2: (2, 24_483, 17_022), 4: (2, 0, 17_861)}[len(extra)]
        return json.dumps({"usage": dict(zip(("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"), fichas),
                                         output_tokens=4)})

    filas = mochila.pesar(lanzar, "/vacia")
    assert pedidas == [[], mochila.JUSTA[:1], mochila.JUSTA[:2], mochila.JUSTA]
    assert [f["contexto"] for f in filas] == [77_434, None, 41_507, 17_863]
    texto = mochila.pintar_peso(filas)
    assert "77.434" in texto and "sin medida" in texto
    assert "17.863  −76,9 %" in texto


def test_la_mochila_justa_es_la_misma_que_abre_la_app():
    fuente = (RAIZ / "app" / "src" / "main" / "motores" / "claude-cli.ts").read_text(encoding="utf-8")
    literal = re.search(r"MOCHILA_JUSTA = \[([^\]]*)\]", fuente)
    assert literal, "falta MOCHILA_JUSTA en claude-cli.ts"
    assert re.findall(r"'([^']*)'", literal.group(1)) == mochila.JUSTA
    # y la medida abre Claude Code con las mismas órdenes que el Taller
    base = re.search(r"ARGS_CLAUDE_CLI = \[([^\]]*)\]", (RAIZ / "app" / "src" / "main" / "motores" / "acp-motores.ts").read_text(encoding="utf-8"))
    assert re.findall(r"'([^']*)'", base.group(1)) == mochila.ARGS_DE_ESME[:6]
    assert "'--permission-prompt-tool', 'stdio'" in fuente and mochila.ARGS_DE_ESME[6:] == ["--permission-mode", "default", "--permission-prompt-tool", "stdio"]
