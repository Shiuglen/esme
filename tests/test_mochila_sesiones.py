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
    fichas = {(): (2, 66_050, 11_382), tuple(mochila.SIN_CUENTA): (2, 24_483, 17_022), tuple(mochila.JUSTA_DE_ANTES): (2, 0, 17_861),
              tuple(mochila.SIN_LISTA): (2, 0, 15_000), tuple(mochila.JUSTA): (2, 0, 14_000), tuple(mochila.SIN_HERRAMIENTAS): (2, 0, 9_000),
              (*mochila.SIN_CUENTA, "--tools", "Bash,Read"): (2, 0, 11_000)}

    def lanzar(extra, cwd):
        pedidas.append(extra)
        if extra == mochila.SIN_CUENTA[:1]:
            return "Claude Code se cerró"
        return json.dumps({"usage": dict(zip(("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"), fichas[tuple(extra)]),
                                         output_tokens=4)})

    filas = mochila.pesar(lanzar, "/vacia")
    assert pedidas == [[], mochila.SIN_CUENTA[:1], mochila.SIN_CUENTA, mochila.JUSTA_DE_ANTES, mochila.SIN_LISTA, mochila.JUSTA, mochila.SIN_HERRAMIENTAS]
    assert [f["contexto"] for f in filas] == [77_434, None, 41_507, 17_863, 15_002, 14_002, 9_002]
    texto = mochila.pintar_peso(filas)
    assert "77.434" in texto and "sin medida" in texto
    assert "17.863  −76,9 %" in texto and "14.002  −81,9 %" in texto
    # y con una lista a medida, una fila más
    ultima = mochila.pesar(lanzar, "/vacia", "Bash,Read")[-1]
    assert ultima == {"mochila": "a medida: Bash,Read", "contexto": 11_002, "salida": 4}


def test_lo_que_anade_cada_herramienta_es_la_justa_menos_la_justa_sin_ella():
    # sin herramientas la sesión pesa 8.500; el conector de un plugin añade 500, Bash 2.000 y Read 400. WebFetch va
    # aplazada mientras esté el buscador de herramientas: 30 con él, 410 sin él. Por separado no sumarían lo mismo.
    def pesa(juego):
        if not juego:
            return 8_500
        return 9_000 + sum({"Bash": 2_000, "Read": 400, "ToolSearch": 426, "WebFetch": 30 if "ToolSearch" in juego else 410}[n] for n in juego)

    pedidas = []

    def abrir(extra, cwd):
        pedidas.append(extra)
        anunciadas = ["Read", "WebFetch", "Bash", "ToolSearch", "mcp__de_un_plugin__x"]
        juego = [n for n in extra[extra.index("--tools") + 1].split(",") if n in anunciadas]
        return {"version": "2.1.319", "herramientas": anunciadas, "ganchos": 8_000, "contexto": pesa(juego)}

    r = mochila.pesar_herramientas(abrir, "/vacia", hilos=1)
    assert pedidas[0] == mochila.JUSTA                               # qué anuncia sale de la justa, tal como la abre la app
    assert all(p[:3] == [*mochila.SIN_CUENTA, "--tools"] for p in pedidas)
    assert sorted(p[3] for p in pedidas[1:]) == sorted(["Bash,Read,ToolSearch,WebFetch", "Read,ToolSearch,WebFetch", "Bash,ToolSearch,WebFetch",
                                                         "Bash,Read,WebFetch", "Bash,Read,ToolSearch", ""])   # ninguna de conector
    assert r["justa"] == r["todas"] == 11_856 and r["nada"] == 8_500
    assert r["pesos"] == {"Bash": 2_000, "Read": 400, "ToolSearch": 46, "WebFetch": 30}     # sin el buscador, WebFetch se carga entera
    texto = mochila.pintar_herramientas(r)
    assert "anuncia 5 herramientas (4 nativas)" in texto and "11.856 fichas." in texto and "repetida" not in texto
    assert texto.index("  Bash") < texto.index("  Read") < texto.index("  ToolSearch") < texto.index("  WebFetch")   # de la que más añade a la que menos
    assert "8.000 caracteres, unas 2.000 fichas" in texto and "2.476" in texto


def test_una_herramienta_sin_medida_no_tumba_las_demas():
    def abrir(extra, cwd):
        juego = [n for n in extra[extra.index("--tools") + 1].split(",") if n in ("Bash", "Edit", "Read")]
        falla = juego == ["Bash", "Edit"]                                  # la justa sin Read no contesta
        return {"version": None, "herramientas": ["Bash", "Edit", "Read"], "ganchos": 0, "contexto": None if falla else 5_000 + 1_000 * len(juego)}

    r = mochila.pesar_herramientas(abrir, "/vacia", hilos=2)
    assert r["pesos"] == {"Bash": 1_000, "Edit": 1_000, "Read": None}
    assert "sin medida" in mochila.pintar_herramientas(r)


def _lista_ts(fuente: str, nombre: str) -> list[str]:
    literal = re.search(nombre + r"(?: =|:) \[([^\]]*)\]", fuente)
    assert literal, f"falta {nombre}"
    return re.findall(r"'([^']*)'", literal.group(1))


def test_la_mochila_justa_es_la_misma_que_abre_la_app():
    fuente = (RAIZ / "app" / "src" / "main" / "motores" / "claude-cli.ts").read_text(encoding="utf-8")
    # las herramientas de trabajo viven en el genoma (lo que una variante puede mover); claude-cli.ts las toma de ahí
    genoma = (RAIZ / "app" / "src" / "main" / "genoma" / "genoma.ts").read_text(encoding="utf-8")
    assert _lista_ts(genoma, "deTrabajo") == mochila.HERRAMIENTAS_DE_TRABAJO
    assert _lista_ts(genoma, "buscarConNombre") == mochila.BUSCAR_CON_NOMBRE
    assert "HERRAMIENTAS_DE_TRABAJO: string[] = GENOMA_BASE.herramientas.deTrabajo" in fuente
    assert "BUSCAR_CON_NOMBRE: string[] = GENOMA_BASE.herramientas.buscarConNombre" in fuente
    # lo que está al otro lado de la valla no viaja, y lo de buscar no se repite
    assert "const lista = deTrabajo.filter((n) => !FUERA_DE_LA_TAREA.includes(n))" in fuente
    assert "const buscar = plataforma === 'win32' ? BUSCAR_CON_NOMBRE.filter((n) => !lista.includes(n)) : []" in fuente
    assert "return ['--strict-mcp-config', '--disable-slash-commands', '--tools', [...lista, ...buscar].join(',')]" in fuente
    assert _lista_ts(fuente, "FUERA_DE_LA_TAREA") == mochila.FUERA_DE_LA_TAREA
    assert "MOCHILA_SIN_LISTA = ['--strict-mcp-config', '--disable-slash-commands', '--disallowedTools', FUERA_DE_LA_TAREA.join(',')]" in fuente
    import sys
    de_buscar = mochila.BUSCAR_CON_NOMBRE if sys.platform == "win32" else []
    assert mochila.JUSTA == ["--strict-mcp-config", "--disable-slash-commands", "--tools", ",".join(mochila.HERRAMIENTAS_DE_TRABAJO + de_buscar)]
    assert mochila.SIN_LISTA == ["--strict-mcp-config", "--disable-slash-commands", "--disallowedTools", ",".join(mochila.FUERA_DE_LA_TAREA)]
    assert _lista_ts(fuente, "SIN_HERRAMIENTAS") == mochila.SIN_HERRAMIENTAS
    assert mochila.JUSTA_DE_ANTES == [*mochila.SIN_CUENTA, "--disallowedTools", "Agent,Workflow"]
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


def test_la_medida_no_hereda_la_sesion_de_claude_desde_la_que_se_lanza():
    limpio = mochila.entorno_limpio({"PATH": "/usr/bin", "HOME": "/home/yo", "CLAUDECODE": "1", "CLAUDE_CODE_ENTRYPOINT": "x", "CLAUDE_AGENT_SDK_VERSION": "1",
                                     "CLAUDE_DESKTOP_STARTED_PATH": "/", "CLAUDE_EFFORT": "high", "ANTHROPIC_API_KEY": "sk-no", "ANTHROPIC_BASE_URL": "http://x",
                                     "CLAUDE_CONFIG_DIR": "/home/yo/.claude-trabajo", "ANTHROPIC_MODEL": "opus"})
    assert limpio == {"PATH": "/usr/bin", "HOME": "/home/yo", "CLAUDE_CONFIG_DIR": "/home/yo/.claude-trabajo", "ANTHROPIC_MODEL": "opus"}
