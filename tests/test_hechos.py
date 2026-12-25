"""Hechos con tiempo: lo que vale hoy, lo que valió y por qué cambió (daimon/hechos.py)."""
from datetime import datetime, timedelta, timezone

from daimon.gate import remember_event
from daimon.hechos import TU, Hechos, ambito_de, clave_tema, de_tarea, nombre_ambito
from daimon.home import Home
from daimon.immune import TRUST
from tests.fakes import fake_encoder


def _home(tmp_path) -> Home:
    return Home(tmp_path / "mente", encoder=fake_encoder(64))


def _guarda(h: Home, texto: str, fuente: str = "mcp", confianza: float | None = None) -> str:
    return remember_event(h, texto, "note", fuente, confianza)[0]


def _ids(h: Home, consulta: str) -> list[str]:
    return [x.event.id for x in h.hippo.recall(consulta, k=20, hops=0)]


def test_casilla_y_ambito_se_normalizan():
    assert clave_tema("  Gestor de Paquetes ") == clave_tema("gestor  de paquetes") == "gestor de paquetes"
    assert clave_tema("Política de señales") == "politica de senales"
    assert ambito_de(None) == ambito_de("") == TU
    assert ambito_de("/home/ana/tienda/") == ambito_de("proyecto:/home/ana/tienda") == "proyecto:/home/ana/tienda"
    assert ambito_de("C:\\Users\\ana\\tienda") == "proyecto:C:/Users/ana/tienda"
    assert nombre_ambito("proyecto:/home/ana/tienda") == "tienda" and nombre_ambito(TU) == "ti"
    assert de_tarea("taller:k3j9x2ab:claude-code") == ("k3j9x2ab", "claude-code")
    assert de_tarea("mcp") == (None, None)


def test_lo_nuevo_sustituye_y_lo_viejo_queda_en_la_historia(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = _guarda(h, "En este proyecto se instala con npm")
    assert hs.apunta(a, tema="gestor de paquetes", ambito="/p/tienda")["estado"] == "nuevo"
    b = _guarda(h, "En este proyecto se instala con pnpm")
    r = hs.apunta(b, tema="Gestor de paquetes", ambito="/p/tienda")
    assert r["estado"] == "sustituye" and r["antes"] == "En este proyecto se instala con npm"

    vivos = hs.vigentes("/p/tienda")
    assert [x.texto for x in vivos] == ["En este proyecto se instala con pnpm"]
    # el viejo ya no sale al recordar, pero su texto sigue en la historia, con su fecha de cierre y quién lo sustituyó
    assert a not in _ids(h, "se instala con npm") and b in _ids(h, "se instala con pnpm")
    historia = hs.historia(tema="gestor de paquetes", ambito="/p/tienda")
    assert [x.texto for x in historia] == ["En este proyecto se instala con npm", "En este proyecto se instala con pnpm"]
    assert historia[0].hasta and historia[0].sustituido_por == historia[1].n and historia[1].vigente


def test_cada_proyecto_tiene_su_casilla(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "Aquí se usa npm"), tema="gestor de paquetes", ambito="/p/uno")
    r = hs.apunta(_guarda(h, "Aquí se usa pnpm"), tema="gestor de paquetes", ambito="/p/dos")
    assert r["estado"] == "nuevo"
    assert [x.texto for x in hs.vigentes("/p/uno")] == ["Aquí se usa npm"]
    assert [x.texto for x in hs.vigentes("/p/dos")] == ["Aquí se usa pnpm"]


def test_lo_tuyo_vale_en_todos_los_proyectos(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "Prefiero las respuestas cortas"), tema="estilo de respuesta")
    hs.apunta(_guarda(h, "Las pruebas van con vitest"), tema="pruebas", ambito="/p/uno")
    assert {x.texto for x in hs.vigentes("/p/uno")} == {"Prefiero las respuestas cortas", "Las pruebas van con vitest"}
    assert [x.texto for x in hs.vigentes("/p/otro")] == ["Prefiero las respuestas cortas"]


def test_repetir_lo_mismo_lo_confirma_sin_duplicar(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = _guarda(h, "El despliegue es los viernes")
    hs.apunta(a, tema="despliegue")
    r = hs.apunta(_guarda(h, "el  despliegue es los VIERNES"), tema="despliegue")
    assert r["estado"] == "confirmado"
    (uno,) = hs.vigentes()
    assert uno.confirmaciones == 1


def test_una_ia_no_tumba_lo_que_dijiste_tu(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "Nunca se despliega en viernes"), tema="despliegue", confianza=TRUST["user"])
    b = _guarda(h, "Se despliega cualquier día", "taller:k3j9x2ab:qwen", TRUST["ai"])
    r = hs.apunta(b, tema="despliegue", fuente="taller:k3j9x2ab:qwen", confianza=TRUST["ai"])
    assert r["estado"] == "por-aclarar"
    assert len(hs.vigentes()) == 2 and len(hs.choques()) == 1
    # y al revés sí: lo tuyo sustituye lo que escribió una IA
    hs2 = Hechos(_home(tmp_path / "b"))
    hb = hs2.home
    hs2.apunta(_guarda(hb, "Se usa tabulador", "taller:k3j9x2ab:qwen", TRUST["ai"]), tema="sangrado",
               fuente="taller:k3j9x2ab:qwen", confianza=TRUST["ai"])
    assert hs2.apunta(_guarda(hb, "Se usan dos espacios"), tema="sangrado")["estado"] == "sustituye"


def test_sin_casilla_lo_muy_parecido_queda_por_aclarar_y_no_se_funde(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con npm"))
    r = hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con pnpm"))
    assert r["estado"] == "por-aclarar"
    assert len(hs.vigentes()) == 2                                  # los dos siguen: nadie adivina
    assert hs.apunta(_guarda(h, "La abuela hace arepas los domingos"))["estado"] == "nuevo"


def test_elegir_aclara_el_choque(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con npm"))["hecho"]
    b = hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con pnpm"))["hecho"]
    r = hs.elige(a)
    assert r == {"estado": "vale", "hecho": a, "retirados": [b]}
    assert [x.n for x in hs.vigentes()] == [a] and hs.choques() == []
    assert hs.get(b).sustituido_por == a


def test_elegir_un_hecho_de_la_historia_lo_devuelve(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = _guarda(h, "El servidor de pruebas es el azul")
    na = hs.apunta(a, tema="servidor de pruebas")["hecho"]
    b = _guarda(h, "El servidor de pruebas es el verde")
    hs.apunta(b, tema="servidor de pruebas")
    r = hs.elige(na)
    assert r["estado"] == "vale"
    assert [x.texto for x in hs.vigentes()] == ["El servidor de pruebas es el azul"]
    assert a in _ids(h, "servidor de pruebas azul") and b not in _ids(h, "servidor de pruebas verde")
    assert len(hs.historia(tema="servidor de pruebas")) == 3          # azul, verde, azul otra vez: la historia no se reescribe


def test_olvidar_lo_nuevo_devuelve_lo_que_habia(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = _guarda(h, "La rama principal es main")
    hs.apunta(a, tema="rama principal", ambito="/p/uno")
    b = _guarda(h, "La rama principal es trunk", "taller:k3j9x2ab:claude", TRUST["user"])
    assert hs.apunta(b, tema="rama principal", ambito="/p/uno")["estado"] == "sustituye"
    cert = h.hippo.forget(b)
    vuelven = hs.al_olvidar(cert["forgotten"])
    h.reindexa()
    assert len(vuelven) == 1
    assert [x.texto for x in hs.vigentes("/p/uno")] == ["La rama principal es main"]
    assert a in _ids(h, "rama principal main")
    assert [x.texto for x in hs.historia(tema="rama principal", ambito="/p/uno")] == ["La rama principal es main"]


def test_lo_olvidado_no_vuelve_como_hecho(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    a = _guarda(h, "Dato que no quiero aquí")
    hs.apunta(a, tema="dato")
    hs.al_olvidar(h.hippo.forget(a)["forgotten"])
    assert hs.vigentes() == []
    assert hs.apunta(a, tema="dato")["estado"] == "olvidado"
    assert hs.apunta("nunca-existio", tema="dato")["estado"] == "olvidado"


def test_el_veredicto_de_la_tarea_pesa_en_lo_que_aprendio(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    fuente = "taller:k3j9x2ab:claude-code"
    a = _guarda(h, "Las migraciones se corren con make migra", fuente, TRUST["ai"])
    hs.apunta(a, tema="migraciones", ambito="/p/uno", fuente=fuente, confianza=TRUST["ai"])
    assert hs.veredictos([{"tarea": "k3j9x2ab", "exito": True}]) == 1
    (x,) = hs.vigentes("/p/uno")
    assert x.veredicto == "te-lo-quedaste" and x.confianza == TRUST["ai_verified"]
    assert h.hippo.get(a).trust == TRUST["ai_verified"]
    assert hs.veredictos([{"tarea": "k3j9x2ab", "exito": True}]) == 0          # repetir no cambia nada
    # deshacer lo aplicado retira el veredicto: vuelve a pesar como algo dicho por una IA sin comprobar
    assert hs.veredictos([{"tarea": "k3j9x2ab", "exito": True}, {"tarea": "k3j9x2ab", "exito": False, "retirado": True}]) == 1
    (x,) = hs.vigentes("/p/uno")
    assert x.veredicto is None and x.confianza == TRUST["ai"]
    assert hs.veredictos([{"tarea": "k3j9x2ab", "exito": False}]) == 1
    assert hs.vigentes("/p/uno")[0].veredicto == "descartada" and hs.vigentes("/p/uno")[0].confianza < TRUST["ai"]


def test_lo_que_sabia_la_mente_en_una_fecha(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "El plan era lanzar en octubre"), tema="fecha de lanzamiento")
    hs.apunta(_guarda(h, "El plan es lanzar en diciembre"), tema="fecha de lanzamiento")
    viejo, nuevo = hs.historia(tema="fecha de lanzamiento")
    # se mueve el reloj de lo apuntado: el viejo se supo hace 30 días y se dejó de creer hace 10
    hace = lambda d: (datetime.now(timezone.utc) - timedelta(days=d)).isoformat()
    hs.db.execute("UPDATE hechos SET apuntado=?, desde=?, caducado=?, hasta=? WHERE n=?", (hace(30), hace(30), hace(10), hace(10), viejo.n))
    hs.db.execute("UPDATE hechos SET apuntado=?, desde=? WHERE n=?", (hace(10), hace(10), nuevo.n))
    hs.db.commit()
    assert [x.texto for x in hs.al_momento(hace(20))] == ["El plan era lanzar en octubre"]
    assert [x.texto for x in hs.al_momento(hace(1))] == ["El plan es lanzar en diciembre"]
    assert hs.al_momento(hace(60)) == [] and hs.al_momento("no es una fecha") == []


def test_el_nucleo_dice_lo_que_vale_y_cabe_en_su_presupuesto(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    assert hs.nucleo("/p/uno") == {"texto": "", "ids": [], "tokens": 0, "hechos": 0}
    hs.apunta(_guarda(h, "Prefiero respuestas cortas y en español"), tema="estilo")
    hs.apunta(_guarda(h, "Se instala con npm"), tema="gestor de paquetes", ambito="/p/uno")
    hs.apunta(_guarda(h, "Se instala con pnpm"), tema="gestor de paquetes", ambito="/p/uno")
    hs.apunta(_guarda(h, "Las pruebas de otro sitio van con jest"), tema="pruebas", ambito="/p/otro")
    n = hs.nucleo("/p/uno")
    assert "Se instala con pnpm" in n["texto"] and "Prefiero respuestas cortas" in n["texto"]
    assert "con npm" not in n["texto"] and "jest" not in n["texto"]          # ni lo sustituido ni lo de otro proyecto
    assert "De ti:" in n["texto"] and "De uno:" in n["texto"] and n["hechos"] == 2 and len(n["ids"]) == 2
    for i in range(40):
        hs.apunta(_guarda(h, f"Regla número {i} del proyecto sobre el asunto {i} con bastante texto de relleno"), tema=f"regla {i}", ambito="/p/uno")
    corto = hs.nucleo("/p/uno", presupuesto=120)
    assert 0 < corto["tokens"] <= 120 and corto["hechos"] < 42


def test_el_nucleo_pone_primero_lo_fijado_y_lo_que_te_quedaste(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    f1, f2 = "taller:aaaaaa11:qwen", "taller:bbbbbb22:qwen"
    hs.apunta(_guarda(h, "Lección de una tarea descartada", f1, TRUST["ai"]), tema="uno", fuente=f1, confianza=TRUST["ai"])
    hs.apunta(_guarda(h, "Lección de una tarea que te quedaste", f2, TRUST["ai"]), tema="dos", fuente=f2, confianza=TRUST["ai"])
    fijo = hs.apunta(_guarda(h, "Regla fijada por ti", f1, TRUST["ai"]), tema="tres", fuente="taller:cccccc33:qwen", confianza=TRUST["ai"])["hecho"]
    hs.veredictos([{"tarea": "aaaaaa11", "exito": False}, {"tarea": "bbbbbb22", "exito": True}])
    assert hs.fija(fijo) is True
    t = hs.nucleo()["texto"]
    assert t.index("Regla fijada por ti") < t.index("Lección de una tarea que te quedaste") < t.index("Lección de una tarea descartada")
    assert "(te lo quedaste)" in t


def test_el_nucleo_avisa_de_lo_que_esta_por_aclarar(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con npm"))
    hs.apunta(_guarda(h, "En este proyecto siempre se instala todo con pnpm"))
    n = hs.nucleo()
    assert n["por_aclarar"] == 1 and "Por aclarar" in n["texto"] and "pnpm" in n["texto"]


def test_los_hechos_sobreviven_al_reinicio(tmp_path):
    h = _home(tmp_path)
    Hechos(h).apunta(_guarda(h, "El puerto es el 8790"), tema="puerto")
    h.hippo.db.close()
    h2 = _home(tmp_path)
    assert [x.texto for x in Hechos(h2).vigentes()] == ["El puerto es el 8790"]


# ── Dónde vale un hecho: el proyecto es el repositorio, no la carpeta de cada copia ────────────────
def _repo(carpeta, remoto=None):
    (carpeta / ".git").mkdir(parents=True)
    cfg = "[core]\n\tbare = false\n"
    if remoto:
        cfg += f'[remote "origin"]\n\turl = {remoto}\n\tfetch = +refs/heads/*:refs/remotes/origin/*\n'
    (carpeta / ".git" / "config").write_text(cfg)
    return carpeta


def test_el_remoto_da_el_nombre_del_proyecto_sin_credenciales():
    from daimon.hechos import repo_de
    for url in ("https://github.com/Ana/Tienda.git", "git@github.com:Ana/Tienda.git", "ssh://git@github.com/Ana/Tienda",
                "https://ana:ghp_noDeberiaVerse123456789012@github.com/Ana/Tienda.git", "https://github.com/Ana/Tienda/"):
        assert repo_de(url) == "github.com/ana/tienda", url
    assert repo_de("https://gitlab.ejemplo.com:8443/grupo/sub/cosa.git") == "gitlab.ejemplo.com/grupo/sub/cosa"
    assert repo_de("") is None and repo_de("/ruta/local/repo") is None and repo_de(None) is None


def test_el_ambito_de_una_carpeta_es_su_repositorio(tmp_path, monkeypatch):
    from daimon.hechos import resuelve_ambito
    monkeypatch.setenv("ESME_APP_DATA", str(tmp_path / "datos"))
    con = _repo(tmp_path / "tienda", "https://ana:secreto@github.com/Ana/Tienda.git")
    (con / "app" / "src").mkdir(parents=True)
    assert resuelve_ambito(str(con)) == resuelve_ambito(str(con / "app" / "src")) == "repo:github.com/ana/tienda"
    sin = _repo(tmp_path / "local")
    (sin / "docs").mkdir()
    assert resuelve_ambito(str(sin / "docs")) == f"proyecto:{sin}"                # sin remoto: la raíz del repositorio
    suelta = tmp_path / "suelta"
    suelta.mkdir()
    assert resuelve_ambito(str(suelta)) == f"proyecto:{suelta}"
    assert resuelve_ambito(None) == resuelve_ambito("") == TU
    assert resuelve_ambito("repo:github.com/ana/tienda") == "repo:github.com/ana/tienda"
    # un worktree (su .git es un fichero) es el mismo proyecto que su repositorio
    wt = tmp_path / "arbol"
    wt.mkdir()
    gd = con / ".git" / "worktrees" / "arbol"
    gd.mkdir(parents=True)
    (gd / "commondir").write_text("../..\n")
    (wt / ".git").write_text(f"gitdir: {gd}\n")
    assert resuelve_ambito(str(wt)) == "repo:github.com/ana/tienda"


def test_la_copia_de_una_tarea_cuenta_como_su_carpeta_de_verdad(tmp_path, monkeypatch):
    import json as _json

    from daimon.hechos import resuelve_ambito
    datos = tmp_path / "datos"
    (datos / "taller").mkdir(parents=True)
    monkeypatch.setenv("ESME_APP_DATA", str(datos))
    real, copia = tmp_path / "mis-notas", tmp_path / "copias" / "k3j9x2ab"
    real.mkdir()
    (copia / "sub").mkdir(parents=True)
    (datos / "taller" / "tareas.json").write_text(_json.dumps({"version": 3, "tareas": [
        {"id": "k3j9x2ab", "carpeta": str(real), "copia": {"ruta": str(copia)}},
        {"id": "zzzzzz99", "carpeta": None, "copia": {"ruta": str(tmp_path / "copias" / "zzzzzz99")}}]}))
    assert resuelve_ambito(str(copia / "sub")) == f"proyecto:{real}"
    (tmp_path / "copias" / "zzzzzz99").mkdir()
    assert resuelve_ambito(str(tmp_path / "copias" / "zzzzzz99")) == TU         # una tarea sin carpeta: vale sobre ti


def test_lo_de_la_carpeta_de_arriba_vale_en_la_de_abajo(tmp_path):
    h = _home(tmp_path)
    hs = Hechos(h)
    hs.apunta(_guarda(h, "Todo el monorepo usa pnpm"), tema="gestor de paquetes", ambito="/p/mono")
    hs.apunta(_guarda(h, "Este paquete se prueba con vitest"), tema="pruebas", ambito="/p/mono/web")
    assert {x.texto for x in hs.vigentes("/p/mono/web")} == {"Todo el monorepo usa pnpm", "Este paquete se prueba con vitest"}
    assert [x.texto for x in hs.vigentes("/p/mono")] == ["Todo el monorepo usa pnpm"]
    assert hs.vigentes("/p/monolito") == []                                       # un nombre parecido no es un antepasado


# ── Por la puerta: remember con tema, y lo que escribe una IA entra con la confianza de una IA ──────
def test_recuerda_con_tema_apunta_el_hecho_y_dice_que_sustituyo(tmp_path, monkeypatch):
    monkeypatch.setenv("ESME_EXCLUDE_PATTERNS", r"acme-corp|project[\s_-]*omega")
    from daimon.gate import _en_palabras, recuerda
    h = _home(tmp_path)
    a = recuerda(h, "La rama principal es main", tema="rama principal")
    assert a["nuevo"] is True and a["hecho"]["estado"] == "nuevo"
    b = recuerda(h, "La rama principal es trunk", tema="rama principal")
    assert b["hecho"]["estado"] == "sustituye" and b["hecho"]["antes"] == "La rama principal es main"
    assert "sustituye" in _en_palabras(b) and "La rama principal es main" in _en_palabras(b)
    assert "hecho" not in recuerda(h, "un apunte suelto sin más")                 # una nota no es un hecho
    assert recuerda(h, "prefiero el modo oscuro", kind="preferencia")["hecho"]["estado"] == "nuevo"
    assert recuerda(h, "notas de ProjectOmega", tema="x")["id"].startswith("rechazado")


def test_la_casilla_tambien_pasa_por_el_sistema_inmune(tmp_path):
    from daimon.gate import recuerda
    h = _home(tmp_path)
    recuerda(h, "El servicio de pagos va por la pasarela nueva", tema="token=sk-ant-api03-ABCDEFGHIJKLMNOP pagos")
    (x,) = h.hechos.vigentes()
    assert "ABCDEFGHIJKLMNOP" not in (x.tema_dicho or "") and "abcdefghijklmnop" not in (x.tema or "")


def test_por_mcp_una_ia_no_sustituye_lo_que_dijiste_tu(tmp_path):
    import asyncio

    from daimon.gate import build_server, recuerda
    h = _home(tmp_path)
    recuerda(h, "Nunca se despliega en viernes", tema="despliegue")                  # lo dijiste tú
    mcp = build_server(h)
    out = asyncio.run(mcp.call_tool("remember", {"text": "Se despliega cualquier día", "tema": "despliegue"}))
    assert "por aclarar" in str(out)
    assert {x.texto for x in h.hechos.vigentes()} == {"Nunca se despliega en viernes", "Se despliega cualquier día"}
    (ia,) = [x for x in h.hechos.vigentes() if x.texto.startswith("Se despliega")]
    assert ia.confianza == TRUST["ai"] and h.hippo.get(ia.evento).trust == TRUST["ai"]


def test_el_pack_de_arranque_trae_lo_que_vale_hoy(tmp_path):
    from daimon.gate import recuerda
    from daimon.sesion import pack_de_arranque
    h = _home(tmp_path)
    recuerda(h, "Aquí se instala con npm", tema="gestor de paquetes", carpeta="proyecto:/p/tienda")
    recuerda(h, "Aquí se instala con pnpm", tema="gestor de paquetes", carpeta="proyecto:/p/tienda")
    recuerda(h, "En el otro proyecto se usa yarn", tema="gestor de paquetes", carpeta="proyecto:/p/otro")
    pack = pack_de_arranque(h, "arregla el botón de pagar", proyecto="proyecto:/p/tienda")
    assert "[lo que sé hoy]" in pack and "Aquí se instala con pnpm" in pack
    assert "con npm" not in pack                                                  # lo sustituido no vuelve
    assert pack.count("Aquí se instala con pnpm") == 1                            # ni en el núcleo y en el contexto a la vez
    # lo de otro proyecto puede servir, pero llega diciendo de dónde es: nunca como si valiera aquí
    assert "· de otro] En el otro proyecto se usa yarn" in pack
    assert "[lo que sé hoy]" not in pack_de_arranque(_home(tmp_path / "vacia"), "lo que sea")


def test_lo_olvidado_no_vuelve_aunque_olviden_despues_a_quien_lo_sustituyo(tmp_path):
    """Defensa del olvido certificado: aunque alguien olvidara el viejo sin avisar a los hechos, no reaparece vacío."""
    h = _home(tmp_path)
    hs = h.hechos
    a = _guarda(h, "La clave de pruebas era azul")
    hs.apunta(a, tema="clave de pruebas")
    b = _guarda(h, "La clave de pruebas es verde")
    assert hs.apunta(b, tema="clave de pruebas")["estado"] == "sustituye"
    h.hippo.forget(a)                               # olvidado por abajo, sin pasar por home.olvida
    assert h.olvida(b)["vuelven"] == []
    assert hs.vigentes() == [] and h.hippo.texto(a) is None
    assert "clave de pruebas" not in hs.nucleo()["texto"]


def test_el_nucleo_sale_del_mismo_presupuesto_y_no_se_suma(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    for i in range(12):
        hs.apunta(_guarda(h, f"Regla {i} del proyecto: el despliegue número {i} pasa por la cola con revisión"), tema=f"regla {i}", ambito="/p/uno")
    for i in range(60):
        _guarda(h, f"Nota {i} del despliegue: la cola tardó {i} minutos y la revisión del despliegue fue larga y con detalle")
    presupuesto = 400
    nucleo, _texto, usados, ids = hs.contexto("cómo va el despliegue por la cola", presupuesto, "/p/uno")
    assert nucleo["tokens"] > 0 and usados > 0
    assert nucleo["tokens"] <= presupuesto // 4                       # nunca más de un cuarto
    assert nucleo["tokens"] + usados <= presupuesto                  # y entre los dos no pasan de lo pedido
    assert not set(ids) & set(nucleo["ids"])
    # sin núcleo (lo que pide el `recall` del MCP a mitad de tarea), todo el presupuesto es del contexto
    vacio, _t, solo, _i = hs.contexto("cómo va el despliegue por la cola", presupuesto, "/p/uno", con_nucleo=False)
    assert vacio["tokens"] == 0 and usados < solo <= presupuesto


def test_la_misma_casilla_con_otro_nombre_queda_por_aclarar_y_dice_con_que_choca(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "En este proyecto se instala con npm"), tema="gestor de paquetes", ambito="/p/uno")
    b = _guarda(h, "En este proyecto se instala con pnpm", "taller:k3j9x2ab:claude", TRUST["ai"])
    r = hs.apunta(b, tema="package manager", ambito="/p/uno", confianza=TRUST["ai"])
    assert r["estado"] == "por-aclarar" and r["choca_tema"] == "gestor de paquetes"
    assert r["choca_texto"] == "En este proyecto se instala con npm"
    assert len(hs.vigentes("/p/uno")) == 2 and len(hs.choques("/p/uno")) == 1          # nada se funde solo
    # otra casilla y otra frase: no choca con nada
    assert hs.apunta(_guarda(h, "La rama principal es main"), tema="rama principal", ambito="/p/uno")["estado"] == "nuevo"
    # y en otro proyecto, la misma frase no choca con lo de este
    assert hs.apunta(b, tema="package manager", ambito="/p/dos")["estado"] == "nuevo"


def test_quien_escribio_corrige_el_tema_y_entonces_sustituye(tmp_path):
    from daimon.gate import _en_palabras, recuerda
    h = _home(tmp_path)
    recuerda(h, "En este proyecto se instala con npm", tema="gestor de paquetes", carpeta="proyecto:/p/uno", trust=TRUST["ai"])
    r = recuerda(h, "En este proyecto se instala con pnpm", tema="package manager", carpeta="proyecto:/p/uno", trust=TRUST["ai"])
    aviso = _en_palabras(r)
    assert "tema «gestor de paquetes»" in aviso and "se instala con npm" in aviso        # se le dice con qué y bajo qué tema
    r2 = recuerda(h, "En este proyecto se instala con pnpm", tema="gestor de paquetes", carpeta="proyecto:/p/uno", trust=TRUST["ai"])
    assert r2["hecho"]["estado"] == "sustituye" and r2["hecho"]["antes"] == "En este proyecto se instala con npm"
    assert r2["hecho"]["hecho"] == r["hecho"]["hecho"]                                   # se muda de casilla: no se duplica
    assert [x.texto for x in h.hechos.vigentes("/p/uno")] == ["En este proyecto se instala con pnpm"]
    assert h.hechos.choques("/p/uno") == []


def test_elegir_entre_dos_nombres_de_casilla_ensena_que_son_la_misma(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "En este proyecto se instala con npm"), tema="gestor de paquetes", ambito="/p/uno")
    r = hs.apunta(_guarda(h, "En este proyecto se instala con pnpm"), tema="package manager", ambito="/p/uno")
    assert hs.elige(r["hecho"])["estado"] == "vale"
    assert [x.texto for x in hs.vigentes("/p/uno")] == ["En este proyecto se instala con pnpm"]
    # desde ahora los dos nombres son una casilla, aquí y en cualquier proyecto: el siguiente cambio sustituye solo
    r2 = hs.apunta(_guarda(h, "Aquí ahora va todo con bun"), tema="Gestor de paquetes", ambito="/p/uno")
    assert r2["estado"] == "sustituye" and r2["tema"] == "package manager"
    hs.apunta(_guarda(h, "En el otro se usa yarn"), tema="package manager", ambito="/p/dos")
    assert hs.apunta(_guarda(h, "En el otro se usa deno"), tema="gestor de paquetes", ambito="/p/dos")["estado"] == "sustituye"


def test_elegir_uno_sin_casilla_le_da_la_del_que_retira(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "En este proyecto se instala con npm"), tema="gestor de paquetes", ambito="/p/uno")
    r = hs.apunta(_guarda(h, "En este proyecto se instala con pnpm"), ambito="/p/uno")
    assert r["estado"] == "por-aclarar"
    hs.elige(r["hecho"])
    (vale,) = hs.vigentes("/p/uno")
    assert vale.texto == "En este proyecto se instala con pnpm" and vale.tema == "gestor de paquetes"
    assert hs.apunta(_guarda(h, "Aquí ahora va todo con bun"), tema="gestor de paquetes", ambito="/p/uno")["estado"] == "sustituye"


def test_valen_los_dos_quita_el_aviso_y_no_retira_nada(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "En este proyecto se despliega con fly"), tema="despliegue", ambito="/p/uno")
    r = hs.apunta(_guarda(h, "En este proyecto se prueba con fly"), tema="pruebas de humo", ambito="/p/uno")
    assert r["estado"] == "por-aclarar" and "Por aclarar" in hs.nucleo("/p/uno")["texto"]
    assert hs.valen_los_dos(r["hecho"]) is True
    assert len(hs.vigentes("/p/uno")) == 2 and hs.choques("/p/uno") == []
    assert "Por aclarar" not in hs.nucleo("/p/uno")["texto"]
    assert hs.valen_los_dos(r["hecho"]) is False                       # ya no hay nada que aclarar
    # y decir que valen los dos no enseña ningún alias: cada casilla sigue siendo la suya
    assert hs.apunta(_guarda(h, "En este proyecto se despliega con docker"), tema="despliegue", ambito="/p/uno")["estado"] == "sustituye"
    assert sorted(x.tema for x in hs.vigentes("/p/uno")) == ["despliegue", "pruebas de humo"]


def test_el_aviso_no_se_pierde_cuando_sustituyen_a_aquel_con_quien_chocaba(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "En este proyecto se instala con npm"), tema="gestor de paquetes", ambito="/p/uno")
    otro = hs.apunta(_guarda(h, "En este proyecto se instala con yarn"), tema="package manager", ambito="/p/uno")
    assert otro["estado"] == "por-aclarar"
    nuevo = hs.apunta(_guarda(h, "En este proyecto se instala con pnpm"), tema="gestor de paquetes", ambito="/p/uno")
    assert nuevo["estado"] == "sustituye"
    # «yarn» chocaba con «npm», que ya no vale: ahora choca con «pnpm», y el núcleo lo sigue diciendo
    (choque,) = hs.choques("/p/uno")
    assert {choque[0].texto, choque[1].texto} == {"En este proyecto se instala con yarn", "En este proyecto se instala con pnpm"}
    assert "Por aclarar" in hs.nucleo("/p/uno")["texto"]
    assert hs.elige(nuevo["hecho"])["retirados"] == [otro["hecho"]]
    assert [x.texto for x in hs.vigentes("/p/uno")] == ["En este proyecto se instala con pnpm"] and hs.choques("/p/uno") == []


def test_lo_que_esta_por_aclarar_llega_diciendolo_en_su_propia_linea(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    a = _guarda(h, "En este proyecto se instala con npm")
    hs.apunta(a, tema="gestor de paquetes", ambito="/p/uno")
    b = _guarda(h, "En este proyecto se instala con pnpm")
    hs.apunta(b, tema="package manager", ambito="/p/uno")
    c = _guarda(h, "La rama principal es main")
    hs.apunta(c, tema="rama principal", ambito="/p/uno")
    nota = hs.nota_para("/p/uno")
    assert nota(h.hippo.get(a)) == nota(h.hippo.get(b)) == "por aclarar" and nota(h.hippo.get(c)) == ""
    assert hs.nota_para("/p/otro")(h.hippo.get(a)) == "de uno"            # fuera de su proyecto manda de dónde es
    _n, texto, _u, _i = hs.contexto("con qué se instala este proyecto", 600, "/p/uno", con_nucleo=False)
    assert "· por aclarar] En este proyecto se instala con npm" in texto and "· por aclarar] En este proyecto se instala con pnpm" in texto
    (el_nuevo,) = [x for x in hs.vigentes("/p/uno") if x.evento == b]
    hs.elige(el_nuevo.n)
    assert hs.nota_para("/p/uno")(h.hippo.get(b)) == ""


# ── olvidar es total: el nombre de la casilla también es de la persona ───────────────────────
def _nombres(hs: Hechos) -> set[str]:
    return {r[0] for r in hs.db.execute("SELECT clave FROM temas")}


def test_olvidar_el_unico_hecho_de_una_casilla_se_lleva_su_nombre_y_su_vector(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "Se instala con npm"), tema="gestor de paquetes", ambito="/p/tienda")
    privado = _guarda(h, "Tomo la medicación por la mañana")
    hs.apunta(privado, tema="mi tratamiento", ambito="/p/tienda")
    otro = _guarda(h, "La cita es los martes")
    hs.apunta(otro, tema="tratamiento medico", ambito="/p/tienda")               # otro nombre dicho, misma mente
    assert _nombres(hs) == {"gestor de paquetes", "mi tratamiento", "tratamiento medico"}
    h.olvida(privado)
    assert _nombres(hs) == {"gestor de paquetes", "tratamiento medico"}
    h.olvida(otro)
    assert _nombres(hs) == {"gestor de paquetes"}


def test_el_nombre_de_una_casilla_sigue_mientras_la_use_un_hecho_de_la_historia(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    puerto = _guarda(h, "El puerto local es el 3000")
    hs.apunta(puerto, tema="puerto local", ambito="/p/tienda")
    viejo = _guarda(h, "Se instala con npm")
    hs.apunta(viejo, tema="gestor de paquetes", ambito="/p/tienda")
    nuevo = _guarda(h, "Se instala con pnpm")
    assert hs.apunta(nuevo, tema="gestor de paquetes", ambito="/p/tienda")["estado"] == "sustituye"
    otra = _guarda(h, "Los tests corren con vitest")
    hs.apunta(otra, tema="framework de tests", ambito="/p/tienda")
    h.olvida(otra)                                   # olvidar otra cosa no toca una casilla que solo tiene historia…
    h.olvida(nuevo)                                  # …ni olvidar el nuevo: el viejo vuelve a valer en ella
    assert _nombres(hs) == {"puerto local", "gestor de paquetes"}
    assert {x.evento for x in hs.vigentes("/p/tienda", con_tu=False)} == {puerto, viejo}
    h.olvida(viejo)
    assert _nombres(hs) == {"puerto local"}


def test_un_alias_no_sobrevive_a_su_casilla(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    a = _guarda(h, "Tomo la medicación por la mañana")
    hs.apunta(a, tema="mi tratamiento", ambito="/p/tienda")
    hs.db.execute("INSERT OR REPLACE INTO alias_tema VALUES (?,?)", ("la pauta", "mi tratamiento"))
    hs.db.execute("INSERT OR REPLACE INTO alias_tema VALUES (?,?)", ("pm", "gestor de paquetes"))
    hs.apunta(_guarda(h, "Se instala con npm"), tema="gestor de paquetes", ambito="/p/tienda")
    h.olvida(a)
    assert hs.db.execute("SELECT clave, es FROM alias_tema").fetchall() == [("pm", "gestor de paquetes")]


def test_mirar_una_casilla_sin_crearla_no_guarda_su_nombre(tmp_path):
    h = _home(tmp_path)
    hs = h.hechos
    hs.apunta(_guarda(h, "Se instala con npm"), tema="gestor de paquetes", ambito="/p/tienda")
    hs._casilla("nombre que solo se mira", "proyecto:/p/tienda", crear=False)
    assert _nombres(hs) == set()
