"""Los umbrales de los hechos se calibran con la lente (scripts/calibra_hechos.py) y se cambian sin tocar el código.

Lo que se fija aquí es la vara: las cuentas de los umbrales hechas a mano, que solo se comparan los pares que
`hechos.py` llegaría a comparar, y que la configuración de la mente manda sobre los umbrales de serie.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

import pytest

from daimon.gate import remember_event
from daimon.hechos import SIM_CHOQUE, SIM_TEMA, clave_tema
from daimon.home import Home
from tests.fakes import fake_encoder

RAIZ = Path(__file__).resolve().parents[1]


def _carga(nombre: str):
    spec = importlib.util.spec_from_file_location(nombre, RAIZ / "scripts" / f"{nombre}.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


cal = _carga("calibra_hechos")
banco = _carga("banco_hechos")


# ── las cuentas ─────────────────────────────────────────────────────────────────────────────
def test_umbrales_cuando_se_separan_del_todo():
    r = cal.umbrales([0.9, 0.8], [0.5, 0.7], hoy=0.86)
    assert (r["buenos"], r["malos"]) == (2, 2)
    assert r["hoy"] == {"umbral": 0.86, "buenos_juntos": 0.5, "malos_juntos": 0.0}
    assert r["sin_falsos"] == {"umbral": 0.7, "buenos_juntos": 1.0, "malos_juntos": 0.0}
    # entre 0,7 (el malo más alto) y 0,8 (el bueno más bajo) todo reparte igual: el centro deja más margen
    assert r["equilibrado"] == {"umbral": 0.75, "buenos_juntos": 1.0, "malos_juntos": 0.0}
    assert r["parecido_buenos"] == {"min": 0.8, "mediana": 0.85, "max": 0.9}


def test_umbrales_cuando_se_solapan():
    # buenos 0,9 y 0,6; malos 0,7 y 0,5. Con 0,6 o con 0,9 se acierta lo mismo (3 de 4); el hueco de 0,7 a 0,9
    # es más ancho que el de 0,5 a 0,6, así que el equilibrado es 0,8: junta el 0,9 y deja fuera los dos malos.
    r = cal.umbrales([0.9, 0.6], [0.7, 0.5], hoy=0.82)
    assert r["equilibrado"] == {"umbral": 0.8, "buenos_juntos": 0.5, "malos_juntos": 0.0}
    assert r["sin_falsos"]["umbral"] == 0.7 and r["sin_falsos"]["buenos_juntos"] == 0.5
    assert r["hoy"] == {"umbral": 0.82, "buenos_juntos": 0.5, "malos_juntos": 0.0}


def test_separa_cuenta_cuantas_veces_el_bueno_se_parece_mas():
    assert cal.separa([0.9, 0.8], [0.5, 0.7]) == 1.0
    assert cal.separa([0.9, 0.6], [0.7, 0.5]) == 0.75                  # 0,6 no gana a 0,7: 3 de 4
    assert cal.separa([0.7], [0.7]) == 0.5                             # un empate vale medio
    assert cal.umbrales([0.9, 0.6], [0.7, 0.5], hoy=0.82)["separa"] == 0.75


def test_con_margen_es_el_umbral_sin_falsos_mas_el_margen():
    r = cal.umbrales([0.9, 0.8, 0.71], [0.5, 0.7], hoy=0.86)
    assert r["sin_falsos"]["buenos_juntos"] == 1.0                     # 0,71 pasa por los pelos…
    assert r["con_margen"] == {"umbral": 0.72, "buenos_juntos": 0.667, "malos_juntos": 0.0}   # …y con margen, no
    assert cal.umbrales([0.9], [0.7], hoy=0.86, margen=0.1)["con_margen"]["umbral"] == 0.8


def test_fuera_de_muestra_pone_el_umbral_sin_mirar_la_casilla_que_prueba():
    # tres casillas; buenos: a 0,9 · b 0,6 · c 0,8; malos: a-b 0,5 · a-c 0,7 · b-c 0,55; margen 0,02
    #  sin a: umbral 0,57 → junta su bueno (0,9) y uno de sus dos malos (0,7)
    #  sin b: umbral 0,72 → no junta su bueno (0,6) ni sus malos
    #  sin c: umbral 0,52 → junta su bueno (0,8) y sus dos malos (0,7 y 0,55)
    r = cal.fuera_de_muestra([0.9, 0.6, 0.8], [0.5, 0.7, 0.55], ["a", "b", "c"], [("a", "b"), ("a", "c"), ("b", "c")])
    assert r == {"buenos_juntos": 0.667, "malos_juntos": 0.5, "umbral_min": 0.52, "umbral_max": 0.72}
    # con todo el banco a la vista el umbral sin falsos (0,7 + margen) no juntaría ningún malo: fuera de muestra, sí
    assert cal.umbrales([0.9, 0.6, 0.8], [0.5, 0.7, 0.55], hoy=0.8)["con_margen"]["malos_juntos"] == 0.0
    assert cal.fuera_de_muestra([0.9], [], ["a"], [])["buenos_juntos"] is None      # sin malos no hay con qué poner umbral


# ── los pares ───────────────────────────────────────────────────────────────────────────────
def _casilla_de(b) -> dict[str, str]:
    """De cada nombre (ya normalizado) y cada frase, a qué casilla pertenece."""
    out = {}
    for g in (b.CASILLAS, b.TUYAS):
        for c, (f, vs) in g.items():
            out.update({n: c for n in cal.nombres(b, c)})
            out.update({f.format(v=v): c for v in vs})
    return out


def test_solo_se_comparan_los_pares_que_hechos_llegaria_a_comparar():
    de = _casilla_de(banco)
    tuyas = set(banco.TUYAS)
    for buenos, malos in (cal.pares_de_temas(banco), cal.pares_de_frases(banco)):
        assert all(de[x] == de[y] and x != y for x, y in buenos)
        assert all(de[x] != de[y] for x, y in malos)
        # lo tuyo y lo de un proyecto viven en ámbitos distintos: hechos.py nunca los compara
        assert all((de[x] in tuyas) == (de[y] in tuyas) for x, y in buenos + malos)
    assert [len(p) for p in cal.pares_de_temas(banco)] == [33, 279]       # 11 casillas × 3 nombres distintos
    assert [len(p) for p in cal.pares_de_frases(banco)] == [85, 716]


def test_los_nombres_van_normalizados_como_los_compara_hechos():
    n = cal.nombres(banco, "version de node")
    assert n == [clave_tema(x) for x in n] and len(n) == len(set(n))
    assert "version de node" in n and "VERSION DE NODE" not in n          # mayúsculas y tilde: la misma clave


def test_se_calibra_con_los_mismos_nombres_que_escribe_el_banco():
    pasos, _ = banco.guion(7)
    dichos = [(p["tema"], clave_tema(p["dicho"])) for p in pasos if not p.get("ruido")]
    assert all(d in cal.nombres(banco, c) for c, d in dichos)            # nada que el banco diga sin calibrar
    vistos = {d for _c, d in dichos}
    calibrados = {n for g in (banco.CASILLAS, banco.TUYAS) for c in g for n in cal.nombres(banco, c)}
    assert len(vistos) / len(calibrados) > 0.7                            # y casi todo lo calibrado sale (25 de 33)
    assert any(d.startswith("el asunto de ") for d in vistos)


def test_de_punta_a_punta_con_la_lente_de_pruebas():
    r = cal.calibra("hash", "init")
    assert r["misma_casilla"]["hoy"]["umbral"] == SIM_TEMA and r["choque"]["hoy"]["umbral"] == SIM_CHOQUE
    for d in ("misma_casilla", "choque"):
        assert r[d]["sin_falsos"]["malos_juntos"] == 0.0 == r[d]["con_margen"]["malos_juntos"]
        assert r[d]["con_margen"]["umbral"] == pytest.approx(r[d]["sin_falsos"]["umbral"] + cal.MARGEN, abs=1e-3)
        assert 0.5 < r[d]["separa"] <= 1.0 and set(r[d]["fuera_de_muestra"]) == {"buenos_juntos", "malos_juntos", "umbral_min", "umbral_max"}
    assert "por_prefijo" not in r
    assert "| Misma casilla | 33 / 279 |" in cal.tabla(r) and "Qué instrucción" not in cal.tabla(r)


def test_la_casilla_de_cada_nombre_y_de_cada_frase():
    assert cal.casilla_de(banco) == _casilla_de(banco)
    assert cal.casilla_de(banco)["package manager"] == "gestor de paquetes"
    assert cal.casilla_de(banco)["Mi editor de código es zed"] == "editor"


def test_compara_las_instrucciones_de_la_lente_sin_tocar_como_codifica_la_mente():
    r = cal.calibra("hash", "init", prefijos=True)
    assert list(r["por_prefijo"]) == list(cal.PREFIJOS) and cal.PREFIJOS["como los recuerdos"] is None
    hoy = r["por_prefijo"]["como los recuerdos"]                 # la primera fila es como compara hoy la mente
    assert hoy["prefijo"] is None and hoy["choque"] == r["choque"] and hoy["misma_casilla"] == r["misma_casilla"]
    # cada instrucción se pone delante del texto: con otra, los parecidos son otros
    ninguno, parecido = r["por_prefijo"]["ninguno"], r["por_prefijo"]["parecido"]
    assert ninguno["prefijo"] == "" and parecido["prefijo"] == "task: sentence similarity | query: "
    assert ninguno["choque"]["parecido_malos"] != parecido["choque"]["parecido_malos"] != hoy["choque"]["parecido_malos"]
    # sin instrucción es la lente tal cual: lo mismo que una mente sin prefijos (la de la app de antes)
    assert ninguno["choque"]["parecido_buenos"] == cal.calibra("hash", "app")["choque"]["parecido_buenos"]
    t = cal.tabla(r)
    assert "| parecido | Choque |" in t and "| como los recuerdos | Misma casilla |" in t


def test_vectores_con_instruccion_propia_no_pasan_por_los_prefijos_de_la_mente(tmp_path):
    vistos: list[str] = []
    enc, dim = fake_encoder(32)

    def espia(textos):
        vistos.extend(textos)
        return enc(textos)

    (tmp_path / "m").mkdir()
    (tmp_path / "m" / "config.json").write_text(json.dumps(banco.config_de("init")), encoding="utf-8")
    h = Home(tmp_path / "m", encoder=(espia, dim))
    v = cal._vectores(h, ["rama principal"], "task: clustering | query: ")
    assert vistos == ["task: clustering | query: rama principal"]
    assert v.shape == (1, dim) and abs(float(v[0] @ v[0]) - 1.0) < 1e-5            # normalizado: el parecido es un coseno
    vistos.clear()
    cal._vectores(h, ["rama principal"])                                            # como guarda la mente sus recuerdos
    assert vistos == ["title: none | text: rama principal"]


# ── la configuración manda ─────────────────────────────────────────────────────────────────
def _mente(tmp_path, **cfg) -> Home:
    (tmp_path / "mente").mkdir()
    (tmp_path / "mente" / "config.json").write_text(json.dumps(cfg), encoding="utf-8")
    return Home(tmp_path / "mente", encoder=fake_encoder(64))


def _apunta(h: Home, texto: str, tema: str | None = None) -> str:
    eid = remember_event(h, texto, "note", "mcp", None)[0]
    return h.hechos.apunta(eid, tema=tema, ambito="/p/tienda")["estado"]


@pytest.mark.parametrize("sim_tema, esperado", [(0.3, "sustituye"), (0.999, "nuevo")])
def test_el_umbral_de_misma_casilla_sale_de_la_configuracion(tmp_path, sim_tema, esperado):
    h = _mente(tmp_path, sim_tema=sim_tema, sim_choque=0.999)
    assert h.hechos.sim_tema == sim_tema
    assert _apunta(h, "Se instala con npm", "gestor de paquetes") == "nuevo"
    assert _apunta(h, "Se instala con pnpm", "el gestor de paquetes del proyecto") == esperado


@pytest.mark.parametrize("sim_choque, esperado", [(0.3, "por-aclarar"), (0.999, "nuevo")])
def test_el_umbral_de_choque_sale_de_la_configuracion(tmp_path, sim_choque, esperado):
    h = _mente(tmp_path, sim_choque=sim_choque)
    assert h.hechos.sim_choque == sim_choque
    assert _apunta(h, "Aquí el gestor de paquetes es npm") == "nuevo"
    assert _apunta(h, "Aquí el gestor de paquetes es pnpm") == esperado


def test_sin_configuracion_quedan_los_de_serie(tmp_path):
    h = Home(tmp_path / "mente", encoder=fake_encoder(64))
    assert (h.hechos.sim_tema, h.hechos.sim_choque) == (SIM_TEMA, SIM_CHOQUE)


# ── el banco de los hechos prueba los umbrales de punta a punta ─────────────────────────────
def test_el_banco_lleva_la_configuracion_y_los_umbrales_a_la_mente():
    assert banco.config_de("app") == {}
    assert banco.config_de("app", 0.9, 0.85) == {"sim_tema": 0.9, "sim_choque": 0.85}
    c = banco.config_de("init")
    assert "encoder" not in c and c["doc_prefix"] == "title: none | text: "
    # sin casilla, la misma casilla con otro valor choca (0,82); con un umbral imposible, ya no
    de_serie = banco.corre("hash", modos=("sin casilla",))
    imposible = banco.corre("hash", modos=("sin casilla",), sim_choque=0.999)
    assert de_serie["mentes"]["sin casilla"]["por_aclarar"] > 0 == imposible["mentes"]["sin casilla"]["por_aclarar"]
    assert imposible["umbrales"] == {"sim_choque": 0.999} and list(imposible["mentes"]) == ["sin casilla"]
    assert "choque 0.999" in banco.tabla(imposible) and f"casilla {SIM_TEMA}, choque {SIM_CHOQUE}" in banco.tabla(de_serie)
    assert imposible["compara"] == {"sim_tema": SIM_TEMA, "sim_choque": 0.999}       # con lo que decidió de verdad


def test_modos_admite_el_nombre_que_lleva_coma():
    assert banco.modos_de("sin casilla") == ("sin casilla",)
    assert banco.modos_de("a su manera, con aviso") == ("a su manera, con aviso",)
    assert banco.modos_de("casilla a su manera,a su manera, con aviso") == ("casilla a su manera", "a su manera, con aviso")
    assert banco.modos_de("sin casilla , a su manera, con aviso,hoy") == ("hoy", "a su manera, con aviso", "sin casilla")
    assert banco.modos_de(",".join(banco.MODOS)) == banco.MODOS
    for malo in ("a su manera", "con aviso", "hoy,nada", "", "casilla a su manera, con aviso"):
        with pytest.raises(ValueError, match="mentes que no existen"):
            banco.modos_de(malo)
