"""El gasto de las sesiones: qué se cuenta, cuánto pesa y qué ahorraría un relevo. Las cifras se hacen a mano."""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]


def _carga():
    spec = importlib.util.spec_from_file_location("gasto_sesiones", RAIZ / "scripts" / "gasto_sesiones.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


g = _carga()


def _linea(mid, *, fresca=0, escrita=0, releida=0, salida=0, modelo="claude-x", lateral=False, una_hora=0, ts="2026-11-10T10:00:00Z"):
    uso = {"input_tokens": fresca, "cache_creation_input_tokens": escrita + una_hora, "cache_read_input_tokens": releida, "output_tokens": salida}
    if una_hora:
        uso["cache_creation"] = {"ephemeral_5m_input_tokens": escrita, "ephemeral_1h_input_tokens": una_hora}
    return json.dumps({"type": "assistant", "timestamp": ts, "isSidechain": lateral,
                       "message": {"id": mid, "model": modelo, "usage": uso, "content": [{"type": "text", "text": "SECRETO"}]}})


def _sesion(tmp_path, lineas, nombre="mi-proyecto-secreto.jsonl"):
    f = tmp_path / nombre
    f.write_text("\n".join(lineas) + "\n", encoding="utf-8")
    return g.leer_sesion(f)


def test_cuenta_una_vez_cada_respuesta_y_se_salta_lo_que_no_es_gasto(tmp_path):
    s = _sesion(tmp_path, [
        json.dumps({"type": "user", "message": {"content": "hola"}}),
        _linea("m1", escrita=100, salida=1),
        _linea("m1", escrita=100, salida=7),             # la misma respuesta, escrita otra vez al acabar: vale la última
        _linea("x", modelo="<synthetic>", escrita=999),  # aviso de la app, no una llamada
        "{roto",
        _linea("m2", releida=100, fresca=5, salida=2),
    ])
    assert [(c.escrita_5m, c.releida, c.fresca, c.salida) for c in s.llamadas] == [(100, 0, 0, 7), (0, 100, 5, 2)]
    assert s.rotas == 1


def test_separa_la_cache_de_una_hora_de_la_de_cinco_minutos(tmp_path):
    s = _sesion(tmp_path, [_linea("m1", escrita=10, una_hora=30)])
    assert (s.llamadas[0].escrita_5m, s.llamadas[0].escrita_1h) == (10, 30)


def test_el_peso_usa_los_multiplicadores_de_la_cache():
    c = g.Llamada(ts="", fresca=1000, escrita_5m=1000, escrita_1h=1000, releida=1000, salida=1000, lateral=False)
    assert c.contexto == 4000
    assert g.peso(c, g.PESOS) == 1000 * 1 + 1000 * 1.25 + 1000 * 2 + 1000 * 0.1 + 1000 * 5


def _cuatro():
    L = g.Llamada
    return [L("", 0, 10_000, 0, 0, 100, False), L("", 0, 50_000, 0, 10_000, 100, False),
            L("", 0, 1_000, 0, 60_000, 100, False), L("", 0, 1_000, 0, 61_000, 100, False)]


def test_un_relevo_justo_antes_de_acabar_sale_mas_caro():
    real = sum(g.peso(c, g.PESOS) for c in _cuatro())
    sim, relevos = g.simular_relevo(_cuatro(), umbral=50_000, nota=1_000, pesos=g.PESOS, base=10_000)
    assert real == 13_000 + 64_000 + 7_750 + 7_850
    # el relevo cuesta escribir la nota (1.000 × 5) y volver a cachear base + nota (11.000 × 1,25); luego cada llamada relee 49.000 menos
    assert (sim, relevos) == (13_000 + 64_000 + (18_750 + 1_250 + 500) + (1_200 + 1_250 + 500), 1)
    assert sim > real


def test_el_relevo_compensa_cuando_la_sesion_sigue():
    larga = _cuatro() + [g.Llamada("", 0, 1_000, 0, 62_000 + 1_000 * i, 100, False) for i in range(20)]
    real = sum(g.peso(c, g.PESOS) for c in larga)
    sim, relevos = g.simular_relevo(larga, umbral=50_000, nota=1_000, pesos=g.PESOS, base=10_000)
    assert relevos == 1 and sim < real
    # cada una de las 20 llamadas de más relee 49.000 fichas menos, a 0,1
    assert round(real - sim) == round(20 * 4_900 - (100_450 - 92_600))


def test_si_la_sesion_ya_se_compacto_no_se_recorta_lo_que_no_existe():
    L = g.Llamada
    s = [L("", 0, 10_000, 0, 0, 0, False), L("", 0, 0, 0, 90_000, 0, False), L("", 0, 0, 0, 95_000, 0, False),
         L("", 0, 0, 0, 12_000, 0, False), L("", 0, 0, 0, 13_000, 0, False)]   # la app compactó de verdad: de 95.000 a 12.000
    sim, relevos = g.simular_relevo(s, umbral=50_000, nota=1_000, pesos=g.PESOS, base=10_000)
    assert relevos == 1
    # tras compactar, lo simulado relee el suelo (11.000) y lo que crece desde ahí, nunca menos de cero ni más que lo real
    assert sim == 12_500 + (5_000 + 13_750) + 1_600 + 1_100 + 1_200


def test_sin_sitio_para_la_nota_no_hay_relevo():
    real = sum(g.peso(c, g.PESOS) for c in _cuatro())
    assert g.simular_relevo(_cuatro(), umbral=10_500, nota=1_000, pesos=g.PESOS, base=10_000) == (real, 0)


def test_los_subagentes_se_cuentan_aparte_y_no_se_relevan(tmp_path):
    s = _sesion(tmp_path, [_linea("m1", escrita=10_000), _linea("s1", releida=80_000, lateral=True), _linea("m2", releida=10_000)])
    r = g.resumen([s], umbrales=[50_000], nota=1_000, pesos=g.PESOS)
    assert r["laterales"]["llamadas"] == 1 and r["laterales"]["peso"] == 8_000
    assert r["relevo"][0]["relevos"] == 0
    assert r["peso"] == 12_500 + 8_000 + 1_000
    assert r["por_clase"]["releida"]["fichas"] == 90_000 and round(r["por_clase"]["releida"]["parte_del_peso"], 4) == round(9_000 / 21_500, 4)
    # la base medida son 10.000 (la llamada más ligera de la principal): releerla una vez pesa 1.000 de 21.500; el subagente no cuenta aquí
    assert r["base"] == 10_000 and round(r["parte_de_releer_la_base"], 4) == round(1_000 / 21_500, 4)


def test_una_sesion_reanudada_no_se_cuenta_dos_veces(tmp_path):
    primera = _sesion(tmp_path, [_linea("m1", escrita=10_000, ts="2026-11-01T10:00:00Z"), _linea("m2", releida=10_000, ts="2026-11-01T10:01:00Z")], "a.jsonl")
    # al reanudar, el fichero nuevo trae copiadas m1 y m2 y sigue con m3
    segunda = _sesion(tmp_path, [_linea("m1", escrita=10_000, ts="2026-11-01T10:00:00Z"), _linea("m2", releida=10_000, ts="2026-11-01T10:01:00Z"),
                                 _linea("m3", releida=20_000, ts="2026-11-02T09:00:00Z")], "b.jsonl")
    r = g.resumen([primera, segunda], umbrales=[50_000], nota=1_000, pesos=g.PESOS)
    assert (r["llamadas"], r["repetidas"]) == (3, 2)
    assert r["peso"] == 12_500 + 1_000 + 2_000


def test_la_base_es_el_suelo_de_las_sesiones():
    L = g.Llamada
    nuevas = [[L("", 0, 18_000, 0, 0, 0, False)], [L("", 0, 2_000, 0, 20_000, 0, False)], [L("", 0, 26_000, 0, 0, 0, False)]]
    reanudada = [[L("", 0, 1_000, 0, 500_000, 0, False)]]
    assert g.base_de(nuevas + reanudada) == 18_000   # el cuartil bajo de la llamada más ligera de cada sesión: la reanudada no lo sube
    assert g.base_de([[L("", 0, 0, 0, 300_000, 0, False), L("", 0, 0, 0, 30_000, 0, False)]]) == 30_000   # tras compactar se ve su suelo
    assert g.base_de([]) == 20_000
    # una reanudada que llega cargada se releva en su primera llamada: paga la nota y la base, y deja de releer el resto
    sim, relevos = g.simular_relevo(reanudada[0] + [L("", 0, 0, 0, 501_000, 0, False)], umbral=100_000, nota=2_000, pesos=g.PESOS, base=22_000)
    assert (sim, relevos) == ((2_000 * 5 + 24_000 * 1.25 + 1_250) + 25_000 * 0.1, 1)


def test_la_salida_no_ensena_nombres_ni_texto(tmp_path, capsys):
    _sesion(tmp_path, [_linea("m1", escrita=10_000, salida=5), _linea("m2", releida=10_000, salida=5)])
    assert g.main([str(tmp_path)]) == 0
    visto = capsys.readouterr().out
    assert "mi-proyecto-secreto" not in visto and "SECRETO" not in visto and "relectura" in visto
    assert "7,4 % del peso" in visto and "92,3 % del peso" in visto   # 1.000 de relectura y 12.500 de caché sobre 13.550; los decimales, con coma
    assert g.main([str(tmp_path), "--json"]) == 0
    datos = json.loads(capsys.readouterr().out)
    assert datos["sesiones"] == 1 and datos["llamadas"] == 2 and "mi-proyecto-secreto" not in json.dumps(datos)
