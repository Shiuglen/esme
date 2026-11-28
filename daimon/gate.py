"""Puerta MCP: Claude Code (y cualquier agente) pide contexto vivo a la mente en vez de leer ficheros .md."""
from __future__ import annotations

import hashlib
import json
import re
import threading
from datetime import datetime, timezone

from mcp.server.mcpserver import Context

from .cerrojo import CerrojoOcupado, cerrojo_mente
from .compacto import MAX_CHARS_COMPACTO, componer_compacto
from .hechos import TIPOS_HECHO, de_tarea, resuelve_ambito
from .home import Home
from .immune import TRUST, clean
from .tiempo import dia_corto
from .ingest import Event

KINDS = {"note", "doc", "user_msg", "ai_msg"}
# El presupuesto por defecto sale de la configuración de la mente (0 = sin límite).


def recall_tool(home: Home, query: str, budget: int | None = None, motor: str | None = None,
                compact: bool = False, max_chars: int = MAX_CHARS_COMPACTO,
                proyecto: str | None = None) -> str:
    """Contexto vivo para la consulta.

    `budget` son tokens de contexto. 0 (o menos) = el presupuesto de la mente (configurable en
    config.json; si ahí también es 0, es sin límite). Con `compact=True`, limita estrictamente a
    `max_chars` (~1.500 fichas por defecto) y prioriza hechos, decisiones y episodios con procedencia."""
    if compact:
        res = componer_compacto(home, query, max_chars=max_chars, budget=budget or 0,
                                carpeta=proyecto, motor=motor)
        return res["texto"] or "Sin recuerdos relevantes."
    if budget is None or budget <= 0:
        budget = int(home.config.get("presupuesto", 4000))
    text, _, ids = home.thalamus.compose(query, budget, motor=motor)
    return f"{text}\n\n[recuerdos: {', '.join(ids)}]" if text else "Sin recuerdos relevantes."


def remember_tool(home: Home, text: str, kind: str = "note", source: str = "mcp") -> str:
    return remember_event(home, text, kind, source)[0]


def remember_event(home: Home, text: str, kind: str = "note", source: str = "mcp",
                   trust: float | None = None) -> tuple[str, bool]:
    """Guarda un recuerdo: (su id, si es nuevo). Un id que empieza por «rechazado:» es el motivo de no guardarlo.

    «Nuevo» es falso si ya estaba (con otras mayúsculas o espacios) o si lo olvidaste: así quien lo pidió sabe si
    olvidarlo después borraría algo que ya era tuyo («Aprendí: …» con Deshacer, V1.md paso 5)."""
    r = recuerda(home, text, kind, source, trust)
    return r["id"], r["nuevo"]


def recuerda(home: Home, text: str, kind: str = "note", source: str = "mcp", trust: float | None = None,
             tema: str | None = None, carpeta: str | None = None, mirar_disco: bool = True,
             vence: str | None = None) -> dict:
    """Guarda un recuerdo y, si es algo que se da por cierto, lo apunta como hecho: `{id, nuevo, hecho?}`.

    Es un hecho si trae `tema` (su casilla: «gestor de paquetes») o si su tipo lo dice (hecho, preferencia,
    decisión, regla, aprendido). `carpeta` es donde vale: sin ella, vale sobre ti. `hecho` cuenta qué pasó
    (nuevo, confirmado, sustituye a otro —con el texto de antes—, o por aclarar): ver `daimon/hechos.py`.

    También es un hecho lo que se dice con fecha («tengo examen mañana», «hasta el viernes no se despliega») o
    con `vence` (hasta cuándo vale): así caduca solo. Una fecha suelta («la demo es el 20») no basta para un
    apunte, porque podría ser algo que se repite."""
    cleaned = clean(text)
    if cleaned is None:
        return {"id": "rechazado: contenido excluido por el sistema inmune", "nuevo": False}
    if not cleaned.strip():
        return {"id": "rechazado: texto vacío", "nuevo": False}
    # Id por contenido normalizado: la misma frase con otros espacios o mayúsculas ya no crea un
    # recuerdo nuevo (antes sí, y la memoria se llenaba de gemelos).
    eid = hashlib.sha1(" ".join(cleaned.lower().split()).encode()).hexdigest()[:16]
    # El tipo ya no se fuerza a los cuatro conocidos: si el agente dice "decision" o "preferencia",
    # se guarda con ese tipo y no se pierde información.
    tipo = (kind or "note").strip().lower() or "note"
    confianza = TRUST["user"] if trust is None else trust
    ev = Event(eid, cleaned, source, tipo, datetime.now(timezone.utc).isoformat(), confianza)
    out: dict = {"id": eid, "nuevo": home.add([ev]) > 0}
    tema = clean(tema) if tema else None              # la casilla también pasa por el sistema inmune
    vence = vence.strip() if isinstance(vence, str) and vence.strip() else None
    con_fecha = vence is not None or bool((v := home.hechos.vence_de(cleaned)) and v.firme)
    if (tema and tema.strip()) or tipo in TIPOS_HECHO or con_fecha:
        ambito = resuelve_ambito(carpeta) if mirar_disco else carpeta
        hecho = home.hechos.apunta(eid, tema=tema, ambito=ambito, fuente=source, confianza=confianza, vence=vence)
        if hecho["estado"] != "olvidado":
            out["hecho"] = hecho
    return out


def _en_palabras(r: dict) -> str:
    """Lo que se le devuelve a la IA que guardó: el id y, si movió un hecho, qué pasó."""
    h = r.get("hecho")
    if not h:
        return r["id"]
    if h["estado"] == "sustituye":
        antes = h["antes"] if isinstance(h["antes"], str) else "; ".join(h["antes"])
        return f"{r['id']} · sustituye lo que valía antes («{antes[:160]}»), que queda en la historia"
    if h["estado"] == "por-aclarar":
        que = f" («{h['choca_texto'][:160]}»)" if h.get("choca_texto") else ""
        if h.get("choca_tema") and h.get("tema") and h["choca_tema"] != h["tema"]:
            # quien escribe aún está aquí: si era la misma casilla con otro nombre, lo arregla sin gastar otra llamada
            return (f"{r['id']} · guardado, pero casi repite algo que ya vale en el tema «{h['choca_tema']}»{que}. "
                    f"Si es eso mismo y ha cambiado, vuelve a guardarlo con tema «{h['choca_tema']}»; si es otra cosa, déjalo así")
        return f"{r['id']} · guardado, pero choca con algo que ya se daba por cierto{que}: queda por aclarar con la persona"
    hasta = f" · vale hasta el {dia_corto(h['vence'])}" if h.get("vence") else ""
    if h["estado"] == "confirmado":
        return f"{r['id']} · ya se sabía: confirmado{hasta}"
    return r["id"] + hasta


def feedback_tool(home: Home, ids: list[str], useful: bool, query: str,
                  motor: str | None = None) -> str:
    if not home.thalamus.feedback(ids, 1.0 if useful else 0.0, query, motor=motor):
        return "sin efecto: esa consulta no se compuso con recall en esta sesión"
    home.save_thalamus()
    return "ok"


# Las IAs que se reconocen por su nombre de cliente (User-Agent o el `initialize` de MCP).
IAS_CONOCIDAS = ("claude", "opencode", "codex", "gemini", "qwen", "cline", "cursor", "zed", "goose", "kilo")


def who_from_headers(headers) -> str:
    """Nombre corto del cliente MCP (claude, opencode, codex, gemini…) a partir de su User-Agent."""
    ua = ({str(k).lower(): v for k, v in dict(headers or {}).items()}.get("user-agent") or "").lower()
    for name in IAS_CONOCIDAS:
        if name in ua:
            return name
    return "agente"


def _etiqueta(nombre: str) -> str:
    """Un nombre de cliente como etiqueta limpia: minúsculas, sin rutas ni espacios, hasta 40 letras."""
    return re.sub(r"[^a-z0-9._-]+", "-", nombre.lower())[:40].strip("-._")


def fuente_mcp(ctx) -> str:
    """Quién escribe por MCP, para la procedencia de lo que guarda (V1: «el 100 % de los recuerdos dice de dónde viene
    y quién lo escribió»). Antes todo era «mcp»: una IA, sin saber cuál.

    - Un motor del Taller llega con su tarea y su IA en las cabeceras (`X-Esme-Tarea`, `X-Esme-Motor`): lo que guarde
      es de esa tarea, como su «Aprendí: …» (`taller:<tarea>:<ia>`).
    - Una IA que conectaste a tu mente desde Esme se presenta (`X-Esme-Cliente`, lo escribe `compartir.ts`): `mcp:claude-code`.
    - Si no, la IA por su User-Agent (HTTP) o por el nombre que dio al conectarse (stdio): `mcp:claude`.
    - Si no se sabe, «mcp», como antes.

    Es una etiqueta de procedencia, no una identidad: quien llama la puede poner, así que nunca sube la confianza (lo que
    escribe por aquí entra siempre con la de una IA)."""
    try:
        cab = {str(k).lower(): str(v) for k, v in dict(ctx.headers or {}).items()}
    except (AttributeError, LookupError, TypeError, ValueError):   # sin petición (ValueError en mcp) o sin cabeceras (stdio)
        cab = {}
    fuente = f"taller:{cab.get('x-esme-tarea', '').strip()}:{cab.get('x-esme-motor', '').strip().lower()}"
    if de_tarea(fuente) != (None, None):
        return fuente
    cliente = _etiqueta(cab.get("x-esme-cliente", ""))
    if cliente:
        return f"mcp:{cliente}"
    who = who_from_headers(cab)
    if who != "agente":
        return f"mcp:{who}"
    try:
        info = ctx.session.client_params.client_info
        nombre = _etiqueta(str(getattr(info, "name", "") or ""))
    except (AttributeError, LookupError, ValueError):
        nombre = ""
    if not nombre or nombre in {"mcp", "client", "mcp-client", "python", "node", "agente"}:
        return "mcp"
    return f"mcp:{next((ia for ia in IAS_CONOCIDAS if ia in nombre), nombre)}"


def build_server(home: Home, lock: threading.Lock | None = None, on_event=None,
                 compact: bool = True, max_chars: int = MAX_CHARS_COMPACTO):
    from mcp.server.mcpserver import MCPServer   # mcp 2.x (antes FastMCP)

    lock = lock or threading.Lock()   # las herramientas corren en hilos: una a la vez sobre la misma mente
    default_compact = bool(compact)
    default_max_chars = max(256, int(max_chars or MAX_CHARS_COMPACTO))
    # Las «instructions» del servidor son la vía barata para que la memoria se use sola: los
    # clientes MCP las enseñan al modelo al inicializar, así que el protocolo llega sin proxy,
    # sin claves y sin reescribir el prompt de quien llama.
    from .baselines import _corta
    from .sesion import PROTOCOLO, pack_de_arranque

    mcp = MCPServer("daimon", instructions=PROTOCOLO)

    @mcp.tool()
    def sesion(tarea: str, ctx: Context, motor: str | None = None, tarea_id: str | None = None,
               proyecto: str | None = None, compact: bool | None = None,
               max_chars: int | None = None) -> str:
        """Abre la sesión de trabajo: el rumbo de esta mente y el contexto de lo que vas a hacer.

        Llámala UNA vez al empezar, con una frase que diga qué vas a hacer. Te devuelve:
        para qué trabaja esta mente, lo que ya se sabe de tu tarea (con los ids, para poder dar
        `feedback` después), **quién más está trabajando en el Taller ahora mismo** y el protocolo
        de la memoria.

        Es la forma de tener la memoria puesta **sin proxy**: no se secuestra el tráfico del LLM,
        solo se pide una vez.

        «tarea_id» es el identificador de tu tarea en el Taller (si lo sabes): así no te listan a ti.
        «proyecto» es la carpeta en la que trabajas: con ella llega también lo que vale hoy en ese proyecto.
        """
        usar_compacto = default_compact if compact is None else bool(compact)
        tope_chars = max(256, int(max_chars)) if (max_chars is not None and max_chars > 0) else default_max_chars
        budget_sesion = (tope_chars // 4) if usar_compacto else 0
        with lock:
            pack = pack_de_arranque(home, tarea, budget=budget_sesion, motor=motor, yo=tarea_id, proyecto=proyecto)
        if usar_compacto and len(pack) > tope_chars:
            pack = _corta(pack, tope_chars - 1)[:tope_chars]
        if on_event:
            try:
                who = who_from_headers(ctx.headers)
            except Exception:
                who = "agente"
            on_event({"type": "sesion", "who": who, "tarea": tarea[:200]})
        return pack

    @mcp.tool()
    def recall(query: str, ctx: Context, budget: int = 0, motor: str | None = None,
               compact: bool | None = None, max_chars: int | None = None,
               proyecto: str | None = None) -> str:
        """Devuelve el contexto más útil de la memoria de Daimon para esta consulta (con ids citados).

        Manda «motor» (el nombre de la IA que vas a usar) y la mente te dará el contexto como lo
        quiere ese motor: cada IA aprende su propia forma.

        Por defecto usa modo compacto quirúrgico (<= 6.000 caracteres ~ 1.500 fichas), priorizando
        hechos vigentes, decisiones del usuario y episodios de tareas con procedencia clara."""
        usar_compacto = default_compact if compact is None else bool(compact)
        tope_chars = max(256, int(max_chars)) if (max_chars is not None and max_chars > 0) else default_max_chars
        with lock:
            if usar_compacto:
                res = componer_compacto(home, query, max_chars=tope_chars, budget=budget,
                                        carpeta=proyecto, motor=motor)
                text, used, ids = res["texto"], res["tokens"], res["ids"]
                salida = text if text else "Sin recuerdos relevantes."
            else:
                presupuesto = budget if budget > 0 else int(home.config.get("presupuesto", 4000))
                _, text, used, ids = home.hechos.contexto(query, presupuesto, proyecto, motor, con_nucleo=False)
                salida = f"{text}\n\n[recuerdos: {', '.join(ids)}]" if text else "Sin recuerdos relevantes."
        if on_event:
            try:
                who = who_from_headers(ctx.headers)
            except Exception:
                who = "agente"
            on_event({"type": "recall", "who": who, "query": query, "ids": ids, "tokens": used,
                      "abstained": not ids, "motor": motor})
        return salida

    @mcp.tool()
    def remember(text: str, ctx: Context, kind: str = "note", tema: str = "", proyecto: str = "", vence: str = "") -> str:
        """Guarda un hecho, decisión o preferencia en la memoria de Daimon. Devuelve su id.

        «tema» es su casilla en 2 a 4 palabras («gestor de paquetes», «rama principal»): si lo que guardas
        cambia algo que ya se sabía, usa el mismo tema y la mente deja lo de antes en la historia en vez de
        tener las dos cosas a la vez. «proyecto» es la carpeta en la que trabajas, si solo vale ahí.
        «vence» es hasta cuándo vale, si deja de valer en una fecha (AAAA-MM-DD). Si lo dices en la frase
        («mañana», «hasta el viernes», «durante dos semanas») no hace falta: la mente lo calcula sola."""
        with lock:
            try:
                with cerrojo_mente(home.path, espera=2.0):
                    # Lo escribe una IA: entra con la confianza de una IA. Así no tumba lo que dijo la persona. Y dice cuál.
                    return _en_palabras(recuerda(home, text, kind, fuente_mcp(ctx), TRUST["ai"], tema=tema or None,
                                                 carpeta=proyecto or None, vence=vence or None))
            except CerrojoOcupado as e:
                return f"rechazado: cerrojo ocupado ({e})"

    @mcp.tool()
    def feedback(ids: list[str], useful: bool, query: str, motor: str | None = None) -> str:
        """Indica si los recuerdos devueltos por recall sirvieron, para que Daimon aprenda qué contexto funciona."""
        with lock:
            try:
                with cerrojo_mente(home.path, espera=2.0):
                    return feedback_tool(home, ids, useful, query, motor=motor)
            except CerrojoOcupado as e:
                return f"error: cerrojo ocupado ({e})"

    # ── El navegador: la web de verdad, del lado de la app ──────────────────────────────────
    # La app es quien tiene el Chromium (el navegador de Esme). La mente le habla por una puerta
    # diminuta en 127.0.0.1 con token, así que estas herramientas funcionan para cualquier agente
    # que hable con Daimon: los del Taller, el de la conversación y los de fuera de la máquina.
    from .navegador import ClienteNavegador, en_palabras

    @mcp.tool()
    def navegar(url: str) -> str:
        """Abre una página en el navegador de Esme y devuelve lo que hay: el texto, los botones, los
        campos y las acciones posibles. Úsala cuando la página necesita JavaScript, o cuando tengas
        que rellenar un formulario o pulsar algo. Sólo direcciones http o https."""
        return en_palabras(ClienteNavegador().abrir(url))

    @mcp.tool()
    def clic_en_la_pagina(objetivo: str) -> str:
        """Pulsa un botón o enlace de la página que tienes abierta en el navegador de Esme (por su texto)."""
        return en_palabras(ClienteNavegador().clic(objetivo))

    @mcp.tool()
    def escribir_en_la_pagina(objetivo: str, valor: str) -> str:
        """Rellena un campo de la página abierta en el navegador de Esme (por su nombre o su marcador)."""
        return en_palabras(ClienteNavegador().escribir(objetivo, valor))

    @mcp.tool()
    def bajar_la_mira(direccion: str = "abajo") -> str:
        """Baja (o sube) la mirada en la página abierta en el navegador de Esme, casi una pantalla
        entera. Úsala cuando el mapa de la página no muestra el botón o el campo que buscas: hay
        más página debajo. Devuelve el texto nuevo y sus números."""
        return en_palabras(ClienteNavegador().bajar(direccion != "arriba"))

    @mcp.tool()
    def volver_en_la_historia() -> str:
        """Vuelve a la página anterior en el navegador de Esme (la historia del navegador) y
        devuelve lo que hay agora: el texto nuevo y su mapa con números."""
        return en_palabras(ClienteNavegador().volver())

    # ── El espejo: entender un programa y que la mente lo sepa ─────────────────────────────────
    # REA (ingeniería inversa, MIT) mira un programa y devuelve lo que vio con su evidencia.
    # Aquí ese conocimiento entra en la memoria: el programa deja de ser una caja negra para
    # cualquier agente que hable con Daimon, y el análisis se repite solo cuando el programa cambia.
    # Regla de la casa: sólo lo propio, lo del usuario con permiso o el forense del equipo.
    from . import rea as rea_mod

    @mcp.tool()
    def esme_absorbe_programa(ruta: str, motivo: str = "") -> str:
        """Analiza un programa con REA y deja en la memoria de Daimon lo que vio de él.

        Devuelve los módulos, las funciones, la superficie (canales IPC, ventanas) y, lo más
        importante, **lo que no se pudo ver**. Desde ese momento puedes preguntarle a la mente
        cómo funciona ese programa.

        Sólo sobre software propio, el del usuario con permiso o el forense del equipo: nunca
        para copiar apps de terceros. Escribe el motivo: queda junto al conocimiento."""
        try:
            evidencia = rea_mod.analizar(ruta)
        except rea_mod.ErrorRea as e:
            return f"REA no pudo analizar el programa: {e}"
        with lock:
            try:
                with cerrojo_mente(home.path, espera=2.0):
                    r = rea_mod.ingerir(home, evidencia, ruta, motivo=motivo)
            except CerrojoOcupado as e:
                return json.dumps({"ok": False, "error": f"cerrojo ocupado ({e})"}, ensure_ascii=False)
        return json.dumps(r, ensure_ascii=False)

    @mcp.tool()
    def esme_compara_programas(ruta: str, contra: str = "") -> str:
        """Compara dos versiones de un programa y deja en la memoria lo que cambió entre ellas.

        Sin «contra», compara la versión actual del programa con la anterior que la mente tiene
        guardada (lo que cambia al recompilar). Con «contra», compara dos programas o dos
        compilaciones distintas. Devuelve los canales nuevos, los que se fueron, las funciones que
        aparecieron o desaparecieron y las medidas de cada versión."""
        try:
            # Lo lento (analizar) va fuera del cerrojo; lo rápido (escribir) dentro.
            texto, clave = rea_mod.comparar_versiones(home, ruta, contra=contra or None)
        except rea_mod.ErrorRea as e:
            return f"REA no pudo comparar los programas: {e}"
        with lock:
            try:
                with cerrojo_mente(home.path, espera=2.0):
                    r = rea_mod.ingerir_comparacion(home, texto, clave)
            except CerrojoOcupado as e:
                return json.dumps({"ok": False, "error": f"cerrojo ocupado ({e})"}, ensure_ascii=False)
        return json.dumps(r, ensure_ascii=False)

    return mcp
