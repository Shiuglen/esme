"""Puente MCP stdio -> HTTP ultraligero (< 30 MB RSS) usando exclusivamente la biblioteca estándar.

Cuando ya hay un `daimon serve` vivo sobre la mente (descubierto por `.servidor.json`, `--url` o
`$DAIMON_URL`), `daimon serve-mcp` entra aquí SIN importar `numpy`, `onnxruntime`, `mcp`, `starlette`
ni cargar la Lente de 1,6 GB: reenvía `sesion`, `recall` (forzando modo compacto quirúrgico por
defecto), `remember` y `feedback` al único proceso caliente en loopback.
"""
from __future__ import annotations

import json
import os
import re
import stat
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from .cerrojo import vive

SERVIDOR_ARCHIVO = ".servidor.json"
MAX_BYTES_SERVIDOR_JSON = 16 * 1024
MAX_BYTES_HTTP = 1024 * 1024
MAX_LINEA_STDIN = 8 * 1024 * 1024
MAX_CHARS_COMPACTO = 6000
VERSION_MCP_DEFECTO = "2025-06-18"
HOSTS_LOOPBACK = {"127.0.0.1", "localhost", "::1"}
IAS_CONOCIDAS = ("claude", "opencode", "codex", "gemini", "qwen", "cline", "cursor", "zed", "goose", "kilo")

PROTOCOLO_PROXY = (
    "Memoria viva de Daimon, la mente de quien te invoca. Protocolo: "
    "(1) al empezar una tarea, llama a `sesion` con una frase que diga qué vas a hacer: te devuelve "
    "el rumbo de la mente y el contexto de esa tarea; "
    "(2) antes de investigar o de decidir, `recall` con la pregunta concreta; "
    "(3) `remember` para las decisiones y los hechos que deben sobrevivir a esta conversación, con su "
    "`tema` si cambian algo que ya se sabía; "
    "(4) `feedback` con los ids que te sirvieron, al terminar."
)

HERRAMIENTAS_PROXY = [
    {
        "name": "sesion",
        "description": "Abre la sesión de trabajo: el rumbo de esta mente y el contexto compacto de tu tarea.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "tarea": {"type": "string"},
                "motor": {"type": "string"},
                "tarea_id": {"type": "string"},
                "proyecto": {"type": "string"},
                "compact": {"type": "boolean"},
                "max_chars": {"type": "integer"},
            },
            "required": ["tarea"],
        },
    },
    {
        "name": "recall",
        "description": (
            "Devuelve el contexto más útil de la memoria de Daimon para esta consulta en modo compacto "
            "quirúrgico (<= 6.000 caracteres ~ 1.500 fichas por defecto), priorizando hechos vigentes, "
            "decisiones del usuario y episodios con procedencia clara."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "budget": {"type": "integer", "default": 0},
                "motor": {"type": "string"},
                "compact": {"type": "boolean"},
                "max_chars": {"type": "integer"},
                "proyecto": {"type": "string"},
                "rutas": {"type": "array", "items": {"type": "string"}},
            },
            "required": ["query"],
        },
    },
    {
        "name": "remember",
        "description": "Guarda un hecho, decisión o preferencia en la memoria de Daimon. Devuelve su id.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "kind": {"type": "string", "default": "note"},
                "tema": {"type": "string", "default": ""},
                "proyecto": {"type": "string", "default": ""},
                "vence": {"type": "string", "default": ""},
            },
            "required": ["text"],
        },
    },
    {
        "name": "feedback",
        "description": "Indica si los recuerdos devueltos por recall sirvieron para aprender qué contexto funciona.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "ids": {"type": "array", "items": {"type": "string"}},
                "useful": {"type": "boolean"},
                "query": {"type": "string"},
                "motor": {"type": "string"},
            },
            "required": ["ids", "useful", "query"],
        },
    },
]

class _SinRedirecciones(urllib.request.HTTPRedirectHandler):
    """Rechaza cualquier 3xx para impedir fugas del Bearer token o bypass anti-SSRF vía Location."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(
            req.full_url, code, f"redirección HTTP {code} bloqueada por seguridad", headers, fp
        )


# Opener sin proxies de entorno ni redirecciones: loopback puro y sin fugas de token.
_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}), _SinRedirecciones())


def es_url_loopback(url: str) -> bool:
    """Valida que la URL apunte estrictamente a un servidor HTTP local en loopback (anti-SSRF)."""
    if not isinstance(url, str):
        return False
    limpia = url.strip()
    if not limpia or any(c in limpia for c in ("\r", "\n", "\x00")):
        return False
    try:
        p = urllib.parse.urlparse(limpia)
    except ValueError:
        return False
    if p.scheme != "http":
        return False
    if p.username or p.password or p.query or p.fragment:
        return False
    if p.path not in ("", "/"):
        return False
    host = (p.hostname or "").lower()
    if host not in HOSTS_LOOPBACK:
        return False
    try:
        port = p.port
    except ValueError:
        return False
    if port is None or not (1 <= port <= 65535):
        return False
    return True


def _normalizar_url(url: str) -> str:
    p = urllib.parse.urlparse(url.strip())
    host = p.hostname or "127.0.0.1"
    if ":" in host:
        host = f"[{host}]"
    return f"http://{host}:{p.port}"


def escribir_servidor_json(home_path: Path, port: int, token: str, pid: int | None = None) -> Path:
    """Anuncia el servidor compartido en `<home>/.servidor.json` con escritura atómica y permisos 0600."""
    carpeta = Path(home_path).expanduser().resolve()
    carpeta.mkdir(parents=True, exist_ok=True)
    destino = carpeta / SERVIDOR_ARCHIVO
    if destino.is_symlink():
        raise RuntimeError(f"{destino} es un enlace simbólico: rechazado por seguridad")
    pid_real = os.getpid() if pid is None else int(pid)
    datos = {
        "version": 1,
        "pid": pid_real,
        "port": int(port),
        "url": f"http://127.0.0.1:{int(port)}",
        "token": str(token),
        "creado": datetime.now(timezone.utc).isoformat(),
    }
    contenido = (json.dumps(datos, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
    tmp = carpeta / f".servidor.{pid_real}.{os.urandom(4).hex()}.tmp"
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    if hasattr(os, "O_NOFOLLOW"):
        flags |= os.O_NOFOLLOW
    fd = os.open(tmp, flags, 0o600)
    try:
        os.write(fd, contenido)
    finally:
        os.close(fd)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    os.replace(tmp, destino)
    return destino


def borrar_servidor_json(home_path: Path, pid: int | None = None) -> None:
    """Elimina `.servidor.json` al cerrar `daimon serve`, solo si sigue perteneciendo a nuestro PID."""
    destino = Path(home_path).expanduser().resolve() / SERVIDOR_ARCHIVO
    if not destino.exists() or destino.is_symlink():
        return
    pid_real = os.getpid() if pid is None else int(pid)
    try:
        actual = json.loads(destino.read_text(encoding="utf-8"))
        if isinstance(actual, dict) and actual.get("pid") == pid_real:
            destino.unlink(missing_ok=True)
    except (OSError, ValueError):
        pass


def leer_servidor_json(home_path: Path) -> dict | None:
    """Lee y valida `<home>/.servidor.json` de forma segura (O_NOFOLLOW + fstat sin TOCTOU).

    Rechaza enlaces simbólicos, permisos escribibles por grupo/otros (`mode & 0o022 != 0`),
    propietarios ajenos, tamaños excesivos, URLs no loopback, `pid`/`port` booleanos y PIDs muertos.
    """
    fd = -1
    try:
        carpeta = Path(home_path).expanduser()
        if not carpeta.is_dir():
            return None
        ruta = carpeta / SERVIDOR_ARCHIVO
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        fd = os.open(ruta, flags)
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            return None
        if st.st_size <= 0 or st.st_size > MAX_BYTES_SERVIDOR_JSON:
            return None
        if hasattr(os, "getuid") and st.st_uid != os.getuid():
            return None
        if (stat.S_IMODE(st.st_mode) & 0o022) != 0:
            return None
        with os.fdopen(fd, "rb") as fh:
            fd = -1
            bruto = fh.read(MAX_BYTES_SERVIDOR_JSON + 1)
        if not bruto or len(bruto) > MAX_BYTES_SERVIDOR_JSON:
            return None
        datos = json.loads(bruto.decode("utf-8"))
    except (OSError, ValueError):
        return None
    finally:
        if fd >= 0:
            try:
                os.close(fd)
            except OSError:
                pass
    if not isinstance(datos, dict):
        return None
    url = datos.get("url")
    puerto_raw = datos.get("port")
    if not url and isinstance(puerto_raw, int) and not isinstance(puerto_raw, bool):
        url = f"http://127.0.0.1:{puerto_raw}"
    token = datos.get("token")
    if not isinstance(url, str) or not es_url_loopback(url):
        return None
    if not isinstance(token, str) or not token.strip():
        return None
    pid = datos.get("pid")
    if pid is not None:
        if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 0 or not vive(pid):
            return None
    return {
        "url": _normalizar_url(url),
        "token": token.strip(),
        "pid": pid,
        "port": urllib.parse.urlparse(url).port,
    }


def resolver_destino_http(
    home_path: Path | None,
    *,
    url_cli: str | None = None,
    token_cli: str | None = None,
) -> tuple[str, str, str] | None:
    """Resuelve (url, token, origen) para el proxy ligero: --url > $DAIMON_URL > .servidor.json."""
    info_archivo = leer_servidor_json(home_path) if home_path is not None else None
    token_env = (os.environ.get("DAIMON_TOKEN") or "").strip()

    url_directa = (url_cli or "").strip() or (os.environ.get("DAIMON_URL") or "").strip()
    if url_directa:
        origen = "cli" if (url_cli or "").strip() else "env"
        if not es_url_loopback(url_directa):
            raise ValueError(f"URL no permitida para proxy MCP (solo se acepta http://127.0.0.1 o localhost): {url_directa}")
        norm = _normalizar_url(url_directa)
        puerto_norm = urllib.parse.urlparse(norm).port
        token = (token_cli or "").strip() or token_env
        # Ambas URLs son loopback validadas: empareja también alias `localhost` <-> `127.0.0.1` en el mismo puerto
        if not token and info_archivo and info_archivo["port"] == puerto_norm:
            token = info_archivo["token"]
        return norm, token, origen

    if info_archivo is not None:
        token = (token_cli or "").strip() or info_archivo["token"] or token_env
        return info_archivo["url"], token, "servidor.json"

    return None


def _leer_acotado(stream, max_bytes: int = MAX_BYTES_HTTP) -> str:
    bruto = stream.read(max_bytes + 1)
    if len(bruto) > max_bytes:
        raise ValueError(f"respuesta HTTP excede el límite de {max_bytes} bytes")
    return bruto.decode("utf-8", errors="replace")


def _peticion_http(
    url: str,
    token: str,
    metodo: str,
    ruta: str,
    cuerpo: dict | None = None,
    *,
    timeout: float = 10.0,
) -> tuple[int, dict]:
    datos = json.dumps(cuerpo, ensure_ascii=False).encode("utf-8") if cuerpo is not None else None
    cab = {"Accept": "application/json"}
    if token:
        cab["Authorization"] = f"Bearer {token}"
    if datos is not None:
        cab["Content-Type"] = "application/json"
    req = urllib.request.Request(f"{url.rstrip('/')}{ruta}", data=datos, headers=cab, method=metodo)
    try:
        with _OPENER.open(req, timeout=timeout) as resp:
            if 300 <= resp.status < 400:
                return resp.status, {"error": f"redirección HTTP {resp.status} bloqueada"}
            crudo = _leer_acotado(resp)
            return resp.status, (json.loads(crudo) if crudo.strip() else {})
    except urllib.error.HTTPError as e:
        if 300 <= e.code < 400:
            return e.code, {"error": str(e.reason or f"redirección HTTP {e.code} bloqueada")}
        try:
            crudo = _leer_acotado(e, min(MAX_BYTES_HTTP, 64 * 1024))
        except Exception:
            crudo = ""
        try:
            payload = json.loads(crudo) if crudo.strip() else {"error": f"HTTP {e.code}"}
        except ValueError:
            payload = {"error": crudo.strip() or f"HTTP {e.code}"}
        return e.code, payload


def comprobar_salud(url: str, token: str, *, timeout: float = 1.5) -> bool:
    """Comprueba rápidamente que `daimon serve` responde OK con el token indicado."""
    if not es_url_loopback(url):
        return False
    try:
        status, body = _peticion_http(url, token, "GET", "/health", timeout=timeout)
        return status == 200 and body.get("ok") is True
    except Exception:
        return False


def _etiqueta_cliente(nombre: str) -> str:
    limpia = re.sub(r"[^a-z0-9._-]+", "-", (nombre or "").lower())[:40].strip("-._")
    if not limpia or limpia in {"mcp", "client", "mcp-client", "python", "node", "agente"}:
        return "mcp"
    for ia in IAS_CONOCIDAS:
        if ia in limpia:
            return f"mcp:{ia}"
    return f"mcp:{limpia}"


class ProxyMcpStdio:
    """Servidor MCP (JSON-RPC 2.0 sobre stdio) que delega todo al único `daimon serve` HTTP."""

    def __init__(
        self,
        url: str,
        token: str,
        *,
        compact: bool = True,
        max_chars: int = MAX_CHARS_COMPACTO,
        timeout: float = 15.0,
    ) -> None:
        if not es_url_loopback(url):
            raise ValueError(f"URL no permitida para ProxyMcpStdio: {url}")
        self.url = _normalizar_url(url)
        self.token = token
        self.compact = bool(compact)
        self.max_chars = max(256, min(MAX_CHARS_COMPACTO, int(max_chars or MAX_CHARS_COMPACTO)))
        self.timeout = max(0.5, float(timeout))
        self.cliente = "mcp"

    def _entero(self, valor, defecto: int) -> int:
        if valor is None or isinstance(valor, bool):
            return defecto
        try:
            return int(valor)
        except (TypeError, ValueError):
            return defecto

    def _llamar_herramienta(self, nombre: str, args: dict) -> dict:
        if not isinstance(args, dict):
            return {"content": [{"type": "text", "text": "error: argumentos inválidos"}], "isError": True}

        try:
            if nombre == "sesion":
                tarea = str(args.get("tarea") or "")
                usar_compacto = self.compact if args.get("compact") is None else bool(args.get("compact"))
                tope_req = self._entero(args.get("max_chars"), self.max_chars)
                tope = max(256, min(self.max_chars, tope_req if tope_req > 0 else self.max_chars))
                payload = {
                    "tarea": tarea,
                    "motor": args.get("motor"),
                    "tarea_id": args.get("tarea_id"),
                    "proyecto": args.get("proyecto"),
                    "compact": usar_compacto,
                    "max_chars": tope,
                    "who": self.cliente,
                }
                status, body = _peticion_http(self.url, self.token, "POST", "/sesion", payload, timeout=self.timeout)
                if status != 200:
                    return {"content": [{"type": "text", "text": f"error: {body.get('error', f'HTTP {status}')}"}], "isError": True}
                return {"content": [{"type": "text", "text": str(body.get("pack") or "")}], "isError": False}

            if nombre == "recall":
                query = str(args.get("query") or "")
                usar_compacto = self.compact if args.get("compact") is None else bool(args.get("compact"))
                tope_req = self._entero(args.get("max_chars"), self.max_chars)
                tope = max(256, min(self.max_chars, tope_req if tope_req > 0 else self.max_chars))
                budget = max(0, self._entero(args.get("budget"), 0))
                rutas_arg = args.get("rutas")
                payload = {
                    "query": query,
                    "budget": budget,
                    "motor": args.get("motor"),
                    "carpeta": args.get("proyecto"),
                    "compact": usar_compacto,
                    "max_chars": tope,
                    "who": self.cliente,
                    **({"rutas": [str(r) for r in rutas_arg if isinstance(r, str)]} if isinstance(rutas_arg, list) else {}),
                }
                status, body = _peticion_http(self.url, self.token, "POST", "/recall", payload, timeout=self.timeout)
                if status != 200:
                    return {"content": [{"type": "text", "text": f"error: {body.get('error', f'HTTP {status}')}"}], "isError": True}
                texto = str(body.get("context") or "").strip() or "Sin recuerdos relevantes."
                return {"content": [{"type": "text", "text": texto}], "isError": False}

            if nombre == "remember":
                texto = str(args.get("text") or "")
                payload = {
                    "text": texto,
                    "kind": str(args.get("kind") or "note"),
                    "tema": str(args.get("tema") or "") or None,
                    "carpeta": str(args.get("proyecto") or "") or None,
                    "vence": str(args.get("vence") or "") or None,
                    "fuente": self.cliente,
                    "origen_mcp": True,
                }
                status, body = _peticion_http(self.url, self.token, "POST", "/remember", payload, timeout=self.timeout)
                if status != 200:
                    return {"content": [{"type": "text", "text": f"rechazado: {body.get('error', f'HTTP {status}')}"}], "isError": True}
                salida = str(body.get("mensaje") or body.get("id") or "")
                return {"content": [{"type": "text", "text": salida}], "isError": False}

            if nombre == "feedback":
                ids = args.get("ids") if isinstance(args.get("ids"), list) else []
                payload = {
                    "ids": [str(x) for x in ids],
                    "useful": bool(args.get("useful")),
                    "query": str(args.get("query") or ""),
                    "motor": args.get("motor"),
                }
                status, body = _peticion_http(self.url, self.token, "POST", "/feedback", payload, timeout=self.timeout)
                if status != 200:
                    return {"content": [{"type": "text", "text": f"error: {body.get('error', f'HTTP {status}')}"}], "isError": True}
                return {"content": [{"type": "text", "text": str(body.get("result") or "ok")}], "isError": False}

            return {"content": [{"type": "text", "text": f"error: herramienta desconocida «{nombre}»"}], "isError": True}
        except Exception as e:
            return {"content": [{"type": "text", "text": f"error de conexión con el cerebro compartido: {e}"}], "isError": True}

    def manejar_mensaje(self, msg: dict) -> dict | None:
        if not isinstance(msg, dict):
            return {"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "Invalid Request"}}
        es_notificacion = "id" not in msg
        req_id = msg.get("id")
        metodo = msg.get("method")
        params = msg.get("params") if isinstance(msg.get("params"), dict) else {}

        # JSON-RPC 2.0: cualquier mensaje sin clave "id" es una notificación y jamás lleva respuesta
        if es_notificacion:
            return None

        if metodo == "initialize":
            info_cli = params.get("clientInfo") if isinstance(params.get("clientInfo"), dict) else {}
            if info_cli.get("name"):
                self.cliente = _etiqueta_cliente(str(info_cli["name"]))
            proto = str(params.get("protocolVersion") or VERSION_MCP_DEFECTO)
            return {
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": proto,
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "daimon-proxy", "version": "1.0.0"},
                    "instructions": PROTOCOLO_PROXY,
                },
            }

        if metodo == "ping":
            return {"jsonrpc": "2.0", "id": req_id, "result": {}}

        if metodo == "tools/list":
            return {"jsonrpc": "2.0", "id": req_id, "result": {"tools": HERRAMIENTAS_PROXY}}

        if metodo == "tools/call":
            nombre = str(params.get("name") or "")
            raw_args = params.get("arguments")
            if raw_args is None:
                args = {}
            elif isinstance(raw_args, dict):
                args = raw_args
            else:
                return {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32602, "message": "Invalid params: arguments debe ser un objeto JSON"},
                }
            return {"jsonrpc": "2.0", "id": req_id, "result": self._llamar_herramienta(nombre, args)}

        return {"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {metodo}"}}

    def run(self, entrada=None, salida=None) -> None:
        inp = sys.stdin if entrada is None else entrada
        out = sys.stdout if salida is None else salida

        def _escribir(resp: dict) -> bool:
            try:
                out.write(json.dumps(resp, ensure_ascii=False) + "\n")
                out.flush()
                return True
            except BrokenPipeError:
                return False

        while True:
            linea = inp.readline(MAX_LINEA_STDIN + 1)
            if not linea:
                break
            if len(linea) > MAX_LINEA_STDIN:
                # Consumir el resto de la línea sobredimensionada para no desincronizar el flujo
                while linea and not linea.endswith("\n"):
                    linea = inp.readline(MAX_LINEA_STDIN)
                if not _escribir({"jsonrpc": "2.0", "id": None, "error": {"code": -32600, "message": "mensaje demasiado largo"}}):
                    return
                continue
            limpia = linea.strip()
            if not limpia:
                continue
            try:
                msg = json.loads(limpia)
            except ValueError:
                if not _escribir({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}):
                    return
                continue
            resp = self.manejar_mensaje(msg)
            if resp is not None and not _escribir(resp):
                return
