"""Episodios: cómo acabó cada tarea, para que la siguiente parecida empiece sabiéndolo (daimon/episodios.py)."""
from daimon.episodios import SIM_PARECIDA, TOPE_BLOQUE, comprobacion, desenlace, en_palabras, enseña, linea, peticion
from daimon.gate import remember_event
from daimon.hechos import TU
from daimon.home import Home
from daimon.tokens import count
from tests.fakes import fake_encoder


def _home(tmp_path) -> Home:
    return Home(tmp_path / "mente", encoder=fake_encoder(256))


def _tarea(tarea: str = "k3j9x2ab", **o) -> dict:
    return {"tarea": tarea, "titulo": "Arregla el icono del instalador en Windows", "motor": "claude-code",
            "motor_nombre": "Claude", "modelo": "claude-haiku", "veredicto": "te-lo-quedaste", "recibo": "verificado",
            "prueba": "npm test", "correcciones": [], "ficheros": 2, "turnos": 3, "fin": "2026-11-10T10:00:00+00:00", **o}


def _vivos(h: Home, consulta: str) -> list[str]:
    return [x.event.id for x in h.hippo.recall(consulta, k=30, hops=0)]


# ── decirlo en palabras ───────────────────────────────────────────────────────────────────────────
def test_el_desenlace_lo_dice_la_persona_y_la_comprobacion_la_consola():
    assert desenlace({"veredicto": "te-lo-quedaste"}) == "te la quedaste"
    assert desenlace({"veredicto": "descartada"}) == "la descartaste"
    assert desenlace({"veredicto": "retirado"}) == "la aplicaste y luego la deshiciste"
    assert desenlace({"correcciones": ["no toques los tests"]}) == "la corregiste"
    assert comprobacion({"recibo": "verificado", "prueba": "npm test"}) == "Se comprobó con `npm test` y pasó."
    assert comprobacion({"recibo": "falla", "prueba": "pytest"}) == "La comprobación (`pytest`) falló."
    assert comprobacion({"recibo": "texto"}) == ""
    assert enseña({"veredicto": "descartada"}) and enseña({"correcciones": ["x"]}) and enseña({"recibo": "falla"})
    assert not enseña({"veredicto": "te-lo-quedaste", "recibo": "verificado", "correcciones": []})


def test_el_recuerdo_dice_lo_que_se_pidio_quien_lo_hizo_como_acabo_y_lo_que_le_dijiste():
    ep = _tarea(veredicto="descartada", recibo="falla", correcciones=["no toques los tests", "el icono va en build/icons"])
    assert en_palabras(ep) == ("Tarea «Arregla el icono del instalador en Windows», con Claude · claude-haiku: la descartaste. "
                               "La comprobación (`npm test`) falló. Le dijiste: «no toques los tests»; «el icono va en build/icons».")
    l = linea(ep, "de tienda")
    assert l.startswith("- 10-nov · de tienda · Claude · la descartaste: «Arregla el icono del instalador en Windows».")
    assert "Le dijiste: «no toques los tests»" in l
    assert peticion("\n\n  Arregla   el icono\nY de paso mira el instalador") == "Arregla el icono"


# ── apuntar ────────────────────────────────────────────────────────────────────────────────────────
def test_apunta_una_tarea_y_queda_como_un_recuerdo_mas(tmp_path):
    h = _home(tmp_path)
    r = h.episodios.apunta(_tarea(), "/p/tienda")
    assert r["estado"] == "nuevo"
    ep = h.episodios.get("k3j9x2ab")
    assert ep["id"] == r["id"] and ep["ambito"] == "proyecto:/p/tienda" and ep["donde"] == "tienda"
    assert ep["desenlace"] == "te la quedaste" and ep["enseña"] is False
    e = h.hippo.get(r["id"])
    assert e.kind == "tarea" and e.source == "taller:k3j9x2ab:claude-code" and e.trust == 1.0
    assert e.text.startswith("Tarea «Arregla el icono del instalador en Windows», con Claude · claude-haiku: te la quedaste.")
    assert r["id"] in _vivos(h, "arregla el icono del instalador")
    assert h.episodios.apunta(_tarea(), "/p/tienda") == {"estado": "igual", "id": r["id"]}


def test_sin_que_la_persona_haya_dicho_nada_no_hay_nada_que_recordar(tmp_path):
    h = _home(tmp_path)
    assert h.episodios.apunta(_tarea(veredicto=None), "/p/tienda") == {"estado": "rechazado"}
    assert h.episodios.apunta(_tarea(veredicto="me-lo-invento"), "/p/tienda") == {"estado": "rechazado"}
    assert h.episodios.apunta(_tarea(titulo="   "), "/p/tienda") == {"estado": "rechazado"}
    assert h.episodios.apunta({"titulo": "sin tarea", "veredicto": "descartada"}, "/p/tienda") == {"estado": "rechazado"}
    assert h.episodios.lista() == [] and len(h.hippo) == 0
    # una corrección ya es algo dicho por la persona, aunque aún no haya decidido
    r = h.episodios.apunta(_tarea(veredicto=None, correcciones=["no toques los tests"]), "/p/tienda")
    assert r["estado"] == "nuevo" and h.episodios.get("k3j9x2ab")["desenlace"] == "la corregiste"


def test_de_cada_tarea_vale_su_ultimo_desenlace(tmp_path):
    h = _home(tmp_path)
    a = h.episodios.apunta(_tarea(veredicto=None, correcciones=["no toques los tests"]), "/p/tienda")
    b = h.episodios.apunta(_tarea(correcciones=["no toques los tests"]), "/p/tienda")
    assert b["estado"] == "cambia" and b["id"] != a["id"]
    assert h.hippo.estado(a["id"]) == 2 and h.hippo.estado(b["id"]) == 0      # el de antes es historia, no olvido
    vivos = _vivos(h, "arregla el icono del instalador")
    assert b["id"] in vivos and a["id"] not in vivos
    assert [e["tarea"] for e in h.episodios.lista()] == ["k3j9x2ab"]
    # deshacer después de aplicar: otro desenlace, y sigue habiendo un solo recuerdo vivo de la tarea
    c = h.episodios.apunta(_tarea(veredicto="retirado", correcciones=["no toques los tests"]), "/p/tienda")
    assert c["estado"] == "cambia" and h.hippo.estado(b["id"]) == 2
    assert h.episodios.get("k3j9x2ab")["desenlace"] == "la aplicaste y luego la deshiciste"
    # y si vuelve a un desenlace que ya tuvo, revive aquel recuerdo en vez de duplicarlo
    d = h.episodios.apunta(_tarea(correcciones=["no toques los tests"]), "/p/tienda")
    assert d == {"estado": "cambia", "id": b["id"]} and h.hippo.estado(b["id"]) == 0 and h.hippo.estado(c["id"]) == 2


def test_lo_que_entra_pasa_por_el_sistema_inmune_y_se_recorta(tmp_path):
    h = _home(tmp_path)
    secreto = "sk-ant-" + "a1B2" * 12
    r = h.episodios.apunta(_tarea(titulo=f"Despliega con {secreto}", prueba=f"TOKEN={secreto} " + "p" * 500,
                                  correcciones=["primera", f"usa la clave {secreto} del entorno", "x" * 900, "cuarta"],
                                  veredicto="zzz", recibo="zzz", ficheros="muchos"), "/p/tienda")
    ep = h.episodios.get("k3j9x2ab")
    assert r["estado"] == "nuevo" and ep["veredicto"] is None and ep["recibo"] is None and ep["ficheros"] is None
    assert ep["correcciones"][0] == "usa la clave [SECRET_REDACTED] del entorno"      # las tres últimas, que son las que mandan
    assert ep["correcciones"][-1] == "cuarta" and len(ep["correcciones"]) == 3
    assert secreto not in h.hippo.get(r["id"]).text and secreto not in str(ep)
    assert all(len(c) <= 240 for c in ep["correcciones"]) and len(ep["prueba"]) <= 120
    # una corrección en blanco no es nada dicho
    assert h.episodios.apunta(_tarea("bbbbbbb2", veredicto=None, correcciones=["   ", ""]), "/p/tienda") == {"estado": "rechazado"}


def test_olvidar_el_recuerdo_de_una_tarea_olvida_la_tarea_y_no_vuelve(tmp_path):
    h = _home(tmp_path)
    a = h.episodios.apunta(_tarea(veredicto=None, correcciones=["el icono va en build/icons"]), "/p/tienda")
    b = h.episodios.apunta(_tarea(correcciones=["el icono va en build/icons"]), "/p/tienda")
    cert = h.olvida(b["id"])
    assert sorted(cert["forgotten"]) == sorted([a["id"], b["id"]])          # el último y los de antes: no queda texto
    assert h.hippo.texto(a["id"]) is None and h.hippo.texto(b["id"]) is None
    assert h.episodios.get("k3j9x2ab") is None and h.episodios.lista() == []
    fila = h.hippo.db.execute("SELECT titulo, correcciones, prueba, vec, olvidado FROM episodios").fetchone()
    assert fila == ("", "[]", None, None, 1)
    # la tarea cambia otra vez de estado: lo olvidado no vuelve
    assert h.episodios.apunta(_tarea(veredicto="retirado"), "/p/tienda") == {"estado": "olvidado"}
    assert h.episodios.apunta(_tarea(correcciones=["el icono va en build/icons"]), "/p/tienda") == {"estado": "olvidado"}
    assert h.episodios.parecidos("Arregla el icono del instalador en Windows", "/p/tienda") == []


# ── recordar tareas parecidas ──────────────────────────────────────────────────────────────────────
def _siembra(h: Home) -> None:
    ep = h.episodios
    ep.apunta(_tarea("aaaaaaa1", titulo="Arregla el icono del instalador en Windows"), "/p/tienda")
    ep.apunta(_tarea("aaaaaaa2", titulo="Arregla el icono del instalador en macOS", veredicto="descartada", recibo="falla",
                     motor="qwen", motor_nombre="Qwen Code", correcciones=["el icono va en build/icons, no en assets"]), "/p/tienda")
    ep.apunta(_tarea("aaaaaaa3", titulo="Arregla el icono del instalador en Linux", veredicto="descartada",
                     correcciones=["en este repo los iconos son svg"]), "/p/blog")
    ep.apunta(_tarea("aaaaaaa4", titulo="Escribe la guía de despliegue del servidor de cuentas"), "/p/tienda")


def test_las_parecidas_primero_las_de_aqui_y_las_que_ensenan(tmp_path):
    h = _home(tmp_path)
    _siembra(h)
    for i in range(80):      # mil notas no tapan una tarea parecida: se compara tarea con tarea
        remember_event(h, f"Nota {i}: el icono del instalador se revisó en la reunión número {i} y quedó pendiente", "note", "mcp", None)
    p = h.episodios.parecidos("Arregla el icono del instalador en Windows 11\n\nY de paso revisa el tamaño.", "/p/tienda")
    assert [e["tarea"] for e in p] == ["aaaaaaa2", "aaaaaaa1", "aaaaaaa3"]
    assert [e["aqui"] for e in p] == [True, True, False]
    assert all(e["parecido"] >= SIM_PARECIDA for e in p)
    # lo que no se parece no entra, por mucho que sea del mismo proyecto
    assert "aaaaaaa4" not in [e["tarea"] for e in h.episodios.parecidos("Arregla el icono del instalador", "/p/tienda", k=10)]
    assert h.episodios.parecidos("Prepara la factura trimestral de la gestoría", "/p/tienda") == []
    assert h.episodios.parecidos("", "/p/tienda") == []
    # la tarea que pregunta no se cuenta a sí misma
    assert "aaaaaaa2" not in [e["tarea"] for e in h.episodios.parecidos("Arregla el icono del instalador en macOS", "/p/tienda", menos="aaaaaaa2")]


def test_el_bloque_dice_como_acabaron_y_de_donde_son(tmp_path):
    h = _home(tmp_path)
    _siembra(h)
    b = h.episodios.bloque("Arregla el icono del instalador en Windows 11", "/p/tienda", TOPE_BLOQUE)
    lineas = b["texto"].splitlines()
    assert lineas[0].startswith("[tareas parecidas]")
    assert "Qwen Code · la descartaste" in lineas[1] and "Le dijiste: «el icono va en build/icons, no en assets»." in lineas[1]
    assert "Claude · te la quedaste" in lineas[2] and "· de " not in lineas[2]
    assert "· de blog ·" in lineas[3] and "«en este repo los iconos son svg»" in lineas[3]
    assert b["tokens"] == count(lineas[0]) + sum(count(l) for l in lineas[1:]) <= TOPE_BLOQUE
    assert [t["tarea"] for t in b["tareas"]] == ["aaaaaaa2", "aaaaaaa1", "aaaaaaa3"] and len(b["ids"]) == 3
    # con poco sitio entra lo que cabe, y sin sitio no hay bloque
    corto = h.episodios.bloque("Arregla el icono del instalador en Windows 11", "/p/tienda", 70)
    assert 0 < len(corto["ids"]) < 3 and corto["tokens"] <= 70
    assert h.episodios.bloque("Arregla el icono del instalador en Windows 11", "/p/tienda", 39)["texto"] == ""
    assert h.episodios.bloque("Prepara la factura trimestral de la gestoría", "/p/tienda", TOPE_BLOQUE) == {"texto": "", "ids": [], "tokens": 0, "tareas": []}


def test_el_contexto_trae_las_parecidas_del_mismo_presupuesto_y_sin_repetirlas(tmp_path):
    h = _home(tmp_path)
    _siembra(h)
    for i in range(60):
        remember_event(h, f"Nota {i}: el icono del instalador se revisó en la reunión número {i} y quedó pendiente de decidir", "note", "mcp", None)
    h.hechos.apunta(remember_event(h, "Aquí los iconos se generan con el script build/icons.sh", "note", "mcp", None)[0],
                    tema="iconos", ambito="/p/tienda")
    presupuesto = 1200
    nucleo, texto, usados, ids = h.hechos.contexto("Arregla el icono del instalador en Windows 11", presupuesto, "/p/tienda")
    p = nucleo["parecidas"]
    assert len(p["ids"]) == 3 and p["tokens"] <= presupuesto // 5
    assert nucleo["tokens"] > 0 and usados > 0
    # con la mitad de sitio, el bloque se encoge con él (nunca más de un quinto) y entra lo que cabe
    n6, _t6, u6, _i6 = h.hechos.contexto("Arregla el icono del instalador en Windows 11", 600, "/p/tienda")
    assert 0 < len(n6["parecidas"]["ids"]) < 3 and n6["parecidas"]["tokens"] <= 120
    assert n6["tokens"] + n6["parecidas"]["tokens"] + u6 <= 600
    assert nucleo["tokens"] + p["tokens"] + usados <= presupuesto                 # los tres salen de lo pedido
    assert not set(ids) & set(p["ids"]) and not set(nucleo["ids"]) & set(p["ids"])
    assert "Tarea «Arregla el icono" not in texto                                 # y no se paga dos veces
    # sin núcleo (el `recall` a mitad de tarea) no hay bloque: el episodio es un recuerdo más, con su apostilla
    vacio, suelto, _u, sueltos = h.hechos.contexto("Arregla el icono del instalador en Linux", presupuesto, "/p/tienda", con_nucleo=False)
    assert "parecidas" not in vacio
    blog = h.episodios.get("aaaaaaa3")["id"]
    assert blog in sueltos and "· de blog]" in suelto
    # la tarea que pregunta no se recibe a sí misma como «parecida»
    n2, _t, _u2, _i2 = h.hechos.contexto("Arregla el icono del instalador en macOS", presupuesto, "/p/tienda", tarea="aaaaaaa2")
    assert "aaaaaaa2" not in [t["tarea"] for t in n2["parecidas"]["tareas"]]
    # y si nada se parece, el núcleo no trae la llave y todo el sitio es del contexto
    n3, _t3, _u3, _i3 = h.hechos.contexto("Prepara la factura trimestral de la gestoría", presupuesto, "/p/tienda")
    assert "parecidas" not in n3


def test_cuentas_por_ia(tmp_path):
    h = _home(tmp_path)
    _siembra(h)
    cuentas = h.episodios.por_motor()
    claude = next(c for c in cuentas if c["motor"] == "claude-code")
    qwen = next(c for c in cuentas if c["motor"] == "qwen")
    assert (claude["tareas"], claude["quedadas"], claude["descartadas"], claude["corregidas"], claude["verificadas"]) == (3, 2, 1, 1, 3)
    assert (qwen["tareas"], qwen["quedadas"], qwen["descartadas"], qwen["fallaron"]) == (1, 0, 1, 1)
    solo = h.episodios.por_motor("/p/blog")
    assert [(c["motor"], c["tareas"]) for c in solo] == [("claude-code", 1)]
    assert [e["tarea"] for e in h.episodios.lista("/p/blog")] == ["aaaaaaa3"] and len(h.episodios.lista(TU)) == 0


def test_otra_lente_no_se_compara(tmp_path):
    h = _home(tmp_path)
    _siembra(h)
    h.hippo.db.execute("UPDATE episodios SET vec=? WHERE tarea='aaaaaaa1'", (b"\x00" * 16,))
    assert "aaaaaaa1" not in [e["tarea"] for e in h.episodios.parecidos("Arregla el icono del instalador en Windows", "/p/tienda", k=10)]


def test_el_pack_de_arranque_trae_las_tareas_parecidas(tmp_path):
    from daimon.sesion import pack_de_arranque
    h = _home(tmp_path)
    _siembra(h)
    pack = pack_de_arranque(h, "Arregla el icono del instalador en Windows 11", proyecto="proyecto:/p/tienda")
    assert "[tareas parecidas]" in pack and "Le dijiste: «el icono va en build/icons, no en assets»." in pack
    assert pack.count("«Arregla el icono del instalador en macOS»") == 1          # en su bloque, no también en el contexto
    assert "la mente no sabe nada de esto todavía" not in pack                    # algo sí sabe: cómo acabaron las parecidas
    assert "[tareas parecidas]" not in pack_de_arranque(h, "Prepara la factura trimestral de la gestoría", proyecto="proyecto:/p/tienda")
