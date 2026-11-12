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


# --- El relevo entre turnos: la regla de Esme (app/src/main/taller/relevo-contexto.ts), con sus mismas cifras ---

def _pedido(ts, lateral=False, meta=False):
    return json.dumps({"type": "user", "timestamp": ts, "isSidechain": lateral, "isMeta": meta, "message": {"role": "user", "content": "SECRETO"}})


def _resultado(ts):
    return json.dumps({"type": "user", "timestamp": ts, "message": {"role": "user", "content": [{"type": "tool_result", "content": "SECRETO"}]}})


def test_un_turno_empieza_cuando_la_persona_pide_algo_no_cuando_responde_una_herramienta(tmp_path):
    s = _sesion(tmp_path, [
        _pedido("2026-11-10T10:00:00Z"),
        _linea("a", escrita=100), _resultado("2026-11-10T10:00:01Z"), _linea("b", releida=100),
        _pedido("2026-11-10T10:05:00Z", meta=True),      # un aviso de la app no es un pedido
        _pedido("2026-11-10T10:05:00Z", lateral=True),   # ni lo que se le dice a un subagente
        _linea("c", releida=100),
        _pedido("2026-11-10T10:10:00Z"),
        _linea("d", releida=100), _linea("b", releida=100, salida=9),   # la misma respuesta, reescrita: sigue en su turno
    ])
    assert [(c.id, c.turno) for c in s.llamadas] == [("a", 1), ("b", 1), ("c", 1), ("d", 2)]


def test_la_regla_decide_lo_mismo_que_la_de_la_app():
    # los mismos casos que relevo-contexto.test.ts, con la mochila justa (base 20.000) y diez llamadas por turno
    assert g.decidir_relevo(200_000, 2, 20_000, 10) == "grande"
    assert g.decidir_relevo(149_999, 2, 20_000, 10) is None
    assert g.decidir_relevo(150_000, 2, 20_000, 10) == "grande"
    assert g.decidir_relevo(70_000, 6, 20_000, 10) == "fria"
    assert g.decidir_relevo(70_000, 4, 20_000, 10) is None
    assert g.decidir_relevo(67_499, 600, 20_000, 10) is None
    assert g.decidir_relevo(67_500, 600, 20_000, 10) == "fria"
    assert g.decidir_relevo(100_000, 10, 20_000, 10, cache_min=60) is None
    assert g.decidir_relevo(100_000, 61, 20_000, 10, cache_min=60) == "fria"
    assert g.decidir_relevo(150_000, 1, 61_384, 10) is None        # con la mochila pesada no sale a cuenta
    assert g.decidir_relevo(300_000, 1, 61_384, 10) == "grande"
    assert g.decidir_relevo(200_000, 1, 20_000, 2) is None         # con dos llamadas por turno, releer pesa poco
    assert g.decidir_relevo(200_000, 1, 20_000, None) == "grande"  # sin media, diez


def _dos_turnos(pausa_min):
    fin = f"2026-11-10T10:{pausa_min:02d}:00Z"
    return [
        g.Llamada(ts="2026-11-10T10:00:00Z", fresca=0, escrita_5m=60_000, escrita_1h=0, releida=0, salida=100, lateral=False, id="a", turno=1),
        g.Llamada(ts="2026-11-10T10:00:00Z", fresca=0, escrita_5m=10_000, escrita_1h=0, releida=60_000, salida=100, lateral=False, id="b", turno=1),
        # al volver, la caché había caducado: la conversación entera (70.000) y el pedido (1.000) se escriben otra vez
        g.Llamada(ts=fin, fresca=0, escrita_5m=71_000, escrita_1h=0, releida=0, salida=100, lateral=False, id="c", turno=2),
        g.Llamada(ts=fin, fresca=0, escrita_5m=2_000, escrita_1h=0, releida=71_000, salida=100, lateral=False, id="d", turno=2),
    ]


def test_retomar_en_frio_se_releva_y_la_cuenta_sale_a_mano():
    ll = _dos_turnos(10)
    assert sum(g.peso(c, g.PESOS) for c in ll) == 193_850          # 75.500 + 19.000 + 89.250 + 10.100
    con, relevos = g.simular_entre_turnos(ll, base=20_000)
    # suelo 22.500; se sueltan 47.500 y se vuelve a leer el 15 % (7.125). La llamada de retomar: (22.500 + 1.000 + 7.125) × 1,25 + 500 = 38.781,25
    # La siguiente relee 71.000 − (70.000 − 22.500 − 7.125) = 30.625: 3.062,5 + 2.500 + 500 = 6.062,5
    assert con == 94_500 + 38_781.25 + 6_062.5
    assert relevos == {"fria": 1, "grande": 0}
    assert g.retomar_en_frio(ll) == (1, 1, 89_250)


def test_si_se_vuelve_con_la_cache_viva_y_la_conversacion_no_es_grande_no_se_toca():
    ll = _dos_turnos(4)
    con, relevos = g.simular_entre_turnos(ll, base=20_000)
    assert con == sum(g.peso(c, g.PESOS) for c in ll)
    assert relevos == {"fria": 0, "grande": 0}


def test_nunca_se_releva_a_mitad_de_un_turno():
    ll = _dos_turnos(10)
    for c in ll:
        c.turno = 1   # todo es un solo turno, por largo y frío que sea
    con, relevos = g.simular_entre_turnos(ll, base=20_000)
    assert con == 193_850 and relevos == {"fria": 0, "grande": 0}
    assert g.retomar_en_frio(ll) == (0, 0, 0.0)


def test_el_resumen_trae_la_regla_y_no_ensena_el_texto(tmp_path, capsys):
    f = tmp_path / "mi-proyecto-secreto.jsonl"
    f.write_text("\n".join([
        _pedido("2026-11-10T10:00:00Z"), _linea("a", escrita=60_000, salida=100, ts="2026-11-10T10:00:00Z"),
        _linea("b", releida=60_000, escrita=10_000, salida=100, ts="2026-11-10T10:00:00Z"),
        _pedido("2026-11-10T10:10:00Z"), _linea("c", escrita=71_000, salida=100, ts="2026-11-10T10:10:00Z"),
        _linea("d", releida=71_000, escrita=2_000, salida=100, ts="2026-11-10T10:10:00Z"),
    ]) + "\n", encoding="utf-8")
    assert g.main([str(tmp_path), "--base", "20000"]) == 0
    out = capsys.readouterr().out
    assert "Con la regla de Esme" in out and "1 relevos al retomar en frío" in out
    assert "SECRETO" not in out and "mi-proyecto" not in out
    r = g.resumen([g.leer_sesion(f)], [150_000], 2000, g.PESOS, 20_000)
    assert r["entre_turnos"]["relevos"] == {"fria": 1, "grande": 0}
    assert abs(r["entre_turnos"]["ahorro"] - (1 - 139_343.75 / 193_850)) < 1e-9
    assert abs(r["entre_turnos"]["parte_de_retomar_en_frio"] - 89_250 / 193_850) < 1e-9
