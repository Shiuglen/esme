"""El banco de LongMemEval (scripts/banco_longmemeval.py): que mida lo mismo que el oficial, con cuentas hechas a mano.

Los datos son de mentira, en el formato oficial (tests/fixtures/longmemeval_mini.json). Lo que se fija es la vara, no
lo bien que salta la mente: eso solo lo dicen los datos de verdad con la lente de verdad.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1]
DATOS = json.loads((RAIZ / "tests" / "fixtures" / "longmemeval_mini.json").read_text(encoding="utf-8"))


def _carga():
    spec = importlib.util.spec_from_file_location("banco_longmemeval", RAIZ / "scripts" / "banco_longmemeval.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


lme = _carga()
POR_ID = {d["question_id"]: d for d in DATOS}


# ── las medidas ──────────────────────────────────────────────────────────────────────────────
def test_acierto_y_ndcg_por_turno_hechos_a_mano():
    ids = ["a", "b", "c", "d"]
    # 2 correctas; en los 2 primeros entra una, en el puesto 2: dcg = 1/log2(2) = 1; ideal = 1 + 1 = 2
    assert lme.medidas(["a", "b", "c", "d"], {"b", "d"}, ids, 2) == (1.0, 0.0, 0.5)
    # en los 4 entran las dos: dcg = 1 + 1/log2(4) = 1,5; ideal = 2
    assert lme.medidas(["a", "b", "c", "d"], {"b", "d"}, ids, 4) == (1.0, 1.0, 0.75)
    assert lme.medidas(["a", "c", "b", "d"], {"b", "d"}, ids, 2) == (0.0, 0.0, 0.0)
    assert lme.medidas(["b", "d", "a", "c"], {"b", "d"}, ids, 1) == (1.0, 0.0, 1.0)   # el oráculo, en el 1
    assert lme.medidas(["a"], set(), ["a"], 1) == (0.0, 1.0, 0.0)                     # sin correctas: como el oficial


def test_por_sesion_k_se_alarga_hasta_tener_k_sesiones():
    ids = ["s1_1", "s1_3", "s2_1", "s3_1"]
    orden = ["s1_1", "s1_3", "s2_1", "s3_1"]
    # k=2: s1, s1, s2 → ya hay 2 sesiones con 3 puestos, y s3 (la buena) no está
    assert lme.medidas_sesion(orden, {"s3_1"}, ids, 2)[0] == 0.0
    # k=3: hacen falta los 4 puestos; s3 entra en el 4.º: dcg = 1/log2(4) = 0,5 sobre un ideal de 1
    assert lme.medidas_sesion(orden, {"s3_1"}, ids, 3) == (1.0, 1.0, 0.5)
    # dos turnos buenos de la misma sesión cuentan como una
    assert lme.medidas_sesion(orden, {"s1_1", "s1_3"}, ids, 1) == (1.0, 1.0, 1.0)


def test_el_id_de_sesion_quita_solo_el_numero_de_turno():
    assert lme._sesion("answer_4be1b6b4_2_7") == "answer_4be1b6b4_2"
    assert lme._sesion("sharegpt_yywfG_0_3") == "sharegpt_yywfG_0"


# ── el corpus, como lo arma el oficial ─────────────────────────────────────────────────────
AHORA = datetime(2026, 11, 14, 12, 0, tzinfo=timezone.utc)


def test_por_turno_solo_el_usuario_y_noans_en_lo_que_no_lleva_la_respuesta():
    ids, textos, _f, roles = lme.corpus(POR_ID["q1"], "turn", ahora=AHORA)
    assert ids == ["sharegpt_k1_1", "sharegpt_k1_3", "answer_q1_1", "noans_q1_3", "ultrachat_z1_1", "ultrachat_z1_3"]
    assert textos[2] == "i adopted a beagle and i named him biscuit" and set(roles) == {"user"}


def test_con_todos_los_turnos_entra_lo_que_dijo_el_asistente():
    ids, _t, _f, roles = lme.corpus(POR_ID["q2"], "turn", turnos="todos", ahora=AHORA)
    assert ids == ["noans_q2_1", "answer_q2_2", "sharegpt_k2_1", "sharegpt_k2_2"]
    assert roles == ["user", "assistant", "user", "assistant"]


def test_por_sesion_un_id_por_sesion_y_noans_si_ningun_mensaje_lo_lleva():
    ids, textos, _f, _r = lme.corpus(POR_ID["q1"], "session", ahora=AHORA)
    assert ids == ["sharegpt_k1", "answer_q1", "ultrachat_z1"]
    assert textos[1] == "i adopted a beagle and i named him biscuit what food is best for a puppy"
    assert lme.corpus(POR_ID["q2"], "session", ahora=AHORA)[0] == ["noans_q2", "sharegpt_k2"]


def test_las_fechas_se_corren_para_que_la_pregunta_sea_hoy():
    _i, _t, fechas, _r = lme.corpus(POR_ID["q1"], "turn", ahora=AHORA)
    # la sesión buena fue 10 días y 2 h 30 min antes de la pregunta
    assert fechas[2] == (AHORA - timedelta(days=10, hours=2, minutes=30)).isoformat()
    assert fechas[0] < fechas[2] < fechas[4]                      # y se conserva el orden


def test_se_saltan_la_abstencion_y_lo_que_no_tiene_objetivo_como_el_oficial():
    assert [d["question_id"] for d in lme.muestra(DATOS, None)] == ["q1", "q4", "q5"]
    assert [d["question_id"] for d in lme.muestra(DATOS, None, turnos="todos")] == ["q1", "q2", "q4", "q5"]


def test_la_muestra_guarda_las_proporciones_y_es_siempre_la_misma():
    muchos = [dict(d, question_id=f"{d['question_id']}-{i}") for i in range(10) for d in DATOS if "_abs" not in d["question_id"]]
    a, b = lme.muestra(muchos, 6), lme.muestra(muchos, 6)
    assert [d["question_id"] for d in a] == [d["question_id"] for d in b]
    tipos = sorted(d["question_type"] for d in a)
    assert tipos == ["knowledge-update"] * 2 + ["multi-session"] * 2 + ["single-session-user"] * 2


# ── la lente guardada ───────────────────────────────────────────────────────────────────────
def test_la_lente_guardada_no_codifica_dos_veces_lo_mismo(tmp_path):
    llamadas = []

    def enc(textos):
        llamadas.append(list(textos))
        import numpy as np
        return np.array([[len(t), 1.0] for t in textos], dtype="float32")

    l1 = lme.LenteGuardada(enc, 2, tmp_path)
    x = l1(["hola", "adiós", "hola"])
    assert x.shape == (3, 2) and llamadas == [["hola", "adiós"]]
    l2 = lme.LenteGuardada(enc, 2, tmp_path)                      # otra vez, otro día: sale del disco
    assert (l2(["adiós"]) == x[1:2]).all() and len(llamadas) == 1
    assert (l1.nuevos, l1.vistos, l2.nuevos, l2.vistos) == (2, 1, 0, 1)


# ── de punta a punta ────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("granularidad", ["turn", "session"])
def test_de_punta_a_punta_con_la_lente_de_pruebas(granularidad):
    r = lme.corre(lme.muestra(DATOS, None), "hash", granularidad)
    assert r["preguntas"] == 3 and r["resumen"]["todas"]["n"] == 3
    nivel = "turno" if granularidad == "turn" else "sesion"
    for f in r["filas"]:
        e = f["brazos"]["esme"]
        assert 0.0 <= e[f"{nivel}_any@1"] <= e[f"{nivel}_any@5"] <= e[f"{nivel}_any@50"] == 1.0   # con todo, está
        assert f["entra"][f"{nivel}@4000"] == 1.0                                                # y cabe entero
    q1 = next(f for f in r["filas"] if f["id"] == "q1")
    assert q1["brazos"]["esme"][f"{nivel}_any@1"] == 1.0           # la del perro, a la primera
    t = lme.tabla(r)
    assert "| todas | 3 |" in t and "| knowledge-update | 1 |" in t and "99%" in t


def test_con_todos_los_turnos_cuenta_la_pregunta_del_asistente():
    r = lme.corre(lme.muestra(DATOS, None, turnos="todos"), "hash", "turn", turnos="todos")
    assert r["resumen"]["single-session-assistant"]["n"] == 1
    assert "mensajes de todos" in lme.tabla(r)


def test_lo_que_no_cabe_en_el_bloque_no_cuenta_como_que_entra():
    # 80 mensajes que se parecen a la pregunta y uno, sin una palabra en común, que lleva la respuesta
    ruido = [[{"role": "user", "content": f"which city do i live in now asks my friend number {i} about the weather"},
              {"role": "assistant", "content": "no idea"}] for i in range(80)]
    e = {"question_id": "qx", "question_type": "knowledge-update", "question": "which city do i live in now",
         "question_date": "2023/03/10 (Fri) 09:00", "haystack_dates": ["2023/03/01 (Wed) 10:00"] * 81,
         "haystack_session_ids": [f"sharegpt_r{i}" for i in range(80)] + ["answer_qx"],
         "haystack_sessions": ruido + [[{"role": "user", "content": "moved to bilbao", "has_answer": True}]]}
    f = lme.pregunta(e, lme.lente("hash", None), "turn")
    assert f["entra"]["turno@720"] == 0.0 and f["entra"]["sesion@720"] == 0.0
    assert f["brazos"]["esme"]["turno_any@15"] == 0.0


def test_la_mente_de_init_lleva_los_prefijos_de_la_lente_y_la_de_la_app_no():
    from daimon.cli import CONFIG_INIT
    assert lme.config_de("app") == {}
    c = lme.config_de("init")
    assert "encoder" not in c and c["query_prefix"] == CONFIG_INIT["query_prefix"] and c["mmr_lambda"] == 1.0
    vistos = []

    def enc(textos):
        vistos.extend(textos)
        import numpy as np
        return np.ones((len(textos), 4), dtype="float32")

    lme.pregunta(POR_ID["q1"], lme.LenteGuardada(enc, 4, None), "turn", config="init")
    assert any(t.startswith("title: none | text: ") for t in vistos)
    assert any(t.startswith("task: search result | query: ") for t in vistos)
    vistos.clear()
    lme.pregunta(POR_ID["q1"], lme.LenteGuardada(enc, 4, None), "turn", config="app")
    assert not any(t.startswith(("title:", "task:")) for t in vistos)


def test_un_recuerdo_recortado_no_cuenta_como_que_entra():
    largo = "which city do i live in now " + " ".join(f"palabra{i}" for i in range(400))
    e = {"question_id": "qy", "question_type": "knowledge-update", "question": "which city do i live in now",
         "question_date": "2023/03/10 (Fri) 09:00", "haystack_dates": ["2023/03/01 (Wed) 10:00"],
         "haystack_session_ids": ["answer_qy"],
         "haystack_sessions": [[{"role": "user", "content": largo, "has_answer": True}]]}
    f = lme.pregunta(e, lme.lente("hash", None), "turn")
    assert f["brazos"]["esme"]["turno_any@1"] == 1.0                   # sale el primero...
    assert f["entra"]["turno@720"] == 0.0 and f["entra"]["recortado@720"] == 1.0   # ...pero no cabe entero
    assert f["entra"]["turno@4000"] == 1.0 and f["entra"]["recortado@4000"] == 0.0
