"""CLI de Daimon: ingesta, la puerta MCP, la mente a mano y utilidades del examen."""
from __future__ import annotations

import argparse
import contextlib
import json
import sys
from pathlib import Path

from .modelos import DEFAULT as LENTE_POR_DEFECTO


def ingest_cmd(home_path: Path, sources: list[Path], encoder=None) -> int:
    from .home import Home
    from .ingest import collect
    home = Home(home_path, encoder=encoder)
    return home.ingest(collect([Path(s) for s in sources]))


def recall_cmd(home_path: Path, query: str, budget: int = 0, motor: str | None = None,
               compact: bool = False, max_chars: int = 6000) -> str:
    """Lo que la mente sabe de una consulta, tal cual se lo daría a un agente.

    Es la misma puerta que usan Claude Code y el resto (por MCP), pero sin servidor: para un
    script, un cron, un `git hook` o tu propio terminal.
    """
    from .gate import recall_tool
    from .home import Home
    return recall_tool(Home(home_path), query, budget, motor, compact=compact, max_chars=max_chars)


def rea_cmd(home_path: Path, ruta: str, motivo: str = "", encoder=None) -> dict:
    """El espejo desde la terminal: REA mira un programa y la mente se queda con lo que vio.

    Es lo mismo que hace la herramienta `esme_absorbe_programa`, sin servidor: para un script, un
    cron o tu propio terminal.
    """
    from .home import Home
    from . import rea as rea_mod
    return rea_mod.absorber(Home(home_path, encoder=encoder), ruta, motivo=motivo)


def rea_compara_cmd(home_path: Path, ruta: str, contra: str | None = None, encoder=None) -> dict:
    """Qué cambió entre dos versiones de un programa: el texto y las cuentas."""
    from .home import Home
    from . import rea as rea_mod
    home = Home(home_path, encoder=encoder)
    texto, clave = rea_mod.comparar_versiones(home, ruta, contra=contra)
    r = rea_mod.ingerir_comparacion(home, texto, clave)
    return {**r, "texto": texto}


def remember_cmd(home_path: Path, text: str, kind: str = "note") -> str:
    """Guarda un recuerdo y devuelve su id (lo mismo que hace la herramienta `remember`)."""
    from .gate import remember_tool
    from .home import Home
    return remember_tool(Home(home_path), text, kind)


# Códigos de salida propios de la CLI:
# - SIN_MENTE (2): --home apunta a una carpeta que no existe y no se pasó --crear / --init.
# - MENTE_OCUPADA (3): otro proceso ya mantiene .cerebro.lock sobre esa carpeta.
# - SIN_LENTE (4): la mente necesita una Lente que no está y no se puede bajar (sin red, proxy...).
SIN_MENTE = 2
MENTE_OCUPADA = 3
SIN_LENTE = 4


def exige_home(home_path: Path, crear: bool = False) -> Path:
    """Comprueba que la carpeta de la mente existe antes de abrirla.

    Si `--home` apunta a una carpeta inexistente y no se pidió explícitamente `--crear` / `--init`,
    falla con un mensaje claro y código != 0 en vez de crear una mente vacía en silencio.
    """
    ruta = Path(home_path).expanduser()
    if ruta.exists():
        if not ruta.is_dir():
            print(f"daimon: «{ruta}» no es una carpeta de mente válida", file=sys.stderr)
            raise SystemExit(SIN_MENTE)
        return ruta
    if crear:
        prepara_mente(ruta)
        return ruta
    print(
        f"daimon: no existe la mente en «{ruta}». "
        f"Pasa --crear (o --init) para inicializarla explícitamente, o ejecuta `daimon init --home {ruta}`.",
        file=sys.stderr,
    )
    raise SystemExit(SIN_MENTE)


@contextlib.contextmanager
def _con_cerrojo_cli(ruta: Path):
    """Protege operaciones de escritura CLI con `.cerebro.lock` para no corromper `mem.vectors.npy`."""
    from .cerrojo import CerrojoOcupado, cerrojo_mente
    try:
        with cerrojo_mente(ruta):
            yield
    except CerrojoOcupado:
        print(
            "daimon: ya hay un cerebro usando esta mente; conéctate al servidor compartido o cierra el otro proceso",
            file=sys.stderr,
        )
        raise SystemExit(MENTE_OCUPADA) from None


def salida_que_no_revienta() -> None:
    """Por una tubería, la salida va en UTF-8, como hará Python 3.15 de serie (PEP 686).

    En Windows, Python 3.13 escribe en cp1252 cuando la salida es una tubería (la app, un agente, un script):
    un carácter que no cabe (✔, →, un nombre en chino) tumba el print, y lo que sí cabe («», ó) llega con
    bytes que quien lee en UTF-8 ve rotos. Una consola de verdad no se toca: ahí Python ya escribe Unicode.
    """
    for s in (sys.stdout, sys.stderr):
        if s is None or not hasattr(s, "reconfigure"):
            continue
        try:
            if s.isatty() or (s.encoding or "").lower().replace("-", "").replace("_", "") == "utf8":
                continue
            s.reconfigure(encoding="utf-8", errors="backslashreplace")
        except (OSError, ValueError):
            continue


def estado(texto: str) -> None:
    """Cuenta en qué está el cerebro, por la salida de ERRORES y con la marca `[estado]`.

    La salida estándar no es de las personas: en `serve` es el canal del anuncio {port, token} que lee la
    app, y en `serve-mcp` es el protocolo MCP. Un aviso por ahí rompía los dos (7-nov-2026). La app recoge
    estas líneas para decir qué pasa mientras la mente despierta («Bajando la Lente: 120 MB de unos 316»).
    """
    print(f"[estado] {texto}", file=sys.stderr, flush=True)


def lente_que_necesita(home_path: Path) -> str | None:
    """Qué Lente propia necesita esta mente para arrancar, o None si su codificador no usa ninguna.

    Sigue la misma regla que `home.encoder_from_config`: sin `encoder`, la de por defecto; `onnx:<nombre>`,
    esa; `ollama:embeddinggemma`, la propia (así la mente no depende de Ollama). Un codificador de hash,
    de model2vec u otro modelo servido por Ollama no necesita bajar nada.
    """
    from .home import CONFIG, PROPIOS
    from .modelos import DEFAULT

    cfg_file = Path(home_path) / CONFIG
    try:
        cfg = json.loads(cfg_file.read_text()) if cfg_file.exists() else {}
    except (OSError, ValueError):
        cfg = {}           # la mente lo leerá igual al arrancar y dirá qué le pasa; aquí, la de por defecto
    nombre = str(cfg.get("encoder", f"onnx:{DEFAULT}"))
    if nombre.startswith("onnx:"):
        return nombre.split(":", 1)[1]
    if nombre.startswith("ollama:"):
        return PROPIOS.get(nombre.split(":", 1)[1].split(":")[0])
    return None


def asegura_lente(home_path: Path) -> None:
    """Si la mente necesita una Lente que no está, la baja (316 MB, una vez) antes de arrancar.

    Sin esto, «pip install daimon-esme» y «daimon serve-mcp» se caían: la lente no venía con el
    paquete (su licencia no lo permite) y nadie la bajaba. Solo se baja la que la configuración de
    la mente pide, y todo lo que se cuenta va por la salida de errores (ver `estado`). Si no se
    puede bajar, sale con `SIN_LENTE`: sin su Lente, la mente no puede codificar nada.
    """
    from .modelos import bajar_modelo, esta_instalado

    nombre = lente_que_necesita(home_path)
    if nombre is None or esta_instalado(nombre):
        return
    try:      # el progreso lo contamos nosotros: las barras de huggingface_hub ensucian la salida de errores
        from huggingface_hub.utils import disable_progress_bars
        disable_progress_bars()
    except Exception:
        pass
    estado(f"La Lente «{nombre}» no está todavía en este equipo.")
    try:
        bajar_modelo(nombre, progreso=estado)
    except Exception as e:
        motivo = " ".join(str(e).split())[:240] or type(e).__name__
        estado(f"No pude bajar la Lente «{nombre}»: {motivo}. Sin ella tu mente no puede arrancar; "
               "lo vuelvo a intentar más tarde.")
        raise SystemExit(SIN_LENTE) from None


# La configuración con la que `daimon init` crea una mente nueva (y la que tiene la mente de desarrollo de operador). Una
# mente nueva de la app no pasa por aquí: su cerebro arranca con `serve` y, sin config.json, usa los valores de `Home`
# (sin los prefijos de la lente). El banco de LongMemEval mide las dos (`scripts/banco_longmemeval.py --config`).
CONFIG_INIT = {
    "encoder": f"onnx:{LENTE_POR_DEFECTO}",
    "query_prefix": "task: search result | query: ",
    "doc_prefix": "title: none | text: ",
    "mmr_lambda": 1.0,
    "min_dense": 0.32,
    "max_drop": 2.0,
    # el suelo del corte: aunque un recuerdo gane por goleada, el contexto nunca se queda
    # con un solo trozo. Medido en el banco del espejo: sin suelo, 0,81 de acierto y 363
    # tokens de 1500; con suelo, 1,00 y 1316.
    "min_candidatos": 20,
}


def prepara_mente(home_path: Path) -> bool:
    """Una mente NUEVA arranca con la configuración que se midió (`CONFIG_INIT`), la abra quien la abra.

    Antes solo la escribía `daimon init`: la app arranca su mente con `serve`, y una mente nueva de la app se quedaba
    sin los prefijos que EmbeddingGemma pide para buscar y con otros ajustes del bloque que los medidos. Una mente que
    ya tiene recuerdos (`mem.db`) no se toca aunque no tenga configuración: cambiarle los prefijos con los vectores ya
    hechos los descuadraría. Una configuración que ya existe, tampoco. Devuelve si la ha escrito."""
    home_path = Path(home_path).expanduser()
    config = home_path / "config.json"
    if config.exists() or (home_path / "mem.db").exists():
        return False
    home_path.mkdir(parents=True, exist_ok=True)
    config.write_text(json.dumps(CONFIG_INIT, indent=1), encoding="utf-8")
    return True


def init_cmd(home_path: Path, sin_modelo: bool = False) -> None:
    """Prepara una mente nueva: la carpeta, la lente y las primeras palabras.

    Es la primera vez de alguien que no es el creador: tiene que salir bien a la primera y
    decir la verdad (lo que baja, lo que pesa, lo que no hace).
    """
    import json

    from .modelos import DEFAULT, bajar_modelo, esta_instalado, ruta_modelo, tamano_instalado

    home_path = Path(home_path).expanduser()
    # La Lente buena es la ONNX local: no depende de Ollama (que en algunos equipos está
    # roto) y es la que mide mejor (la del banco de la memoria: 0,929 de acierto).
    if prepara_mente(home_path):
        print(f"Mente creada en {home_path}")
    else:
        print(f"Ya hay una mente en {home_path} (no se toca nada).")

    if not sin_modelo and not esta_instalado(DEFAULT):
        try:
            bajar_modelo(DEFAULT, progreso=lambda m: print("·", m))
        except Exception as e:      # sin red o sin permiso: se dice, no se muere
            print(f"No pude bajar la lente: {e}")
            print(f"Puedes copiarla a mano a {ruta_modelo(DEFAULT)} y volver a intentarlo.")
    elif esta_instalado(DEFAULT):
        print(f"· Lente lista ({tamano_instalado(DEFAULT) / (1024 * 1024):.0f} MB)")

    print("""
Tu mente está lista. Esto es lo que puedes hacer ahora:

  daimon remember "lo que quieres que recuerde"      # guarda un recuerdo
  daimon recall "¿qué sabes de esto?"                  # te pregunta lo que sabe
  daimon serve-mcp --home %s                # la puerta para tus IAs

Para conectarla a Claude Code, Codex, OpenCode, Cline o cualquier cliente MCP, la entrada es:

  {"mcpServers": {"esme": {"command": "daimon", "args": ["serve-mcp", "--home", "%s"]}}}

La memoria es tuya y se queda en tu equipo: nadie más la ve.
""" % (home_path, home_path))


def _nuevo_token(nbytes: int = 24) -> str:
    """Token aleatorio criptográfico sin guiones (evita colisión 1/64 con argparse en `--token <tok>`)."""
    import secrets
    return secrets.token_hex(nbytes)


def token_de_dueno(home_path: Path) -> str:
    """El token del dueño de una mente de equipo: fijo entre arranques (el dueño lo guarda en su app),
    en un fichero sólo legible por él. Se crea la primera vez."""
    import os
    f = Path(home_path) / "dueno.token"
    if not f.exists():
        f.write_text(_nuevo_token(32), encoding="utf-8")
        os.chmod(f, 0o600)
    return f.read_text(encoding="utf-8").strip()


def serve(home_path: Path, port: int = 0, token: str | None = None, equipo: bool = False,
          hosts: list[str] | None = None) -> None:
    """Arranca el cerebro y anuncia por stdout una línea JSON {port, token} para quien lo lanzó (la app).

    Con `equipo`, es una mente compartida: entran también los miembros (daimon/miembros.py). Sigue
    escuchando sólo en 127.0.0.1: lo que la publica (con HTTPS) es el proxy de delante, y `hosts`
    son los nombres por los que se la llama."""
    import os
    import secrets
    import signal
    import socket
    import sys
    import threading
    import time

    import uvicorn

    from .cerrojo import CerrojoOcupado, cerrojo_mente, vive
    from .home import Home
    from .proxy_mcp import borrar_servidor_json, escribir_servidor_json
    from .server import create_app
    home_path = Path(home_path)
    home_path.mkdir(parents=True, exist_ok=True)
    try:
        cm = cerrojo_mente(home_path)
        cm.__enter__()
    except CerrojoOcupado:
        print("daimon: ya hay un cerebro usando esta mente", file=sys.stderr)
        raise SystemExit(MENTE_OCUPADA) from None
    servidor_escrito = False
    try:
        # Antes de que uvicorn instale su manejador de SIGTERM, convertimos SIGTERM en SystemExit
        # para que `finally:` siempre limpie `.servidor.json` incluso ante un cierre inmediato.
        try:
            signal.signal(signal.SIGTERM, lambda _s, _f: (_ for _ in ()).throw(SystemExit(0)))
        except (AttributeError, ValueError):
            pass
        token = token or (token_de_dueno(home_path) if equipo else _nuevo_token(24))
        app, _ = create_app(Home(home_path), token, allowed_hosts=hosts, equipo=equipo)
        sock = socket.socket()
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        sock.listen(128)                      # ya escucha: las conexiones esperan en cola, no hay carrera
        puerto_real = sock.getsockname()[1]
        escribir_servidor_json(home_path, puerto_real, token)
        servidor_escrito = True
        print(json.dumps({"port": puerto_real, "token": token}), flush=True)
        sys.stdout.flush()
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", timeout_graceful_shutdown=2))
        parent = os.environ.get("DAIMON_PARENT_PID")
        if parent:
            ppid = int(parent)

            def vigila() -> None:                 # si muere quien nos lanzó, apagado ordenado
                while not server.should_exit:
                    time.sleep(1)
                    if not vive(ppid):
                        server.should_exit = True
            threading.Thread(target=vigila, daemon=True).start()
        server.run(sockets=[sock])
    finally:
        if servidor_escrito:
            borrar_servidor_json(home_path)
        cm.__exit__(None, None, None)


def rea_shell_cmd(resto: list[str]) -> int:
    """`daimon rea-shell <lo que sea>`: el presupuesto de la casa para cualquier comando de REA.

    Se resuelve a mano, y no con argparse, porque lo que sigue son las opciones **de REA**
    (`--format json`, `--allowed-origins ...`): argparse no debe confundirlas con las nuestras.
    """
    import sys as _sys
    from . import rea as rea_mod
    timeout = 900
    while resto and resto[0].startswith("--timeout"):
        opcion = resto.pop(0)
        if "=" in opcion:
            timeout = int(opcion.split("=", 1)[1])
        elif resto:
            timeout = int(resto.pop(0))
        else:
            break
    if resto and resto[0] == "--":
        resto.pop(0)
    rc, salida, err = rea_mod.correr(rea_mod.comando_rea() + resto, timeout=timeout)
    if salida:
        print(salida, end="" if salida.endswith("\n") else "\n")
    if err.strip():
        print(err, file=_sys.stderr, end="" if err.endswith("\n") else "\n")
    return rc


def equipo_cmd(a) -> int:
    """Invitar, ver y revocar sin servidor: escribe el mismo fichero que lee el servidor en marcha."""
    from . import miembros as mb
    home = Path(a.home)
    home.mkdir(parents=True, exist_ok=True)
    try:
        if a.accion == "invitar":
            cfg = home / "config.json"
            url = a.url or (json.loads(cfg.read_text()).get("equipo_url") if cfg.exists() else None)
            x = mb.invitar(home, a.para, url or "", a.papel, a.horas)
            print(f"Invitación para {a.para} ({a.papel}), válida {a.horas:g} h y de un solo uso:\n\n{x['codigo']}\n")
            print("Pásasela por un canal privado: quien la tenga entra en el equipo.")
        elif a.accion == "lista":
            print(json.dumps(mb.lista(home), ensure_ascii=False, indent=1))
        elif a.accion == "revocar":
            m = mb.revocar(home, a.id)
            print(f"{m['nombre']} ya no puede entrar.")
    except mb.ErrEquipo as e:
        print(f"daimon: {e}", file=sys.stderr)
        return 2
    return 0


def main(argv: list[str] | None = None) -> None:
    salida_que_no_revienta()
    args = list(sys.argv[1:] if argv is None else argv)
    if args and args[0] == "rea-shell":
        raise SystemExit(rea_shell_cmd(args[1:]))
    def _agrega_crear(parser: argparse.ArgumentParser) -> None:
        parser.add_argument(
            "--crear", "--init", dest="crear", action="store_true",
            help="crea la mente si la carpeta --home no existe (por defecto falla para evitar mentes vacías)",
        )

    ap = argparse.ArgumentParser(prog="daimon", description="Sistema cognitivo Daimon")
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("ingest", help="absorbe fuentes (.md, sesiones .jsonl) en la memoria")
    p.add_argument("--home", default="data/mente")
    _agrega_crear(p)
    p.add_argument("sources", nargs="+")
    p = sub.add_parser("serve-mcp", help="servidor MCP (stdio) para Claude Code y otros agentes")
    p.add_argument("--home", default="data/mente")
    _agrega_crear(p)
    p.add_argument("--url", default=None,
                   help="URL de `daimon serve` compartido (http://127.0.0.1:PORT); activa proxy ligero <30 MB RSS")
    p.add_argument("--token", default=None,
                   help="token Bearer del servidor compartido (si no se indica, se lee de $DAIMON_TOKEN o .servidor.json)")
    p.add_argument("--sin-proxy", action="store_true",
                   help="desactiva la autodetección de .servidor.json / $DAIMON_URL y abre la mente local con cerrojo")
    p.add_argument("--compacto", action=argparse.BooleanOptionalAction, default=True,
                   help="modo compacto quirúrgico por defecto (~1.500 fichas / 6.000 caracteres)")
    p.add_argument("--max-chars", type=int, default=6000,
                   help="tope máximo de caracteres en modo compacto (por defecto 6000)")
    p = sub.add_parser("serve", help="cerebro local: API para la app + MCP HTTP para agentes (solo 127.0.0.1)")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--port", type=int, default=0)
    p.add_argument("--token", default=None)
    p.add_argument("--equipo", action="store_true", help="mente de equipo: entran también los miembros invitados")
    p.add_argument("--host-permitido", action="append", default=[], help="nombre por el que se llama (repetible)")
    p = sub.add_parser("equipo", help="el equipo de una mente compartida: invitar, ver y revocar")
    p.add_argument("--home", default="data/mente_equipo")
    _agrega_crear(p)
    eq = p.add_subparsers(dest="accion", required=True)
    q = eq.add_parser("invitar", help="crea un código de invitación de un solo uso")
    q.add_argument("--para", required=True)
    q.add_argument("--url", default=None, help="la dirección del equipo (https://…); por defecto, la de la config")
    q.add_argument("--papel", default="colaborador", choices=["colaborador", "lector"])
    q.add_argument("--horas", type=float, default=72)
    eq.add_parser("lista", help="quién está y qué invitaciones quedan")
    q = eq.add_parser("revocar", help="quita la llave a una persona")
    q.add_argument("id")
    p = sub.add_parser("bench-mine", help="mina preguntas reales de las sesiones")
    p.add_argument("--out", default="data/bench/minadas.jsonl")
    p.add_argument("sessions", nargs="+")
    p = sub.add_parser("sueño", help="consolida la mente: destila personas y escenas de lo que ya víviste")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p = sub.add_parser("recall", help="pregunta a la mente qué sabe de una consulta (el mismo contexto que recibe un agente)")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--budget", type=int, default=0, help="tokens de contexto (0 = el presupuesto de la mente)")
    p.add_argument("--motor", default=None, help="el nombre de la IA: cada IA recibe el contexto a su manera")
    p.add_argument("--compacto", action="store_true", help="modo compacto quirúrgico (<= max-chars, con procedencia)")
    p.add_argument("--max-chars", type=int, default=6000, help="tope máximo de caracteres en modo compacto")
    p.add_argument("consulta")
    p = sub.add_parser("remember", help="guarda un recuerdo en la mente y devuelve su id")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--kind", default="note", help="el tipo: note, doc, user_msg, ai_msg…")
    p.add_argument("texto")
    p = sub.add_parser("ingest-x", help="absorbe tu X: una cosecha json de FYP, bookmarks o búsquedas")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("cosecha")
    p = sub.add_parser("historial", help="trae lo que ya saben de ti: el .zip de la exportación de ChatGPT o de Claude.ai")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--sin-respuestas", action="store_true", help="solo lo que escribiste tú (sin el principio de cada respuesta)")
    p.add_argument("ruta")
    p = sub.add_parser("init", help="prepara una mente nueva: la crea, baja la lente y te dice cómo usarla")
    p.add_argument("--home", default=str(Path.home() / ".esme" / "mente"))
    p.add_argument("--sin-modelo", action="store_true", help="no baja la lente (si ya la tienes en otro sitio)")
    p = sub.add_parser("modelos", help="baja o comprueba la lente (el modelo que codifica el texto)")
    p.add_argument("--nombre", default="embeddinggemma-300m")
    p = sub.add_parser("rea-compara", help="qué cambió entre dos versiones de un programa")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--contra", default=None, help="el otro programa o build (por defecto: la versión anterior)")
    p.add_argument("ruta", help="la carpeta o el .asar del programa")
    p = sub.add_parser("rea", help="el espejo: REA mira un programa y la mente se queda con lo que vio")
    p.add_argument("--home", default="data/mente_v2")
    _agrega_crear(p)
    p.add_argument("--motivo", default="", help="por qué se mira: queda junto al conocimiento")
    p.add_argument("ruta", help="la carpeta o el .asar del programa")
    a = ap.parse_args(argv)

    if a.cmd == "init":
        init_cmd(Path(a.home), sin_modelo=a.sin_modelo)
    elif a.cmd == "modelos":
        from .modelos import DEFAULT, bajar_modelo, esta_instalado, tamano_instalado
        if esta_instalado(a.nombre):
            mb = tamano_instalado(a.nombre) / (1024 * 1024)
            print(f"la lente «{a.nombre}» ya está ({mb:.0f} MB)")
        else:
            print(f"bajando la lente «{a.nombre}»…")
            bajar_modelo(a.nombre, progreso=lambda m: print("·", m))
    elif a.cmd == "ingest":
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            print(f"recuerdos nuevos: {ingest_cmd(ruta, a.sources)}")
    elif a.cmd == "serve-mcp":
        ruta_home = Path(a.home).expanduser()
        if not a.sin_proxy:
            from .proxy_mcp import ProxyMcpStdio, comprobar_salud, resolver_destino_http
            try:
                destino = resolver_destino_http(ruta_home, url_cli=a.url, token_cli=a.token)
            except ValueError as e:
                print(f"daimon: {e}", file=sys.stderr)
                raise SystemExit(2) from None
            if destino is not None:
                url_srv, tok_srv, origen = destino
                if comprobar_salud(url_srv, tok_srv):
                    estado(f"proxy MCP ligero activo → {url_srv} ({origen}, sin cargar ONNX)")
                    ProxyMcpStdio(url_srv, tok_srv, compact=a.compacto, max_chars=a.max_chars).run()
                    return
                estado(f"el servidor HTTP {url_srv} ({origen}) no responde; abriendo mente local con cerrojo")
        from .gate import build_server
        from .home import Home
        ruta = exige_home(ruta_home, crear=a.crear)
        asegura_lente(ruta)
        with _con_cerrojo_cli(ruta):
            build_server(Home(ruta), compact=a.compacto, max_chars=a.max_chars).run("stdio")
    elif a.cmd == "serve":
        ruta = exige_home(Path(a.home), crear=a.crear)
        asegura_lente(ruta)
        serve(ruta, a.port, a.token, a.equipo, a.host_permitido)
    elif a.cmd == "equipo":
        exige_home(Path(a.home), crear=a.crear)
        raise SystemExit(equipo_cmd(a))
    elif a.cmd == "sueño":
        from .home import Home
        from .suenio import dormir
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            print(f"sueño: {json.dumps(dormir(Home(ruta)), ensure_ascii=False)}")
    elif a.cmd == "recall":
        ruta = exige_home(Path(a.home), crear=a.crear)
        print(recall_cmd(ruta, a.consulta, a.budget, a.motor, compact=a.compacto, max_chars=a.max_chars))
    elif a.cmd == "remember":
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            print(remember_cmd(ruta, a.texto, a.kind))
    elif a.cmd == "ingest-x":
        from .home import Home
        from .x import eventos_de_x
        ruta = exige_home(Path(a.home), crear=a.crear)
        cosecha = json.loads(Path(a.cosecha).read_text(encoding="utf-8"))
        with _con_cerrojo_cli(ruta):
            n = Home(ruta).ingest(eventos_de_x(cosecha))
        print(f"recuerdos nuevos de X: {n}")
    elif a.cmd == "historial":
        from .historial import absorbe_historial
        from .home import Home
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            r = absorbe_historial(Home(ruta), a.ruta, respuestas=not a.sin_respuestas,
                                  al_avanzar=lambda av: print(f"… {av['conversaciones']} conversaciones, {av['añadidos']} recuerdos nuevos", flush=True))
        print(json.dumps(r, ensure_ascii=False, indent=1))
    elif a.cmd == "rea-compara":
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            r = rea_compara_cmd(ruta, a.ruta, a.contra)
        print(json.dumps(r, ensure_ascii=False, indent=1))
    elif a.cmd == "rea":
        ruta = exige_home(Path(a.home), crear=a.crear)
        with _con_cerrojo_cli(ruta):
            r = rea_cmd(ruta, a.ruta, a.motivo)
        print(json.dumps(r, ensure_ascii=False, indent=1))
    elif a.cmd == "bench-mine":
        from .bench.items import mine_user_questions
        cands = mine_user_questions([Path(s) for s in a.sessions])
        Path(a.out).parent.mkdir(parents=True, exist_ok=True)
        Path(a.out).write_text("".join(json.dumps(c, ensure_ascii=False) + "\n" for c in cands), encoding="utf-8")
        print(f"preguntas minadas: {len(cands)} → {a.out}")


if __name__ == "__main__":
    main()
