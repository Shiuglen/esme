import json

import pytest
from starlette.testclient import TestClient

from daimon.home import Home
from daimon.server import create_app
from tests.fakes import fake_encoder

TOKEN = "t0k3n"
H = {"Authorization": f"Bearer {TOKEN}"}


class _VozFalsa:
    """Voz de mentira: solo para ver que el servidor no recorta lo que le llega."""

    def __init__(self):
        self.dicho = ""

    def oir(self, pcm, idioma="es"):
        return "texto oído"

    def decir(self, texto):
        self.dicho = texto
        return b"RIFF-falso"


@pytest.fixture
def ctx(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    app, bus = create_app(home, TOKEN, allowed_hosts=["testserver"])
    with TestClient(app) as c:
        yield c, bus, home


@pytest.fixture
def ctx_voz(tmp_path):
    home = Home(tmp_path, encoder=fake_encoder(32))
    voz = _VozFalsa()
    app, bus = create_app(home, TOKEN, allowed_hosts=["testserver"], voz=voz)
    with TestClient(app) as c:
        yield c, bus, home, voz


def test_sin_token_401(ctx):
    c, _, _ = ctx
    assert c.get("/health").status_code == 401
    assert c.post("/mcp", json={}).status_code == 401
    assert c.get("/events").status_code == 401


def test_origin_ajeno_403(ctx):
    c, _, _ = ctx
    assert c.get("/health", headers={**H, "Origin": "https://evil.example"}).status_code == 403
    assert c.get("/health", headers={**H, "Origin": "http://localhost:5173"}).status_code == 200


def test_remember_recall_evento(ctx):
    c, bus, _ = ctx
    rid = c.post("/remember", json={"text": "Las auditorías cuestan 79 179 y 299 dólares"}, headers=H).json()["id"]
    r = c.post("/recall", json={"query": "auditorías cuestan", "budget": 500, "who": "chat"}, headers=H).json()
    assert rid in r["ids"] and "79" in r["context"] and r["abstained"] is False
    ev = bus.history[-1]
    assert ev["type"] == "recall" and ev["who"] == "chat" and rid in ev["ids"]


def test_recall_toma_el_presupuesto_de_la_mente(ctx):
    """Sin budget explícito, la mente usa el suyo; ya no el 1500 fijo de siempre."""
    c, _, _ = ctx
    c.post("/remember", json={"text": "El informe de auditoría dura 79 páginas y pesa mucho"}, headers=H)
    r = c.post("/recall", json={"query": "informe de auditoría", "who": "chat"}, headers=H).json()
    assert r["ids"] and r["tokens"] > 0
    assert r["tokens"] <= 4000          # el presupuesto por defecto de la mente


def test_memoria_dni_y_olvido(ctx):
    c, _, _ = ctx
    rid = c.post("/remember", json={"text": "dato privado que olvidar"}, headers=H).json()["id"]
    m = c.get(f"/memory/{rid}", headers=H).json()
    assert m["text"] == "dato privado que olvidar" and m["source"] == "mcp" and m["trust"] == 1.0
    cert = c.post("/forget", json={"id": rid}, headers=H).json()
    assert cert["forgotten"] == [rid] and len(cert["sha256"]) == 64
    assert c.get(f"/memory/{rid}", headers=H).status_code == 404


def test_lo_aprendido_en_una_tarea_dice_de_donde_viene(ctx):
    """«Aprendí: …» (v1): lo escribe un motor en una tarea, no tú. Su fuente lo dice y su confianza es de IA."""
    c, _, _ = ctx
    r = c.post("/remember", json={"text": "prefieres los planes en cinco pasos", "kind": "aprendido",
                                  "fuente": "taller:k3j9x2ab:claude-code"}, headers=H).json()
    assert r["nuevo"] is True
    m = c.get(f"/memory/{r['id']}", headers=H).json()
    assert m["source"] == "taller:k3j9x2ab:claude-code" and m["kind"] == "aprendido" and m["trust"] == 0.4


def test_una_fuente_que_no_es_de_una_tarea_no_se_acepta(ctx):
    """Nadie se hace pasar por otra cosa: lo que no tiene la forma de una tarea queda como siempre («mcp»)."""
    c, _, _ = ctx
    for i, fuente in enumerate(["user", "taller:", "taller:abc", "taller:K3J9X2AB:claude", "x/../taller:k3j9x2ab:a", 7]):
        rid = c.post("/remember", json={"text": f"recuerdo con fuente rara {i}", "fuente": fuente}, headers=H).json()["id"]
        m = c.get(f"/memory/{rid}", headers=H).json()
        assert m["source"] == "mcp" and m["trust"] == 1.0, fuente


def test_la_mente_dice_si_el_recuerdo_era_nuevo(ctx):
    """Deshacer olvida el recuerdo: si ya lo sabía de antes, olvidarlo borraría algo tuyo. Por eso se dice si es nuevo."""
    c, _, _ = ctx
    primero = c.post("/remember", json={"text": "la rama buena es main"}, headers=H).json()
    otra_vez = c.post("/remember", json={"text": "La  rama buena es MAIN", "fuente": "taller:k3j9x2ab:codex"}, headers=H).json()
    assert primero["nuevo"] is True and otra_vez == {"id": primero["id"], "nuevo": False}
    assert c.get(f"/memory/{primero['id']}", headers=H).json()["source"] == "mcp"   # no se reescribe quién lo dijo
    c.post("/forget", json={"id": primero["id"]}, headers=H)
    vuelta = c.post("/remember", json={"text": "la rama buena es main"}, headers=H).json()
    assert vuelta["nuevo"] is False   # lo olvidado no vuelve a entrar


def test_busqueda_y_atlas_vacio(ctx):
    c, _, _ = ctx
    assert c.get("/atlas", headers=H).json() == {"points": [], "clusters": []}
    c.post("/remember", json={"text": "receta de arepas"}, headers=H)
    res = c.get("/memories", params={"q": "arepas", "limit": 5}, headers=H).json()
    assert res and "arepas" in res[0]["text"]


def test_ingest_usa_sistema_inmune(ctx, tmp_path, monkeypatch):
    monkeypatch.setenv("ESME_EXCLUDE_PATTERNS", r"acme-corp|project[\s_-]*omega")
    c, _, home = ctx
    d = tmp_path / "fuente"; d.mkdir()
    (d / "a.md").write_text("# Nota\n\nUna idea normal sobre Daimon.\n")
    (d / "acme-corp.md").write_text("# Secreto\n\nNo debe entrar.\n")
    n = c.post("/ingest", json={"paths": [str(d)]}, headers=H).json()["added"]
    assert n == 1 and not any("Secreto" in e.text for e in home.hippo.events())


def test_lo_que_la_mente_sabe_de_un_programa(ctx):
    """La puerta del «recrear»: lo que el espejo dejó de un programa, preguntado por su ruta."""
    from daimon import rea as rea_mod
    c, _, home = ctx
    programa = "/tmp/app/out/main"
    rea_mod.ingerir(home, {"evidence_id": "ev1", "subject": {"name": "main", "local_path": programa},
                           "normalized_result": {"summary": {"ipc": {"literal_channels": 1}}, "graph": {"nodes": []},
                                                 "semantic_graph": {"nodes": [], "unknowns": []}}},
                    programa, motivo="prueba")
    r = c.post("/rea/recuerdos", json={"ruta": programa}, headers=H).json()
    assert r["ok"] and r["fuente"].startswith("rea:")
    assert r["recuerdos"] and any("canales IPC" in t for t in r["recuerdos"])
    # un programa que la mente no conoce: vacío, pero sin error
    vacio = c.post("/rea/recuerdos", json={"ruta": "/otro/programa"}, headers=H).json()
    assert vacio["ok"] and vacio["recuerdos"] == []
    assert c.post("/rea/recuerdos", json={}, headers=H).status_code == 400


def test_comparar_dos_versiones(ctx):
    """La puerta del «qué cambió»: dos absorciones del mismo programa y la comparación."""
    from daimon import rea as rea_mod
    c, _, home = ctx
    programa = "/tmp/app/out/main"
    base = {"evidence_id": "ev1", "subject": {"name": "main", "local_path": programa},
            "normalized_result": {"summary": {"ipc": {"literal_channels": 1}}, "graph": {"nodes": [
                {"kind": "ipc-channel", "observations": [
                    {"label": "hilos:buscar", "properties": {"channel": "hilos:buscar", "mode": "handle"}, "evidence": {}}]}]},
                "semantic_graph": {"nodes": [], "unknowns": []}}}
    otro = json.loads(json.dumps(base))
    otro["normalized_result"]["graph"]["nodes"].append({"kind": "ipc-channel", "observations": [
        {"label": "canal:nuevo", "properties": {"channel": "canal:nuevo", "mode": "handle"}, "evidence": {}}]})
    rea_mod.ingerir(home, base, programa, motivo="A")
    rea_mod.ingerir(home, otro, programa, motivo="B")
    r = c.post("/rea/comparar", json={"ruta": programa}, headers=H).json()
    assert r["ok"] and "`canal:nuevo`" in r["texto"]
    assert any(e.source.startswith("rea:comparacion:") for e in home.hippo.events())
    assert c.post("/rea/comparar", json={}, headers=H).status_code == 400


def test_mcp_lista_herramientas(ctx):
    c, _, _ = ctx
    hdr = {**H, "Accept": "application/json, text/event-stream", "Content-Type": "application/json"}
    init = {"jsonrpc": "2.0", "id": 1, "method": "initialize",
            "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "test", "version": "0"}}}
    r = c.post("/mcp", json=init, headers=hdr)
    assert r.status_code == 200
    r = c.post("/mcp", json={"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}}, headers=hdr)
    names = {t["name"] for t in r.json()["result"]["tools"]}
    assert {"recall", "remember", "feedback"} <= names
    assert {"navegar", "clic_en_la_pagina", "escribir_en_la_pagina"} <= names


def test_sin_busqueda_devuelve_lo_mas_reciente(ctx):
    c, _, _ = ctx
    for t in ["primero que aprendí", "segundo que aprendí", "lo último que aprendí"]:
        c.post("/remember", json={"text": t}, headers=H)
    res = c.get("/memories", params={"limit": 2}, headers=H).json()
    assert [r["text"] for r in res] == ["lo último que aprendí", "segundo que aprendí"]


def test_memorias_traemos_muchas_por_defecto(ctx):
    c, _, _ = ctx
    for i in range(205):
        c.post("/remember", json={"text": f"recuerdo número {i}"}, headers=H)
    assert len(c.get("/memories", headers=H).json()) == 200


def test_el_historial_vivo_guarda_muchos_eventos(ctx):
    c, bus, _ = ctx
    assert bus.history.maxlen == 2000


def test_la_cola_del_lector_no_crece_sin_limite():
    """Un lector lento no puede hacer crecer al cerebro: lo que no cabe, se suelta lo viejo."""
    import asyncio

    from daimon.server import EventBus

    async def va():
        bus = EventBus(keep=10, cola=5)
        q: asyncio.Queue = asyncio.Queue(maxsize=bus.cola_max)
        bus._subs.add(q)
        for i in range(50):
            bus._encolar(q, {"n": i})
        return q

    q = asyncio.run(va())
    assert q.qsize() == 5                      # no crece: el tope manda
    assert q.get_nowait()["n"] == 45          # y se queda con lo último, que es lo que interesa


def test_el_texto_que_habla_no_se_recorta(ctx_voz):
    c, _, _, voz = ctx_voz
    largo = "palabra" * 800     # 6 400 caracteres: antes se cortaban a 4 000
    r = c.post("/voz/decir", json={"texto": largo}, headers=H)
    assert r.status_code == 200 and len(voz.dicho) == len(largo)


def test_el_audio_largo_se_acepta(ctx_voz):
    import numpy as np
    c, _, _, _ = ctx_voz
    pcm = np.zeros(16000 * 300, dtype="<f4").tobytes()   # 5 minutos: antes se rechazaba a los 3
    r = c.post("/voz/oir", content=pcm, headers={**H, "Content-Type": "application/octet-stream"})
    assert r.status_code == 200 and r.json()["texto"] == "texto oído"


# La puerta del Taller: lo que llega de fuera espera a que el creador lo apruebe.

TEXTO = "Repasa los enlaces rotos del blog y deja la lista anotada en una nota."


def test_la_puerta_guarda_y_avisa_pero_no_crea_tarea(ctx):
    c, bus, _ = ctx
    r = c.post("/taller/encargo", json={"texto": TEXTO}, headers=H)
    assert r.status_code == 201
    x = r.json()
    assert x["estado"] == "pendiente" and x["origen"] == "fuera" and x["titulo"] == TEXTO
    ev = bus.history[-1]
    assert ev["type"] == "taller:encargo" and ev["id"] == x["id"]
    # y la cola dice lo que espera:
    pend = c.get("/taller/encargo", headers=H).json()["encargos"]
    assert [y["id"] for y in pend] == [x["id"]]


def test_la_puerta_se_negara_a_un_encargo_tonto(ctx):
    c, _, _ = ctx
    r = c.post("/taller/encargo", json={"texto": "muy corto"}, headers=H)
    assert r.status_code == 400 and "detalle" in r.json()["error"]


def test_la_respuesta_del_creador_cierra_el_encargo_y_avisa(ctx):
    c, bus, _ = ctx
    x = c.post("/taller/encargo", json={"texto": TEXTO}, headers=H).json()
    r = c.post(f"/taller/encargo/{x['id']}", json={"decision": "aceptado"}, headers=H)
    assert r.json()["estado"] == "aceptado"
    assert c.get("/taller/encargo", headers=H).json()["encargos"] == []
    assert bus.history[-1]["type"] == "taller:encargo-respuesta"


def test_dos_respuestas_para_lo_mismo_no_se_dan(ctx):
    c, _, _ = ctx
    x = c.post("/taller/encargo", json={"texto": TEXTO}, headers=H).json()
    c.post(f"/taller/encargo/{x['id']}", json={"decision": "rechazado"}, headers=H)
    r = c.post(f"/taller/encargo/{x['id']}", json={"decision": "aceptado"}, headers=H)
    assert r.status_code == 400 and "ya tiene su respuesta" in r.json()["error"]


def test_un_id_de_nadie_se_dice_como_es(ctx):
    c, _, _ = ctx
    r = c.post("/taller/encargo/enc-desconocido", json={"decision": "aceptado"}, headers=H)
    assert r.status_code == 400 and "ningún encargo" in r.json()["error"]


# ── Los hechos por la puerta (daimon/hechos.py) ────────────────────────────────────────────────────────
def test_remember_con_tema_sustituye_y_olvidar_devuelve_lo_de_antes(ctx):
    c, _, home = ctx
    a = c.post("/remember", json={"text": "se instala con npm", "tema": "gestor de paquetes", "carpeta": "proyecto:/p/tienda"}, headers=H).json()
    assert a["hecho"]["estado"] == "nuevo"
    b = c.post("/remember", json={"text": "se instala con pnpm", "kind": "aprendido", "tema": "Gestor de paquetes",
                                  "carpeta": "proyecto:/p/tienda", "fuente": "taller:k3j9x2ab:claude-code"}, headers=H).json()
    assert b["hecho"]["estado"] == "por-aclarar"            # lo escribió una IA y lo de antes lo dijiste tú: no lo tumba
    r = c.post(f"/hechos/{a['hecho']['hecho']}", json={"accion": "elegir"}, headers=H).json()
    assert r["estado"] == "vale"
    d = c.post("/remember", json={"text": "se instala con bun", "tema": "gestor de paquetes", "carpeta": "proyecto:/p/tienda"}, headers=H).json()
    assert d["hecho"]["estado"] == "sustituye" and d["hecho"]["antes"] == "se instala con npm"
    vivos = c.get("/hechos", params={"carpeta": "proyecto:/p/tienda"}, headers=H).json()
    assert [h["texto"] for h in vivos["hechos"]] == ["se instala con bun"] and vivos["hechos"][0]["donde"] == "tienda"
    assert "se instala con bun" in vivos["nucleo"]["texto"]
    historia = c.get(f"/hechos/{d['hecho']['hecho']}/historia", headers=H).json()["historia"]
    assert [h["texto"] for h in historia] == ["se instala con npm", "se instala con pnpm", "se instala con bun"]
    cert = c.post("/forget", json={"id": d["id"]}, headers=H).json()             # deshacer lo último: vuelve lo que había
    assert len(cert["vuelven"]) == 1
    assert [h["texto"] for h in c.get("/hechos", params={"carpeta": "proyecto:/p/tienda"}, headers=H).json()["hechos"]] == ["se instala con npm"]


def test_recall_con_carpeta_trae_lo_que_vale_hoy_dentro_de_su_presupuesto(ctx):
    c, _, _ = ctx
    c.post("/remember", json={"text": "las pruebas van con vitest", "tema": "pruebas", "carpeta": "proyecto:/p/tienda"}, headers=H)
    c.post("/remember", json={"text": "prefiero respuestas cortas", "tema": "estilo"}, headers=H)
    c.post("/remember", json={"text": "el carrito suma mal los descuentos"}, headers=H)
    r = c.post("/recall", json={"query": "arregla el carrito", "budget": 400, "carpeta": "proyecto:/p/tienda"}, headers=H).json()
    assert "las pruebas van con vitest" in r["nucleo"]["texto"] or "las pruebas van con vitest" in r["context"]
    assert r["nucleo"]["tokens"] + r["tokens"] <= 400
    assert set(r["nucleo"]["ids"]).isdisjoint(r["ids"])                           # nada se paga dos veces
    assert "nucleo" not in c.post("/recall", json={"query": "arregla el carrito"}, headers=H).json()   # sin carpeta, como siempre


def test_fijar_y_acciones_desconocidas(ctx):
    c, _, _ = ctx
    n = c.post("/remember", json={"text": "la entrega es los jueves", "tema": "entrega"}, headers=H).json()["hecho"]["hecho"]
    assert c.post(f"/hechos/{n}", json={"accion": "fijar"}, headers=H).json() == {"estado": "fijado", "hecho": n}
    assert c.get("/hechos", params={"todos": "1"}, headers=H).json()["hechos"][0]["fijado"] is True
    assert c.post(f"/hechos/{n}", json={"accion": "romper"}, headers=H).status_code == 400
    assert c.post("/hechos/999", json={"accion": "elegir"}, headers=H).status_code == 404
    assert c.get("/hechos/momento", params={"cuando": "2020-01-01T00:00:00Z", "todos": "1"}, headers=H).json() == {"hechos": []}


def test_valen_los_dos_por_la_puerta(ctx):
    c, _, _ = ctx
    donde = {"carpeta": "proyecto:/p/tienda"}
    c.post("/remember", json={"text": "en este proyecto todo el código nuevo se despliega siempre con fly", "tema": "despliegue", **donde}, headers=H)
    r = c.post("/remember", json={"text": "en este proyecto todo el código nuevo se prueba siempre con fly", "tema": "pruebas de humo", **donde}, headers=H).json()["hecho"]
    assert r["estado"] == "por-aclarar" and r["choca_tema"] == "despliegue" and r["choca_texto"] == "en este proyecto todo el código nuevo se despliega siempre con fly"
    assert len(c.get("/hechos", params=donde, headers=H).json()["por_aclarar"]) == 1
    assert c.post(f"/hechos/{r['hecho']}", json={"accion": "ambos"}, headers=H).json() == {"estado": "valen-los-dos", "hecho": r["hecho"]}
    quedan = c.get("/hechos", params=donde, headers=H).json()
    assert quedan["por_aclarar"] == [] and len(quedan["hechos"]) == 2
    assert c.post(f"/hechos/{r['hecho']}", json={"accion": "ambos"}, headers=H).status_code == 400


def test_el_veredicto_de_la_tarea_llega_a_lo_que_aprendio(ctx):
    c, _, _ = ctx
    c.post("/remember", json={"text": "las migraciones se corren con make migra", "kind": "aprendido",
                              "fuente": "taller:k3j9x2ab:claude-code", "carpeta": "proyecto:/p/tienda"}, headers=H)
    r = c.post("/equipo", json={"veredictos": [{"tarea": "k3j9x2ab", "motor": "claude-code", "modelo": None, "exito": True}],
                                "tareas": []}, headers=H).json()
    assert r["hechos"] == 1
    (h,) = c.get("/hechos", params={"carpeta": "proyecto:/p/tienda"}, headers=H).json()["hechos"]
    assert h["veredicto"] == "te-lo-quedaste" and h["confianza"] == 0.6 and h["motor"] == "claude-code" and h["tarea"] == "k3j9x2ab"


# ── Los episodios: cómo acabó cada tarea (daimon/episodios.py) ─────────────────────────────────────
ICONO = "Arregla el icono del instalador en Windows"


def _episodio(tarea="k3j9x2ab", **o):
    return {"tarea": tarea, "titulo": ICONO, "carpeta": "proyecto:/p/tienda", "motor": "claude-code", "motor_nombre": "Claude",
            "modelo": "claude-haiku", "veredicto": "descartada", "recibo": "falla", "prueba": "npm test",
            "correcciones": ["el icono va en build/icons, no en assets"], "ficheros": 2, "turnos": 3, **o}


def test_la_tarea_parecida_recibe_como_acabo_la_de_antes(ctx):
    c, bus, _ = ctx
    r = c.post("/episodios", json=_episodio(), headers=H).json()
    assert r["estado"] == "nuevo"
    assert {k: v for k, v in bus.history[-1].items() if k in ("type", "accion", "id", "tarea")} == {"type": "episodio", "accion": "nuevo", "id": r["id"], "tarea": "k3j9x2ab"}
    assert c.post("/episodios", json=_episodio(), headers=H).json() == {"estado": "igual", "id": r["id"]}
    j = c.post("/recall", json={"query": ICONO, "carpeta": "proyecto:/p/tienda", "budget": 1000}, headers=H).json()
    p = j["parecidas"]
    assert p["ids"] == [r["id"]] and p["texto"].startswith("[tareas parecidas]")
    assert "la descartaste" in p["texto"] and "Le dijiste: «el icono va en build/icons, no en assets»." in p["texto"]
    assert p["tareas"][0]["tarea"] == "k3j9x2ab" and p["tareas"][0]["aqui"] is True
    assert r["id"] not in j["ids"] and "parecidas" not in j.get("nucleo", {})      # va en su bloque, no dos veces
    assert p["tokens"] + j["tokens"] + j.get("nucleo", {}).get("tokens", 0) <= 1000
    # sin carpeta (el recall de siempre) no hay bloque; y la propia tarea no se cuenta a sí misma
    assert "parecidas" not in c.post("/recall", json={"query": ICONO, "budget": 1000}, headers=H).json()
    assert "parecidas" not in c.post("/recall", json={"query": ICONO, "carpeta": "proyecto:/p/tienda", "tarea": "k3j9x2ab"}, headers=H).json()
    # desde otro proyecto llega diciendo de dónde es
    otro = c.post("/recall", json={"query": ICONO, "carpeta": "proyecto:/p/blog", "budget": 1000}, headers=H).json()["parecidas"]
    assert "· de tienda ·" in otro["texto"] and otro["tareas"][0]["aqui"] is False


def test_los_episodios_se_listan_se_preguntan_y_se_olvidan(ctx):
    c, _, _ = ctx
    a = c.post("/episodios", json=_episodio(), headers=H).json()
    c.post("/episodios", json=_episodio("zzzzzzz9", titulo="Escribe la guía de despliegue", carpeta="proyecto:/p/blog",
                                        veredicto="te-lo-quedaste", recibo="verificado", correcciones=[]), headers=H)
    todo = c.get("/episodios", headers=H).json()
    assert {e["tarea"] for e in todo["episodios"]} == {"k3j9x2ab", "zzzzzzz9"}
    assert todo["por_motor"][0]["tareas"] == 2 and todo["por_motor"][0]["quedadas"] == 1 and todo["por_motor"][0]["descartadas"] == 1
    tienda = c.get("/episodios", params={"carpeta": "proyecto:/p/tienda"}, headers=H).json()
    assert [e["tarea"] for e in tienda["episodios"]] == ["k3j9x2ab"] and tienda["por_motor"][0]["tareas"] == 1
    antes = c.post("/episodios/parecidos", json={"texto": ICONO, "carpeta": "proyecto:/p/tienda"}, headers=H).json()["episodios"]
    assert [e["tarea"] for e in antes] == ["k3j9x2ab"] and antes[0]["desenlace"] == "la descartaste"
    # lo que no trae nada dicho por la persona no entra
    assert c.post("/episodios", json=_episodio("yyyyyyy8", veredicto=None, correcciones=[]), headers=H).status_code == 400
    assert c.post("/episodios", json=["no", "es", "una", "ficha"], headers=H).status_code == 400
    # olvidar su recuerdo olvida la tarea: ni se lista ni vuelve a apuntarse
    assert a["id"] in c.post("/forget", json={"id": a["id"]}, headers=H).json()["forgotten"]
    assert [e["tarea"] for e in c.get("/episodios", headers=H).json()["episodios"]] == ["zzzzzzz9"]
    assert c.post("/episodios", json=_episodio(veredicto="retirado"), headers=H).json() == {"estado": "olvidado"}
    assert c.post("/episodios/parecidos", json={"texto": ICONO}, headers=H).json()["episodios"] == []


def test_remember_acepta_hasta_cuando_vale(ctx):
    c, _bus, home = ctx
    r = c.post("/remember", json={"text": "El CI va sin minutos", "vence": "2999-11-30"}, headers=H).json()
    assert r["hecho"]["vence"].startswith("2999-11-30") or r["hecho"]["vence"].startswith("2999-12-01")
    # dicho con fecha en la frase: también caduca, aunque sea un apunte
    r2 = c.post("/remember", json={"text": "Hasta el 31 de diciembre de 2999 la API va en beta"}, headers=H).json()
    assert r2["hecho"]["vence"][:4] in ("2999", "3000")
    assert {x["id"] for x in c.get("/hechos", headers=H).json()["hechos"]} >= {r["id"], r2["id"]}
