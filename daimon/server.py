"""Servidor local del cerebro: API para la app + MCP para los agentes, en un solo proceso y con un solo candado.

Solo escucha en loopback; toda petición exige el token del arranque y un Origin permitido.
"""
from __future__ import annotations

import asyncio
import json
import re
import threading
import time
from collections import deque
from pathlib import Path

import numpy as np

from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse

from . import rea as rea_mod
from . import rumbo as rumbo_mod
from .atlas import atlas_for
from .compacto import MAX_CHARS_COMPACTO, componer_compacto
from .gate import _en_palabras, build_server, feedback_tool, recuerda, remember_event
from .hechos import ambito_de, resuelve_ambito
from .home import Home
from .immune import TRUST
from .ingest import collect
from .miembros import ErrEquipo, quien

ORIGINS = {"http://localhost:5173", "http://127.0.0.1:5173", "app://daimon"}


class EventBus:
    """Eventos de la mente (quién recordó qué) para el Atlas en vivo; seguro entre hilos."""

    def __init__(self, keep: int = 2000, cola: int = 200):
        # 2000 eventos en vivo: la app puede mirar atrás sin quedarse sin historial
        self.history: deque[dict] = deque(maxlen=keep)
        # La cola de cada lector también tiene tope: si el lector va lento (la ventana ocupada),
        # lo que se acumule son recuerdos enteros y el cerebro crece sin que nadie lo pida.
        # En un feed en vivo interesa lo último, no lo completo: se suelta lo más viejo.
        self.cola_max = cola
        self._subs: set[asyncio.Queue] = set()
        self._loop: asyncio.AbstractEventLoop | None = None

    def publish(self, ev: dict) -> None:
        self.history.append(ev)
        loop = self._loop
        for q in list(self._subs):
            if loop and loop.is_running():
                loop.call_soon_threadsafe(self._encolar, q, ev)

    def _encolar(self, q: asyncio.Queue, ev: dict) -> None:
        """Mete el evento en la cola del lector, soltando lo viejo si ya no cabe."""
        if q.full():
            try:
                q.get_nowait()
            except asyncio.QueueEmpty:
                pass
        q.put_nowait(ev)

    async def stream(self):
        self._loop = asyncio.get_running_loop()
        q: asyncio.Queue = asyncio.Queue(maxsize=self.cola_max)
        self._subs.add(q)
        try:
            yield "retry: 2000\n\n"
            while True:
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15)
                    yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"
                except asyncio.TimeoutError:
                    yield ": latido\n\n"
        finally:
            self._subs.discard(q)


# Rutas públicas: la Agent Card (qué sabe hacer Esme). No llevan nada de tu memoria.
PUBLICAS = ("/.well-known/agent-card.json", "/.well-known/agent.json")


# Lo que puede tocar cada papel en una mente de equipo. Todo lo demás (absorber ficheros del
# servidor, REA, olvidar, la voz, el MCP entero) es sólo del dueño: el servidor es suyo.
# La procedencia de lo que aprende una tarea del Taller: «taller:<tarea>:<motor>» (app/src/main/taller/aprendizaje.ts).
_FUENTE_TALLER = re.compile(r"taller:[a-z0-9]{6,16}:[a-z0-9][a-z0-9._-]{0,39}")
_FUENTE_MCP_CLIENTE = re.compile(r"mcp:[a-z0-9][a-z0-9._-]{0,39}")
_LECTOR = {("GET", "/health"), ("GET", "/taller/tablero"), ("POST", "/recall"), ("POST", "/sesion"),
           ("GET", "/gobernanza/reglas"), ("POST", "/gobernanza/push"),
           ("GET", "/memories"), ("GET", "/memory/*"),
           ("GET", "/events"), ("GET", "/equipo/yo"), ("GET", "/equipo/miembros"), ("GET", "/taller/encargo"),
           ("GET", "/hechos"), ("GET", "/hechos/*")}
_COLABORADOR = _LECTOR | {("POST", "/remember"), ("POST", "/feedback"), ("POST", "/taller/encargo"),
                          ("POST", "/taller/encargo/*")}
PERMISOS = {"lector": _LECTOR, "colaborador": _COLABORADOR}
DUENO = {"id": "dueno", "nombre": "dueño", "papel": "dueño"}


def _permitido(papel: str, metodo: str, ruta: str) -> bool:
    if papel == "dueño":
        return True
    reglas = PERMISOS.get(papel, set())
    if (metodo, ruta) in reglas:
        return True
    return any(r.endswith("/*") and m == metodo and ruta.startswith(r[:-1]) for m, r in reglas)


class Guard(BaseHTTPMiddleware):
    def __init__(self, app, token: str, hosts: set[str], home: Home | None = None, equipo: bool = False):
        super().__init__(app)
        self.token, self.hosts, self.home, self.equipo = token, hosts, home, equipo
        self.altas: deque[float] = deque(maxlen=10)   # la puerta de alta no se deja aporrear

    async def dispatch(self, request: Request, call_next):
        host = (request.headers.get("host") or "").split(":")[0]
        if host not in self.hosts:
            return JSONResponse({"error": "host no permitido"}, 403)
        origin = request.headers.get("origin")
        if origin and origin not in ORIGINS:
            return JSONResponse({"error": "origen no permitido"}, 403)
        if request.method == "OPTIONS":
            return Response(status_code=204, headers=_cors(origin))
        auth = request.headers.get("authorization", "")
        qtok = request.query_params.get("token") if request.url.path == "/events" else None
        ruta = request.url.path
        publica = ruta in PUBLICAS or (self.equipo and ruta == "/equipo/alta" and request.method == "POST")
        if publica and ruta == "/equipo/alta":
            ahora = time.monotonic()
            if len(self.altas) == self.altas.maxlen and ahora - self.altas[0] < 60:
                return JSONResponse({"error": "demasiados intentos: espera un minuto"}, 429)
            self.altas.append(ahora)
        if not publica:
            dado = auth[7:] if auth.startswith("Bearer ") else (qtok or "")
            if dado == self.token:
                request.state.miembro = DUENO
            elif self.equipo and self.home is not None and (m := quien(self.home, dado)):
                if not _permitido(m["papel"], request.method, ruta):
                    return JSONResponse({"error": f"tu papel ({m['papel']}) no permite esto"}, 403)
                request.state.miembro = m
            else:
                return JSONResponse({"error": "token requerido"}, 401)
        resp = await call_next(request)
        for k, v in _cors(origin).items():
            resp.headers[k] = v
        return resp


def _miembro(req: Request) -> dict:
    """Quién hace la petición (lo deja el Guard); sin equipo, siempre el dueño."""
    return getattr(req.state, "miembro", DUENO)


def _cors(origin: str | None) -> dict:
    if not origin:
        return {}
    return {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "authorization, content-type",
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS"}


def _event_dict(e) -> dict:
    return {"id": e.id, "text": e.text, "source": e.source, "kind": e.kind, "ts": e.ts, "trust": e.trust,            "compartment": e.compartment}


def create_app(home: Home, token: str, allowed_hosts: list[str] | None = None, voz=None, equipo: bool = False):
    """`equipo=True`: una mente compartida. Además del dueño (el token del arranque) entran los miembros
    del equipo, cada uno con su token y su papel (daimon/miembros.py), y cada recuerdo dice quién lo puso."""
    from mcp.server.transport_security import TransportSecuritySettings

    bus, lock = EventBus(), threading.Lock()
    mcp = build_server(home, lock=lock, on_event=bus.publish)

    def locked(fn):
        def run(*a, **k):
            with lock:
                return fn(*a, **k)
        return lambda *a, **k: run_in_threadpool(run, *a, **k)

    @mcp.custom_route("/health", methods=["GET"])
    async def health(_: Request):
        return JSONResponse({"ok": True, "memories": len(home.hippo)})

    # En una mente de equipo el servidor no mira su disco por una carpeta que le nombran de fuera.
    ambito_pedido = ambito_de if equipo else resuelve_ambito

    @mcp.custom_route("/recall", methods=["POST"])
    async def recall(req: Request):
        try:
            b = await req.json()
        except Exception:
            return JSONResponse({"error": "cuerpo JSON inválido"}, 400)
        if not isinstance(b, dict) or not isinstance(b.get("query"), str):
            return JSONResponse({"error": "hace falta un campo «query» de texto"}, 400)
        motor = b.get("motor") if isinstance(b.get("motor"), str) else None

        def _entero(val, defecto: int) -> int:
            if val is None or isinstance(val, bool):
                return defecto
            try:
                return int(val)
            except (TypeError, ValueError):
                return defecto

        raw_rutas = b.get("rutas")
        rutas_obj = [r for r in raw_rutas if isinstance(r, str) and r.strip()] if isinstance(raw_rutas, list) else []

        compacto = bool(b.get("compact", b.get("compacto", False)))
        if compacto:
            max_chars_req = _entero(b.get("max_chars"), MAX_CHARS_COMPACTO)
            max_chars = max(256, min(MAX_CHARS_COMPACTO, max_chars_req if max_chars_req > 0 else MAX_CHARS_COMPACTO))
            budget_req = max(0, _entero(b.get("budget"), 0))

            def _componer_compacto_con_gobernanza():
                push_res = None
                obsoletas_gob: set[str] = set()
                presupuesto_pull = max_chars
                if rutas_obj:
                    from .gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas, MAX_FICHAS_PUSH
                    # Fail-closed: `cargar` abre directo con O_NOFOLLOW sin `exists()` previo
                    gob = GobernanzaRutas.cargar(home.path / GOBERNANZA_ARCHIVO)
                    obsoletas_gob = gob.ids_obsoletas()
                    push_res = gob.capa_push(rutas_obj, max_fichas=min(MAX_FICHAS_PUSH, max_chars // 4))
                    if push_res["bloque"]:
                        presupuesto_pull = max_chars - len(push_res["bloque"]) - 2
                if presupuesto_pull < 120:
                    res_pull = {"texto": "", "tokens": 0, "ids": [], "items": [], "compacto": True, "max_chars": max_chars}
                else:
                    # Excluimos obsoletas ANTES de renderizar para que jamás se fuguen en `context` ni en `[recuerdos: ...]`
                    res_pull = componer_compacto(
                        home,
                        b["query"],
                        max_chars=presupuesto_pull,
                        budget=budget_req,
                        carpeta=ambito_pedido(b.get("carpeta") if isinstance(b.get("carpeta"), str) else None),
                        motor=motor,
                        tarea=b.get("tarea") if isinstance(b.get("tarea"), str) else None,
                        excluir_ids=obsoletas_gob or None,
                    )
                return res_pull, push_res

            try:
                res, push_res = await locked(_componer_compacto_con_gobernanza)()
            except (ValueError, OSError) as e:
                return JSONResponse({"error": f"gobernanza inválida o corrupta: {e}"}, 400)
            texto_final = res["texto"]
            if push_res and push_res["bloque"]:
                if texto_final and len(push_res["bloque"]) + 2 + len(texto_final) <= max_chars:
                    texto_final = f"{push_res['bloque']}\n\n{texto_final}"
                else:
                    texto_final = push_res["bloque"]
            ev = {"type": "recall", "who": b.get("who", "app"), "query": b["query"], "ids": res["ids"],
                  "tokens": res["tokens"] + (push_res["fichas"] if push_res else 0),
                  "abstained": not res["ids"] and not (push_res and push_res["ids"]),
                  "motor": motor, "compact": True}
            bus.publish(ev)
            return JSONResponse({
                "context": texto_final,
                "tokens": res["tokens"] + (push_res["fichas"] if push_res else 0),
                "ids": res["ids"],
                "abstained": not res["ids"] and not (push_res and push_res["ids"]),
                "items": res["items"],
                "compacto": True,
                "max_chars": max_chars,
                **({"push": push_res} if push_res else {}),
            })

        # El presupuesto es el de la mente (configurable); 0 usa ese, y un negativo significa sin límite.
        presupuesto = _entero(b.get("budget"), 0) or int(home.config.get("presupuesto", 4000))

        def componer():
            push_res = None
            obsoletas_gob: set[str] = set()
            if rutas_obj:
                from .gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas, MAX_FICHAS_PUSH
                gob = GobernanzaRutas.cargar(home.path / GOBERNANZA_ARCHIVO)
                obsoletas_gob = gob.ids_obsoletas()
                push_res = gob.capa_push(rutas_obj, max_fichas=MAX_FICHAS_PUSH)
            # Con «carpeta» (o «nucleo»), primero lo que vale hoy de ti y de ese proyecto: pocas líneas, de este mismo
            # presupuesto (nunca más de un cuarto) y sin repetirse con el contexto. Sin ellas, el contexto de siempre
            # (con su apostilla si un recuerdo es un hecho de un proyecto concreto).
            # Y con ellas, cómo acabaron las tareas parecidas a esta (daimon/episodios.py), también de ese presupuesto.
            con = "carpeta" in b or bool(b.get("nucleo"))
            presupuesto_pull = max(0, presupuesto - push_res["fichas"]) if (push_res and presupuesto > 0) else presupuesto
            nucleo, text, used, ids = home.hechos.contexto(b["query"], presupuesto_pull, ambito_pedido(b.get("carpeta") if isinstance(b.get("carpeta"), str) else None),
                                                           motor, con_nucleo=con,
                                                           tarea=b.get("tarea") if isinstance(b.get("tarea"), str) else None)
            if obsoletas_gob and ids:
                # Recompone sin obsoletas si alguna entró en el modo clásico
                text, used, ids = home.thalamus.compose(b["query"], presupuesto_pull, motor=motor, fuera=obsoletas_gob)
            nucleo = dict(nucleo)
            return text, used, ids, nucleo if con else None, nucleo.pop("parecidas", None), push_res

        try:
            text, used, ids, nucleo, parecidas, push_res = await locked(componer)()
        except (ValueError, OSError) as e:
            return JSONResponse({"error": f"gobernanza inválida o corrupta: {e}"}, 400)
        if push_res and push_res["bloque"]:
            text = f"{push_res['bloque']}\n\n{text}" if text else push_res["bloque"]
            used = used + push_res["fichas"]
        ev = {"type": "recall", "who": b.get("who", "app"), "query": b["query"], "ids": ids, "tokens": used,
              "abstained": not ids and not (push_res and push_res["ids"]), "motor": motor}
        bus.publish(ev)
        return JSONResponse({"context": text, "tokens": used, "ids": ids,
                             "abstained": not ids and not (push_res and push_res["ids"]),
                             **({"nucleo": nucleo} if nucleo and nucleo["texto"] else {}),
                             **({"parecidas": parecidas} if parecidas else {}),
                             **({"push": push_res} if push_res else {})})

    @mcp.custom_route("/sesion", methods=["POST"])
    async def sesion_http(req: Request):
        """Pack de arranque compacto para agentes (usado también por el proxy ligero stdio->HTTP)."""
        from .baselines import _corta
        from .sesion import pack_de_arranque

        try:
            b = await req.json()
        except Exception:
            return JSONResponse({"error": "cuerpo JSON inválido"}, 400)
        if not isinstance(b, dict):
            return JSONResponse({"error": "el cuerpo debe ser un objeto JSON"}, 400)
        tarea = str(b.get("tarea") or "")
        motor = b.get("motor") if isinstance(b.get("motor"), str) else None
        tarea_id = b.get("tarea_id") if isinstance(b.get("tarea_id"), str) else None
        carpeta_raw = b.get("proyecto") or b.get("carpeta")
        proyecto = ambito_pedido(carpeta_raw) if isinstance(carpeta_raw, str) and carpeta_raw.strip() else None

        def _ent(val, defecto: int) -> int:
            if val is None or isinstance(val, bool):
                return defecto
            try:
                return int(val)
            except (TypeError, ValueError):
                return defecto

        raw_compact = b.get("compact") if b.get("compact") is not None else b.get("compacto")
        compacto = True if raw_compact is None else bool(raw_compact)
        max_chars_req = _ent(b.get("max_chars"), MAX_CHARS_COMPACTO)
        max_chars = max(256, min(MAX_CHARS_COMPACTO, max_chars_req if max_chars_req > 0 else MAX_CHARS_COMPACTO))
        budget_req = max(0, _ent(b.get("budget"), 0))
        budget_sesion = min(budget_req, max_chars // 4) if (compacto and budget_req > 0) else (max_chars // 4 if compacto else budget_req)

        def componer_s():
            pack = pack_de_arranque(home, tarea, budget=budget_sesion, motor=motor, yo=tarea_id, proyecto=proyecto)
            if compacto and len(pack) > max_chars:
                pack = _corta(pack, max_chars - 1)[:max_chars]
            return pack

        pack = await locked(componer_s)()
        bus.publish({"type": "sesion", "who": b.get("who", "app"), "tarea": tarea[:200]})
        return JSONResponse({"pack": pack, "compacto": compacto, "max_chars": max_chars})

    @mcp.custom_route("/remember", methods=["POST"])
    async def remember(req: Request):
        try:
            b = await req.json()
        except Exception:
            return JSONResponse({"error": "cuerpo JSON inválido"}, 400)
        if not isinstance(b, dict) or not isinstance(b.get("text"), str):
            return JSONResponse({"error": "hace falta un campo «text» de texto"}, 400)
        m = _miembro(req)
        # Lo que aprende una tarea del Taller («Aprendí: …») o un agente por proxy MCP dice su procedencia
        # y entra siempre con confianza de IA (nunca suplanta la del dueño).
        pedida = b.get("fuente")
        de_tarea = not equipo and isinstance(pedida, str) and _FUENTE_TALLER.fullmatch(pedida) is not None
        de_mcp_cliente = not equipo and isinstance(pedida, str) and _FUENTE_MCP_CLIENTE.fullmatch(pedida) is not None
        origen_mcp = not equipo and bool(b.get("origen_mcp"))
        fuente = f"equipo:{m['id']}" if equipo else pedida if (de_tarea or de_mcp_cliente) else "mcp"
        confianza = TRUST["ai"] if (de_tarea or de_mcp_cliente or origen_mcp) else None
        # «tema» es la casilla del hecho, «carpeta» dónde vale (sin ella, sobre ti) y «vence» hasta cuándo: daimon/hechos.py.
        r = await locked(recuerda)(home, b["text"], b.get("kind", "note"), fuente, confianza,
                                   tema=b.get("tema") if isinstance(b.get("tema"), str) else None,
                                   carpeta=ambito_pedido(b.get("carpeta") if isinstance(b.get("carpeta"), str) else None),
                                   mirar_disco=False, vence=b.get("vence") if isinstance(b.get("vence"), str) else None)
        if r["id"].startswith("rechazado"):
            return JSONResponse({"error": r["id"]}, 400)
        bus.publish({"type": "remember", "id": r["id"], **({"quien": m["nombre"]} if equipo else {}),
                     **({"hecho": r["hecho"]["estado"]} if "hecho" in r else {})})
        return JSONResponse({**r, "mensaje": _en_palabras(r)} if origen_mcp else r)

    @mcp.custom_route("/gobernanza/reglas", methods=["GET"])
    async def gobernanza_listar(_: Request):
        from .gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas

        def _leer():
            gob = GobernanzaRutas.cargar(home.path / GOBERNANZA_ARCHIVO)
            return {"reglas": gob.listar(), "activas": gob.reglas_activas(), "ciclos": gob.ciclos()}
        try:
            return JSONResponse(await locked(_leer)())
        except (ValueError, OSError) as e:
            return JSONResponse({"error": str(e)}, 400)

    @mcp.custom_route("/gobernanza/reglas", methods=["POST"])
    async def gobernanza_registrar(req: Request):
        from .gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas
        try:
            b = await req.json()
        except Exception:
            return JSONResponse({"error": "cuerpo JSON inválido"}, 400)
        if not isinstance(b, dict):
            return JSONResponse({"error": "el cuerpo debe ser un objeto JSON"}, 400)

        def _escribir():
            gob = GobernanzaRutas.cargar(home.path / GOBERNANZA_ARCHIVO)
            if b.get("accion") == "sustituir":
                return gob.sustituir(str(b.get("antigua_id") or ""), str(b.get("nueva_id") or ""))
            return gob.registrar(
                id=str(b.get("id") or ""),
                nivel=str(b.get("nivel") or ""),
                texto=str(b.get("texto") or ""),
                code_refs=b.get("code_refs") if isinstance(b.get("code_refs"), list) else [],
                superseded_by=b.get("superseded_by") if isinstance(b.get("superseded_by"), str) else None,
                fuente=str(b.get("fuente") or "usuario"),
                fecha=b.get("fecha") if isinstance(b.get("fecha"), str) else None,
                motivo=str(b.get("motivo") or ""),
            )
        try:
            return JSONResponse({"ok": True, "regla": await locked(_escribir)()})
        except (KeyError, ValueError, OSError) as e:
            return JSONResponse({"error": str(e)}, 400)

    @mcp.custom_route("/gobernanza/push", methods=["POST"])
    async def gobernanza_push(req: Request):
        from .gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas, MAX_FICHAS_PUSH
        try:
            b = await req.json()
        except Exception:
            return JSONResponse({"error": "cuerpo JSON inválido"}, 400)
        if not isinstance(b, dict) or not isinstance(b.get("rutas"), list):
            return JSONResponse({"error": "hace falta una lista «rutas»"}, 400)
        rutas = [r for r in b["rutas"] if isinstance(r, str)]
        raw_max = b.get("max_fichas")
        max_f = MAX_FICHAS_PUSH if (raw_max is None or isinstance(raw_max, bool)) else int(raw_max) if isinstance(raw_max, int) else MAX_FICHAS_PUSH

        def _push():
            gob = GobernanzaRutas.cargar(home.path / GOBERNANZA_ARCHIVO)
            return gob.capa_push(rutas, max_fichas=max_f)
        try:
            return JSONResponse(await locked(_push)())
        except (ValueError, OSError) as e:
            return JSONResponse({"error": str(e)}, 400)

    @mcp.custom_route("/feedback", methods=["POST"])
    async def feedback(req: Request):
        b = await req.json()
        return JSONResponse({"result": await locked(feedback_tool)(home, b["ids"], bool(b["useful"]), b["query"],
                                                                 motor=b.get("motor"))})

    @mcp.custom_route("/memories", methods=["GET"])
    async def memories(req: Request):
        # 200 recuerdos por defecto: la app no se queda con la punta de iceberg
        q, limit = req.query_params.get("q", ""), int(req.query_params.get("limit", 200))
        # por fuente: lo que guardaste (en X, en un archivo…), sin búsqueda: es una coleta, no un recuerdo
        fuente = req.query_params.get("fuente", "")
        if fuente:
            return JSONResponse([{**_event_dict(e), "score": 0} for e in await locked(home.hippo.por_fuente)(fuente, limit)])
        if not q:   # sin búsqueda: lo último que aprendió tu mente
            recientes = (await locked(home.hippo.events)())[::-1][:limit]
            return JSONResponse([{**_event_dict(e), "score": 0} for e in recientes])
        hits = await locked(home.hippo.recall)(q, k=limit, hops=0)
        return JSONResponse([{**_event_dict(h.event), "score": round(h.score, 4)} for h in hits])

    @mcp.custom_route("/memory/{id}", methods=["GET"])
    async def memory(req: Request):
        e = await locked(home.hippo.get)(req.path_params["id"])
        return JSONResponse(_event_dict(e)) if e else JSONResponse({"error": "no existe"}, 404)

    @mcp.custom_route("/forget", methods=["POST"])
    async def forget(req: Request):
        b = await req.json()
        cert = await locked(home.olvida)(b["id"])      # si era un hecho que sustituyó a otro, el otro vuelve a valer
        bus.publish({"type": "forget", "ids": cert["forgotten"]})
        return JSONResponse(cert)

    # ── Los episodios: cómo acabó cada tarea (daimon/episodios.py). Son de cada uno: en una mente de equipo solo
    #    los toca el dueño (no están en los permisos de lector ni de colaborador). ─────────────────────────────
    @mcp.custom_route("/episodios", methods=["GET"])
    async def episodios(req: Request):
        """Las tareas que la mente recuerda (las últimas primero) y cómo le fue a cada IA; con «carpeta», las de
        ese proyecto."""
        q = req.query_params
        ambito = ambito_pedido(q.get("carpeta")) if q.get("carpeta") else None
        try:
            limite = int(q.get("limite", 100))
        except ValueError:
            limite = 100

        def leer():
            return {"episodios": home.episodios.lista(ambito, limite), "por_motor": home.episodios.por_motor(ambito)}
        return JSONResponse(await locked(leer)())

    @mcp.custom_route("/episodios", methods=["POST"])
    async def episodio(req: Request):
        """Apunta cómo acabó una tarea: lo que decidió la persona, lo que dijo la comprobación y lo que corrigió."""
        b = await req.json()
        if not isinstance(b, dict):
            return JSONResponse({"error": "hace falta la ficha de la tarea"}, 400)
        carpeta = b.get("carpeta") if isinstance(b.get("carpeta"), str) else None
        r = await locked(home.episodios.apunta)(b, ambito_pedido(carpeta))
        if r["estado"] == "rechazado":
            return JSONResponse({"error": "rechazado: hace falta la tarea, lo que se pidió y lo que decidiste o corregiste"}, 400)
        if r["estado"] in ("nuevo", "cambia"):
            bus.publish({"type": "episodio", "accion": r["estado"], "id": r["id"], "tarea": str(b.get("tarea") or b.get("id"))})
        return JSONResponse(r)

    @mcp.custom_route("/episodios/parecidos", methods=["POST"])
    async def episodios_parecidos(req: Request):
        """Las tareas de antes que se parecen a lo que se va a pedir, antes de pedirlo."""
        b = await req.json()
        carpeta = b.get("carpeta") if isinstance(b.get("carpeta"), str) else None
        tarea = b.get("tarea") if isinstance(b.get("tarea"), str) else None
        return JSONResponse({"episodios": await locked(home.episodios.parecidos)(
            str(b.get("texto") or ""), ambito_pedido(carpeta), menos=tarea)})

    # ── Los hechos: lo que vale hoy, lo que valió y lo que está por aclarar (daimon/hechos.py) ──────────
    def _hechos(carpeta: str | None, todos: bool) -> dict:
        ambito = None if todos else ambito_pedido(carpeta)
        return {"hechos": [h.a_dict() for h in home.hechos.vigentes(ambito)],
                "por_aclarar": [[a.n, c.n] for a, c in home.hechos.choques(ambito)],
                "nucleo": home.hechos.nucleo(ambito_pedido(carpeta))}

    @mcp.custom_route("/hechos", methods=["GET"])
    async def hechos(req: Request):
        """Lo que vale hoy: de ti y del proyecto de «carpeta» (o de todo, con «todos=1»), y el núcleo que
        recibiría una IA al empezar ahí."""
        q = req.query_params
        return JSONResponse(await locked(_hechos)(q.get("carpeta"), q.get("todos") in ("1", "true")))

    @mcp.custom_route("/hechos/momento", methods=["GET"])
    async def hechos_momento(req: Request):
        """Lo que la mente daba por cierto en una fecha («cuando», ISO); con «segun=mundo», lo que valía entonces."""
        q = req.query_params
        ambito = None if q.get("todos") in ("1", "true") else ambito_pedido(q.get("carpeta"))
        segun = "mundo" if q.get("segun") == "mundo" else "mente"
        hs = await locked(home.hechos.al_momento)(q.get("cuando", ""), ambito, segun)
        return JSONResponse({"hechos": [h.a_dict() for h in hs]})

    @mcp.custom_route("/hechos/{n}/historia", methods=["GET"])
    async def hechos_historia(req: Request):
        """Todo lo que ha valido en la casilla de ese hecho, del más viejo al más nuevo."""
        try:
            n = int(req.path_params["n"])
        except ValueError:
            return JSONResponse({"error": "ese hecho no existe"}, 404)
        return JSONResponse({"historia": [h.a_dict() for h in await locked(home.hechos.historia)(n)]})

    @mcp.custom_route("/hechos/{n}", methods=["POST"])
    async def hechos_mover(req: Request):
        """Lo que decide la persona sobre un hecho: «elegir» (esto es lo que vale: aclara un choque o vuelve a un
        hecho de la historia), «ambos» (no chocan: valen los dos), «fijar» (siempre presente) o «soltar»."""
        b = await req.json()
        try:
            n = int(req.path_params["n"])
        except ValueError:
            return JSONResponse({"error": "ese hecho no existe"}, 404)
        accion = b.get("accion")
        if accion == "elegir":
            r = await locked(home.hechos.elige)(n)
            if r["estado"] == "olvidado":
                return JSONResponse({"error": "ese hecho no existe o se olvidó"}, 404)
        elif accion == "ambos":
            if not await locked(home.hechos.valen_los_dos)(n):
                return JSONResponse({"error": "ese hecho no está por aclarar"}, 400)
            r = {"estado": "valen-los-dos", "hecho": n}
        elif accion in ("fijar", "soltar"):
            if not await locked(home.hechos.fija)(n, accion == "fijar"):
                return JSONResponse({"error": "solo se fija lo que vale hoy"}, 400)
            r = {"estado": "fijado" if accion == "fijar" else "suelto", "hecho": n}
        else:
            return JSONResponse({"error": "acción desconocida"}, 400)
        bus.publish({"type": "hechos", "accion": accion, "hecho": n})
        return JSONResponse(r)

    @mcp.custom_route("/ingest", methods=["POST"])
    async def ingest(req: Request):
        b = await req.json()
        added = await locked(lambda: home.ingest(collect([Path(p).expanduser() for p in b["paths"]])))()
        bus.publish({"type": "ingest", "added": added})
        return JSONResponse({"added": added, "memories": len(home.hippo)})

    @mcp.custom_route("/ingest-x", methods=["POST"])
    async def ingest_x(req: Request):
        """La mente absorbe tu X: una cosecha de FYP, guardados o búsquedas entra como recuerdos."""
        from .x import eventos_de_x
        b = await req.json()
        cosecha = b.get("cosecha")
        if isinstance(cosecha, str):
            cosecha = json.loads(Path(cosecha).read_text(encoding="utf-8"))
        eventos = eventos_de_x(cosecha or {})
        added = await locked(lambda: home.ingest(eventos))()
        bus.publish({"type": "ingest-x", "added": added})
        return JSONResponse({"added": added, "memories": len(home.hippo)})

    @mcp.custom_route("/ingest-historial", methods=["POST"])
    async def ingest_historial(req: Request):
        """Trae lo que ya saben de ti: la exportación de ChatGPT o de Claude.ai entra en la mente por tandas.

        El cerrojo se suelta entre tanda y tanda, así que la mente sigue contestando mientras absorbe un
        historial de años; cada tanda avisa por el bus («historial») de cuánto lleva."""
        from .historial import HistorialInvalido, absorbe_historial
        b = await req.json()
        ruta = b.get("ruta")
        if not isinstance(ruta, str) or not ruta.strip():
            return JSONResponse({"ok": False, "error": "Falta la ruta de la exportación."}, 400)
        try:
            r = await run_in_threadpool(lambda: absorbe_historial(
                home, ruta.strip(), respuestas=b.get("respuestas", True) is not False, lock=lock,
                al_avanzar=lambda avance: bus.publish({"type": "historial", **avance})))
        except HistorialInvalido as e:
            # el fichero no vale (no existe, no es una exportación…): es una respuesta, no un fallo de la mente
            return JSONResponse({"ok": False, "error": str(e)})
        bus.publish({"type": "ingest", "added": r["añadidos"]})
        return JSONResponse({"ok": True, **r})

    @mcp.custom_route("/rea/absorber", methods=["POST"])
    async def rea_absorber(req: Request):
        """El espejo: REA mira un programa y lo que vio entra en la memoria de la mente."""
        b = await req.json()
        ruta = b.get("ruta")
        if not isinstance(ruta, str) or not ruta.strip():
            return JSONResponse({"ok": False, "error": "falta la ruta del programa"}, status_code=400)
        try:
            evidencia = await run_in_threadpool(rea_mod.analizar, ruta.strip())
        except rea_mod.ErrorRea as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
        r = await locked(lambda: rea_mod.ingerir(home, evidencia, ruta.strip(), motivo=b.get("motivo", "")))()
        bus.publish({"type": "rea", **r})
        # El informe en texto: la ventana lo enseña con sus luces y sus sombras.
        try:
            texto = Path(r["informe"]).read_text(encoding="utf-8")
        except OSError:
            texto = ""
        return JSONResponse({"ok": True, **r, "texto": texto})

    @mcp.custom_route("/rea/recuerdos", methods=["POST"])
    async def rea_recuerdos(req: Request):
        """Lo que la mente ya sabe de un programa: los recuerdos de su informe.

        Es la puerta del «recrear»: quien va a rehacer una pieza de un programa pide aquí lo que
        de él se sabe, en vez de adivinarlo.
        """
        b = await req.json()
        ruta = b.get("ruta")
        if not isinstance(ruta, str) or not ruta.strip():
            return JSONResponse({"ok": False, "error": "falta la ruta del programa"}, status_code=400)
        fuente = rea_mod.fuente_de(ruta.strip())
        evs = await locked(home.hippo.por_fuente)(fuente, 300)
        return JSONResponse({"ok": True, "fuente": fuente, "recuerdos": [e.text for e in evs]})

    @mcp.custom_route("/rea/comparar", methods=["POST"])
    async def rea_comparar(req: Request):
        """Qué cambió entre dos versiones: se compara lo guardado (sin volver a analizar)."""
        b = await req.json()
        ruta = b.get("ruta")
        if not isinstance(ruta, str) or not ruta.strip():
            return JSONResponse({"ok": False, "error": "falta la ruta del programa"}, status_code=400)
        contra = b.get("contra") if isinstance(b.get("contra"), str) and b.get("contra").strip() else None
        try:
            texto, clave = await run_in_threadpool(rea_mod.comparar_versiones, home, ruta.strip(), contra=contra)
        except rea_mod.ErrorRea as e:
            return JSONResponse({"ok": False, "error": str(e)}, status_code=400)
        r = await locked(lambda: rea_mod.ingerir_comparacion(home, texto, clave))()
        bus.publish({"type": "rea", **r})
        return JSONResponse({"ok": True, **r, "texto": texto})

    @mcp.custom_route("/rumbo", methods=["GET"])
    async def rumbo(_: Request):
        """Para qué trabaja esta mente: los pilares y los objetivos."""
        return JSONResponse(rumbo_mod.lee(home.path))

    @mcp.custom_route("/rumbo", methods=["POST"])
    async def rumbo_post(req: Request):
        b = await req.json()
        accion = str(b.get("accion", ""))
        ahora = int(time.time() * 1000)
        if accion == "anadir_pilar":
            r = rumbo_mod.anade_pilar(home.path, str(b.get("texto", "")), ahora)
        elif accion == "anadir_objetivo":
            r = rumbo_mod.anade_objetivo(home.path, str(b.get("texto", "")), ahora, b.get("pilar"))
        elif accion == "cambiar_objetivo":
            r = rumbo_mod.cambia_objetivo(home.path, str(b.get("id", "")), str(b.get("estado", "activo")), ahora)
        elif accion == "quitar_pilar":
            r = rumbo_mod.quita_pilar(home.path, str(b.get("id", "")))
        elif accion == "quitar_objetivo":
            r = rumbo_mod.quita_objetivo(home.path, str(b.get("id", "")))
        else:
            return JSONResponse({"error": "no sé qué hacer con eso"}, 400)
        return JSONResponse(r)

    @mcp.custom_route("/sueño", methods=["POST"])
    async def sueno(req: Request):
        """La mente duerme: destila personas y escenas de lo vivido y lo guarda como tarjetas."""
        from .suenio import dormir
        informe = await locked(dormir)(home)
        bus.publish({"type": "sueño", **informe})
        return JSONResponse(informe)

    @mcp.custom_route("/repeticiones", methods=["GET"])
    async def repeticiones(_: Request):
        """Las tareas que el creador repite: candidatas a convertirse en skill.

        No crea nada: sólo dice qué se repite y cuántas veces, para que el usuario decida.
        """
        from .repeticion import propuesta
        return JSONResponse(await locked(propuesta)(home))

    @mcp.custom_route("/necesidad", methods=["GET"])
    async def necesidad(_: Request):
        """Las herramientas que el equipo echa de menos: lo que falló y se repitió.

        No fabrica nada: sólo dice qué falta, para que la Forja se lance con tu permiso.
        """
        from .necesidad import necesidad_de
        return JSONResponse(await locked(necesidad_de)(home))

    @mcp.custom_route("/taller/encargo", methods=["POST"])
    async def taller_encargo(req: Request):
        """La puerta del Taller: lo que llega de fuera espera aquí a que el creador lo apruebe.

        Guarda el encargo con su hora y su origen y avisa por el bus; NUNCA crea la tarea:
        el Taller es del creador y la decisión es suya, desde la app.
        """
        from .taller_cola import ErrPuerta, entrar
        b = await req.json()
        try:
            # En un equipo el origen lo pone la puerta, no quien llama: nadie firma por otro.
            origen = f"equipo:{_miembro(req)['nombre']}" if equipo else str(b.get("origen", "fuera"))
            x = await locked(entrar)(home, b.get("texto"), titulo=b.get("titulo"), origen=origen)
        except ErrPuerta as e:
            return JSONResponse({"error": str(e)}, 400)
        bus.publish({"type": "taller:encargo", "id": x["id"], "titulo": x["titulo"]})
        return JSONResponse(x, 201)

    @mcp.custom_route("/taller/encargo", methods=["GET"])
    async def taller_encargos(_: Request):
        """Lo que sigue esperando respuesta del creador (lo caducado ya no está)."""
        from .taller_cola import pendientes
        return JSONResponse({"encargos": await locked(pendientes)(home)})

    @mcp.custom_route("/taller/encargo/{id}", methods=["POST"])
    async def taller_encargo_respuesta(req: Request):
        """La respuesta del creador: 'aceptado' o 'rechazado'. Lo aceptado lo crea la app, no la mente."""
        from .taller_cola import ErrPuerta, recoger, responder
        b = await req.json()
        decision = str(b.get("decision", ""))
        m = _miembro(req)
        try:
            if equipo and decision == "aceptado":
                # en un equipo, aceptar es RECOGER: quién lo pone la puerta
                x = await locked(recoger)(home, req.path_params["id"], m["nombre"])
            elif equipo and m["papel"] != "dueño":
                return JSONResponse({"error": "sólo el dueño del equipo rechaza encargos"}, 403)
            else:
                x = await locked(responder)(home, req.path_params["id"], decision)
        except ErrPuerta as e:
            return JSONResponse({"error": str(e)}, 400)
        bus.publish({"type": "taller:encargo-respuesta", "id": x["id"], "estado": x["estado"]})
        return JSONResponse(x)

    @mcp.custom_route("/taller/tablero", methods=["GET"])
    async def taller_tablero(_: Request):
        """El tablero del equipo: pendiente, en marcha (y quién) y lo hecho en la semana."""
        from .taller_cola import tablero
        return JSONResponse(await locked(tablero)(home))

    @mcp.custom_route("/taller/encargo/{id}/hecho", methods=["POST"])
    async def taller_encargo_hecho(req: Request):
        """Quien recogió el encargo cuenta cómo acabó; lo hecho entra en la mente del equipo."""
        from .taller_cola import ErrPuerta, terminar
        b = await req.json()
        m = _miembro(req)
        try:
            x = await locked(terminar)(home, req.path_params["id"], m["nombre"], str(b.get("resumen", "")),
                                       dueno=m["papel"] == "dueño")
        except ErrPuerta as e:
            return JSONResponse({"error": str(e)}, 400)
        texto = f"{x['por']} terminó el encargo del equipo «{x['titulo']}»: {x['resumen']}"
        await locked(remember_event)(home, texto, "taller", f"equipo:{m['id']}" if equipo else "taller")
        bus.publish({"type": "taller:encargo-hecho", "id": x["id"], "quien": x["por"]})
        return JSONResponse(x)

    @mcp.custom_route("/equipo", methods=["POST"])
    async def equipo_aprender(req: Request):
        """Lo que la mente aprende del equipo: cada veredicto del creador es una lección."""
        from .equipo import aprender
        b = await req.json()
        b = b if isinstance(b, dict) else {}
        informe = await locked(aprender)(home, b)
        # Y lo que aprendió cada tarea pesa según cómo acabó: te la quedaste, la descartaste o lo deshiciste.
        informe["hechos"] = await locked(home.hechos.veredictos)(b.get("veredictos") or [])
        bus.publish({"type": "equipo", **informe})
        return JSONResponse(informe)

    @mcp.custom_route("/orquesta", methods=["GET"])
    async def orquesta(_: Request):
        """Qué motor gana en qué: las señales que ha aprendido la mente de cada IA."""
        return JSONResponse(home.thalamus.estadisticas())

    @mcp.custom_route("/atlas", methods=["GET"])
    async def atlas(_: Request):
        return JSONResponse(await locked(atlas_for)(home))

    # La voz de Esme (daimon/voz.py): oír PCM float32 a 16 kHz (hasta 15 min) y decir texto como WAV.
    if voz is None:
        from daimon.voz import Voz
        voz = Voz()
    voz_cerrojo = threading.Lock()

    def con_voz(fn):
        def run(*a):
            with voz_cerrojo:
                return fn(*a)
        return lambda *a: run_in_threadpool(run, *a)

    @mcp.custom_route("/voz/oir", methods=["POST"])
    async def voz_oir(req: Request):
        datos = await req.body()
        if not datos or len(datos) % 4:
            return JSONResponse({"error": "falta el audio (PCM float32 a 16 kHz)"}, 400)
        if len(datos) > 16000 * 4 * 900:   # 15 minutos de audio, no 3: no se rechaza una charla larga
            return JSONResponse({"error": "el audio pasa de 15 minutos"}, 413)
        pcm = np.frombuffer(datos, dtype="<f4")
        texto = await con_voz(voz.oir)(pcm, req.query_params.get("idioma", "es"))
        return JSONResponse({"texto": texto})

    @mcp.custom_route("/voz/decir", methods=["POST"])
    async def voz_decir(req: Request):
        texto = str((await req.json()).get("texto", "")).strip()[:20000]   # hasta 20 000 caracteres, no 4 000
        if not texto:
            return JSONResponse({"error": "no hay nada que decir"}, 400)
        return Response(await con_voz(voz.decir)(texto), media_type="audio/wav")

    # El equipo (sólo con equipo=True): alta con invitación, quién soy, quiénes somos, invitar y revocar.
    if equipo:
        from . import miembros as mb

        @mcp.custom_route("/equipo/alta", methods=["POST"])
        async def equipo_alta(req: Request):
            b = await req.json()
            try:
                x = await locked(mb.alta)(home, str(b.get("codigo", "")))
            except ErrEquipo as e:
                return JSONResponse({"error": str(e)}, 400)
            bus.publish({"type": "equipo:alta", "quien": x["miembro"]["nombre"]})
            return JSONResponse({**x, "equipo": home.config.get("equipo_nombre", "")}, 201)

        @mcp.custom_route("/equipo/yo", methods=["GET"])
        async def equipo_yo(req: Request):
            return JSONResponse({"yo": _miembro(req), "equipo": home.config.get("equipo_nombre", ""),
                                 "memories": len(home.hippo)})

        @mcp.custom_route("/equipo/miembros", methods=["GET"])
        async def equipo_miembros(req: Request):
            todo = await locked(mb.lista)(home)
            if _miembro(req)["papel"] != "dueño":   # los demás ven quién es quién, no las invitaciones
                return JSONResponse({"miembros": [{k: m[k] for k in ("id", "nombre", "papel")}
                                                  for m in todo["miembros"] if not m["revocado"]]})
            return JSONResponse(todo)

        @mcp.custom_route("/equipo/invitar", methods=["POST"])
        async def equipo_invitar(req: Request):
            b = await req.json()
            url = b.get("url") or home.config.get("equipo_url") or str(req.base_url)
            try:
                x = await locked(mb.invitar)(home, b.get("para", ""), url, b.get("papel", "colaborador"))
            except ErrEquipo as e:
                return JSONResponse({"error": str(e)}, 400)
            return JSONResponse(x, 201)

        @mcp.custom_route("/equipo/revocar", methods=["POST"])
        async def equipo_revocar(req: Request):
            b = await req.json()
            try:
                x = await locked(mb.revocar)(home, str(b.get("id", "")))
            except ErrEquipo as e:
                return JSONResponse({"error": str(e)}, 404)
            bus.publish({"type": "equipo:revocado", "quien": x["nombre"]})
            return JSONResponse(x)

    @mcp.custom_route("/events", methods=["GET"])
    async def events(_: Request):
        return StreamingResponse(bus.stream(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})

    # La Agent Card: la puerta por la que otro agente descubre qué sabe hacer Esme.
    # Es pública (no lleva datos del usuario, sólo capacidades) y pública es como se descubre.
    def agent_card_of(request: Request) -> dict:
        from daimon.agent_card import agent_card
        return agent_card(str(request.base_url).rstrip("/"))

    @mcp.custom_route("/.well-known/agent-card.json", methods=["GET"])
    async def agent_card_ruta(_: Request):
        return JSONResponse(agent_card_of(_))

    @mcp.custom_route("/.well-known/agent.json", methods=["GET"])
    async def agent_json(_: Request):
        return JSONResponse(agent_card_of(_))

    hosts = {"127.0.0.1", "localhost", *(allowed_hosts or [])}
    app = mcp.streamable_http_app(
        stateless_http=True, json_response=True, host="127.0.0.1",
        transport_security=TransportSecuritySettings(enable_dns_rebinding_protection=False))
    app.add_middleware(Guard, token=token, hosts=hosts, home=home, equipo=equipo)
    return app, bus
