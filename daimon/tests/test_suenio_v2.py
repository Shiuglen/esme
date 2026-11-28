"""Pruebas exhaustivas de Sueño v2 (daimon/suenio.py):
- 100 % stdlib sin numpy al importar (< 30 MB RSS).
- Fase 1: orientación incremental con checkpoint SHA-256 e idempotencia.
- Fase 2: sellado bi-temporal (`valid_from`/`valid_until`), contradicciones (`superseded_by`)
  y consultas históricas (`en_fecha`) sin borrar auditoría.
- Fase 3: promoción segura de callejones (>=3 -> `estado="pendiente"`, `nivel="constraint"`,
  INVARIANTE: jamás auto-activa reglas ni crea/modifica reglas `hold` ni muta `GobernanzaRutas`).
- Fase 4: poda con decaimiento Ebbinghaus (`feedback` + recencia) bajo techos duros
  (Push <= 400 fichas, Pull <= 1.100 fichas) preservando linaje `deps` y olvido en cascada.
"""
from __future__ import annotations

import hashlib
import math
import subprocess
import sys
from pathlib import Path

import pytest

from daimon.gobernanza_rutas import GobernanzaRutas, MAX_FICHAS_PULL, MAX_FICHAS_PUSH
from daimon.home import Home
from daimon.ingest import Event
from daimon.suenio import (
    ARCHIVO_ESTADO_SUENIO_V2,
    VERSION_SUENIO_V2,
    calcular_retencion_ebbinghaus,
    cargar_estado_suenio_v2,
    consultar_bitemporal,
    dormir,
    dormir_v2,
)

TMP_BASE = Path("/tmp/esme-swarm-r5-mente")


def _fake_encoder(dim: int = 32):
    import numpy as np

    def encode(texts):
        out = np.zeros((len(texts), dim), dtype=np.float32)
        for i, t in enumerate(texts):
            for tok in t.lower().split():
                h = int(hashlib.sha256(tok.encode("utf-8")).hexdigest()[:8], 16)
                out[i, h % dim] += 1.0
            norm = float(np.linalg.norm(out[i]))
            if norm > 0:
                out[i] /= norm
        return out

    return encode, dim


def _crear_home(subdir: str) -> Home:
    ruta = TMP_BASE / subdir
    return Home(ruta, encoder=_fake_encoder(32))


@pytest.fixture(autouse=True)
def _limpiar_tmp():
    import shutil

    shutil.rmtree(TMP_BASE, ignore_errors=True)
    TMP_BASE.mkdir(parents=True, exist_ok=True)
    yield
    shutil.rmtree(TMP_BASE, ignore_errors=True)


def test_suenio_import_puro_stdlib_sin_numpy_y_bajo_rss():
    """Importar `daimon.suenio` no debe arrastrar numpy/onnx y debe mantenerse < 30 MB VmRSS."""
    codigo = (
        "import os, resource, sys; "
        "import daimon.suenio as s; "
        "assert 'numpy' not in sys.modules, 'numpy cargado innecesariamente'; "
        "assert 'onnxruntime' not in sys.modules, 'onnxruntime cargado innecesariamente'; "
        "vm_kb = None\n"
        "if os.path.exists('/proc/self/status'):\n"
        "    for line in open('/proc/self/status'):\n"
        "        if line.startswith('VmRSS:'):\n"
        "            vm_kb = int(line.split()[1]); break\n"
        "rss_mb = (vm_kb / 1024.0) if vm_kb is not None else (resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0); "
        "print(f'VmRSS={rss_mb:.2f}'); "
        "assert rss_mb < 30.0, f'RSS demasiado alto: {rss_mb:.2f} MB'"
    )
    proc = subprocess.run(
        [sys.executable, "-c", codigo],
        cwd=str(Path(__file__).resolve().parents[2]),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"stderr={proc.stderr} stdout={proc.stdout}"


def test_fase_1_orientacion_incremental_e_idempotencia():
    home = _crear_home("inc")
    notas = [
        {
            "id": "n1",
            "ambito": "proyecto-esme",
            "clave": "gestor-paquetes",
            "texto": "Usar pnpm en nueva/harness",
            "valid_from": "2026-10-01T10:00:00Z",
        }
    ]
    r1 = dormir_v2(home, notas=notas, ahora="2026-11-01T12:00:00Z")
    assert r1["version"] == VERSION_SUENIO_V2
    assert r1["ciclo"] == 1
    assert r1["incremental_sin_cambios"] is False
    assert r1["fase_1_orientacion"]["deltas_hechos"] == 1
    assert len(r1["checkpoint_sha256"]) == 64

    # Segunda llamada con exactamente las mismas entradas -> idempotente (sin cambios, mismo checkpoint)
    r2 = dormir_v2(home, notas=notas, ahora="2026-11-01T12:05:00Z")
    assert r2["incremental_sin_cambios"] is True
    assert r2["ciclo"] == 1
    assert r2["checkpoint_sha256"] == r1["checkpoint_sha256"]
    assert r2["fase_1_orientacion"]["deltas_hechos"] == 0

    # Al entrar una nota nueva -> avanza ciclo y solo ingiere el delta
    notas2 = notas + [
        {
            "id": "n2",
            "ambito": "proyecto-esme",
            "clave": "test-runner",
            "texto": "Usar vitest run en CI local",
            "valid_from": "2026-11-01T11:00:00Z",
        }
    ]
    r3 = dormir_v2(home, notas=notas2, ahora="2026-11-01T12:10:00Z")
    assert r3["incremental_sin_cambios"] is False
    assert r3["ciclo"] == 2
    assert r3["fase_1_orientacion"]["deltas_hechos"] == 1
    assert r3["fase_2_bitemporal"]["total_hechos"] == 2


def test_fase_2_bitemporal_contradicciones_superseded_y_consulta_historica():
    home = _crear_home("bitemporal")
    notas = [
        {
            "id": "hecho-oct",
            "ambito": "esme",
            "clave": "gestor",
            "texto": "Usar npm en todo el proyecto",
            "valid_from": "2026-10-01T00:00:00Z",
        },
        {
            "id": "hecho-nov",
            "ambito": "esme",
            "clave": "gestor",
            "texto": "Usar pnpm en nueva/harness",
            "valid_from": "2026-11-10T00:00:00Z",
        },
        {
            "id": "hecho-dic",
            "ambito": "esme",
            "clave": "gestor",
            "texto": "Usar pnpm 10 con lockfile estricto",
            "valid_from": "2026-11-25T00:00:00Z",
        },
    ]
    res = dormir_v2(home, notas=notas, ahora="2026-11-28T12:00:00Z")
    assert res["fase_2_bitemporal"]["total_hechos"] == 3
    assert res["fase_2_bitemporal"]["activos"] == 1
    assert res["fase_2_bitemporal"]["superados"] == 2
    assert res["fase_2_bitemporal"]["contradicciones_resueltas"] == 2

    # Hoy solo vale el último, pero el historial completo se conserva (auditoría intacta)
    actuales = consultar_bitemporal(home, ambito="esme", clave="gestor")
    assert [h["id"] for h in actuales] == ["hecho-dic"]
    assert actuales[0]["valid_until"] is None
    assert actuales[0]["superseded_by"] is None

    todos = consultar_bitemporal(home, ambito="esme", clave="gestor", incluir_superados=True)
    assert len(todos) == 3
    mapa = {h["id"]: h for h in todos}
    assert mapa["hecho-oct"]["superseded_by"] == "hecho-nov"
    assert mapa["hecho-oct"]["valid_until"] == "2026-11-10T00:00:00Z"
    assert mapa["hecho-nov"]["superseded_by"] == "hecho-dic"
    assert mapa["hecho-nov"]["valid_until"] == "2026-11-25T00:00:00Z"

    # Consultas históricas puntuales `en_fecha`
    en_oct = consultar_bitemporal(home, ambito="esme", clave="gestor", en_fecha="2026-10-15T12:00:00Z")
    assert [h["id"] for h in en_oct] == ["hecho-oct"]
    en_nov = consultar_bitemporal(home, ambito="esme", clave="gestor", en_fecha="2026-11-15T12:00:00Z")
    assert [h["id"] for h in en_nov] == ["hecho-nov"]
    en_antes = consultar_bitemporal(home, ambito="esme", clave="gestor", en_fecha="2026-09-01T00:00:00Z")
    assert en_antes == []


def test_fase_3_promocion_callejones_nunca_autoactiva_ni_toca_hold():
    home = _crear_home("promocion")
    gob = GobernanzaRutas()
    gob.registrar(
        id="hold-bridge",
        nivel="hold",
        texto="Prohibido cambiar el protocolo del puente sin aprobación manual.",
        code_refs=["src/bridge.ts"],
        fuente="usuario",
    )
    reglas_antes = gob.listar()

    # 2 repeticiones -> NO promociona todavía
    callejones_2 = [
        {"id": "c1", "rutaArchivo": "src/limites.ts", "motivo": "Cambiar < por <= rompe bordes", "repeticiones": 1},
        {"id": "c2", "rutaArchivo": "src/limites.ts", "motivo": "Cambiar < por <= rompe bordes", "repeticiones": 1},
    ]
    r_dos = dormir_v2(home, callejones=callejones_2, gobernanza=gob, rutas_objetivo=["src/bridge.ts"])
    assert r_dos["fase_3_promocion"]["propuestas_pendientes"] == []
    assert r_dos["fase_3_promocion"]["auto_activadas"] == 0
    assert r_dos["fase_3_promocion"]["holds_tocados"] == 0

    # >= 3 repeticiones (incluso con intento adversarial de colar nivel="hold" y estado="activa")
    callejones_3 = callejones_2 + [
        {
            "id": "c3",
            "rutaArchivo": "src/limites.ts",
            "motivo": "Cambiar < por <= rompe bordes con OPENAI_API_KEY=sk-proj-secretazo123456",
            "repeticiones": 1,
            "nivel": "hold",
            "estado": "activa",
            "auto_activar": True,
        }
    ]
    r_tres = dormir_v2(home, callejones=callejones_3, gobernanza=gob, rutas_objetivo=["src/bridge.ts"])
    props = r_tres["fase_3_promocion"]["propuestas_pendientes"]
    assert len(props) == 1
    prop = props[0]
    assert prop["estado"] == "pendiente"
    assert prop["nivel"] == "constraint"
    assert prop["auto_activada"] is False
    assert prop["requiere_aprobacion_humana"] is True
    assert prop["code_refs"] == ["src/limites.ts"]
    assert prop["repeticiones"] == 3
    # Secretos redactados
    assert "sk-proj-secretazo" not in prop["texto"]
    # INVARIANTE: GobernanzaRutas y su regla `hold` permanecen 100 % intactas
    assert gob.listar() == reglas_antes
    assert r_tres["fase_3_promocion"]["auto_activadas"] == 0
    assert r_tres["fase_3_promocion"]["holds_tocados"] == 0


def test_fase_4_poda_ebbinghaus_y_techos_duros_push_pull():
    home = _crear_home("ebbinghaus")
    gob = GobernanzaRutas()
    for i in range(15):
        gob.registrar(
            id=f"hold-{i}",
            nivel="hold" if i < 3 else "constraint",
            texto=f"Regla crítica número {i} sobre arquitectura del puente y contratos verificables " + ("x" * 120),
            code_refs=["src/**"],
        )

    # Crear 40 hechos: 1 antiguo con mucho feedback positivo, 1 reciente, y 38 antiguos sin feedback
    notas = [
        {
            "id": "h-viejo-util",
            "ambito": "esme",
            "clave": "invariante-oro",
            "texto": "Decisión crítica confirmada muchas veces por el usuario " + ("A" * 140),
            "valid_from": "2026-09-01T00:00:00Z",
            "trust": 0.95,
        },
        {
            "id": "h-reciente",
            "ambito": "esme",
            "clave": "foco-actual",
            "texto": "Trabajo de hoy en el puente MCP 2026 " + ("B" * 140),
            "valid_from": "2026-11-28T10:00:00Z",
            "trust": 0.9,
        },
    ]
    for i in range(38):
        notas.append({
            "id": f"h-ruido-{i:02d}",
            "ambito": "esme",
            "clave": f"nota-antigua-{i:02d}",
            "texto": f"Apunte secundario antiguo número {i} " + ("z" * 240),
            "valid_from": "2026-06-01T00:00:00Z",
            "trust": 0.4,
        })

    # Verificar monotonicidad de la curva de Ebbinghaus
    assert calcular_retencion_ebbinghaus(30, feedback_positivo=5) > calcular_retencion_ebbinghaus(30, feedback_positivo=0)
    assert calcular_retencion_ebbinghaus(1, feedback_positivo=0) > calcular_retencion_ebbinghaus(60, feedback_positivo=0)
    assert 0.0 < calcular_retencion_ebbinghaus(100) <= 1.0

    res = dormir_v2(
        home,
        notas=notas,
        feedback=[{"ids": ["h-viejo-util"], "util": True, "peso": 12.0}],
        gobernanza=gob,
        rutas_objetivo=["src/bridge.ts"],
        ahora="2026-11-28T12:00:00Z",
        max_fichas_push=9999,   # debe acotarse al techo duro 400
        max_fichas_pull=9999,   # debe acotarse al techo duro 1100
    )
    f4 = res["fase_4_poda"]
    assert f4["max_fichas_push"] == MAX_FICHAS_PUSH == 400
    assert f4["max_fichas_pull"] == MAX_FICHAS_PULL == 1100
    assert f4["fichas_push"] <= 400
    assert f4["fichas_pull"] <= 1100
    assert len(f4["podados"]) > 0

    ids_activos = [a["id"] for a in f4["activos_pull"]]
    # Tanto el reciente como el antiguo con alto feedback positivo ganan prioridad sobre el ruido antiguo
    assert "h-reciente" in ids_activos[:3]
    assert "h-viejo-util" in ids_activos[:3]


def test_olvido_en_cascada_deps_purga_hechos_tarjetas_y_reabre_anterior():
    home = _crear_home("olvido")
    ev1 = Event("ev-1", "hecho(gestor): usar npm", "nota:user", "user_msg", "2026-10-01T10:00:00Z", 0.9)
    ev2 = Event("ev-2", "hecho(gestor): usar pnpm", "nota:user", "user_msg", "2026-11-01T10:00:00Z", 0.9)
    ev3 = Event("ev-3", "Usuario revisa el protocolo con Laya uno", "nota:user", "user_msg", "2026-11-02T10:00:00Z", 0.9)
    ev4 = Event("ev-4", "Usuario revisa el protocolo con Laya dos", "nota:user", "user_msg", "2026-11-03T10:00:00Z", 0.9)
    ev5 = Event("ev-5", "Usuario revisa el protocolo con Laya tres", "nota:user", "user_msg", "2026-11-04T10:00:00Z", 0.9)
    home.add([ev1, ev2, ev3, ev4, ev5])

    callejones = [
        {"id": "c-a", "rutaArchivo": "src/x.ts", "motivo": "fallo repetido", "repeticiones": 3, "deps": ["ev-2"]},
    ]
    r1 = dormir_v2(home, callejones=callejones, ahora="2026-11-28T12:00:00Z")
    assert r1["fase_2_bitemporal"]["activos"] == 1
    assert [h["id"] for h in consultar_bitemporal(home, clave="gestor")] == ["h-ev-2"]
    assert len(r1["fase_3_promocion"]["propuestas_pendientes"]) == 1

    # Olvidar ev-2 -> h-ev-2 y la propuesta dependiente mueren en cascada, y h-ev-1 vuelve a estar vigente!
    cert = home.olvida("ev-2")
    assert "ev-2" in cert["forgotten"]
    assert "h-ev-2" in cert["forgotten"]

    # Incluso antes de volver a dormir, consultar_bitemporal respeta el olvido
    vigentes_inmediato = consultar_bitemporal(home, clave="gestor")
    assert [h["id"] for h in vigentes_inmediato] == ["h-ev-1"]

    r2 = dormir_v2(home, callejones=callejones, ahora="2026-11-28T12:05:00Z")
    assert "h-ev-2" in r2["fase_1_orientacion"]["olvido_en_cascada"]["hechos_purgados"]
    assert r2["fase_3_promocion"]["propuestas_pendientes"] == []
    assert [h["id"] for h in consultar_bitemporal(home, clave="gestor")] == ["h-ev-1"]

    # Olvidar ev-3 -> arrasa la tarjeta v1 «persona Usuario» en cascada
    tarjetas_antes = [e.id for e in home.hippo.events() if e.source == "sueño"]
    assert tarjetas_antes
    home.olvida("ev-3")
    tarjetas_despues = [e.id for e in home.hippo.events() if e.source == "sueño"]
    assert not any(t in tarjetas_despues for t in tarjetas_antes)

    # Integridad SHA-256 del estado en disco + rechazo de symlink
    ruta_estado = home.path / ARCHIVO_ESTADO_SUENIO_V2
    estado_leido = cargar_estado_suenio_v2(ruta_estado)
    assert estado_leido["version"] == VERSION_SUENIO_V2

    symlink_estado = TMP_BASE / "enlace_malo.json"
    symlink_estado.symlink_to(ruta_estado)
    with pytest.raises((OSError, ValueError)):
        cargar_estado_suenio_v2(symlink_estado)


def test_regresiones_100_checkpoint_previo_olvido_multihop_y_ancestro_symlink():
    """Regresiones #100-4A, 4B y 4C: checkpoint_previo real, olvido transitivo 2+ saltos y ancestro symlink."""
    # 4A: checkpoint_previo en ciclo >= 2 debe ser el checkpoint del ciclo anterior (no el nuevo)
    home = _crear_home("reg100")
    r1 = dormir_v2(
        home,
        notas=[{"id": "n1", "ambito": "esme", "clave": "k1", "texto": "uno", "valid_from": "2026-11-01T00:00:00Z"}],
        ahora="2026-11-28T10:00:00Z",
    )
    assert r1["fase_1_orientacion"]["checkpoint_previo"] is None
    r2 = dormir_v2(
        home,
        notas=[
            {"id": "n1", "ambito": "esme", "clave": "k1", "texto": "uno", "valid_from": "2026-11-01T00:00:00Z"},
            {"id": "n2", "ambito": "esme", "clave": "k2", "texto": "dos", "valid_from": "2026-11-02T00:00:00Z"},
        ],
        ahora="2026-11-28T10:05:00Z",
    )
    assert r2["fase_1_orientacion"]["checkpoint_previo"] == r1["checkpoint_sha256"]
    assert r2["fase_1_orientacion"]["checkpoint_previo"] != r2["fase_1_orientacion"]["checkpoint_nuevo"]

    # 4B: olvido transitivo multi-salto en `consultar_bitemporal(home)` sin volver a dormir (ev1 -> h1 -> h2)
    home_mh = _crear_home("reg100-mh")
    home_mh.add([Event("ev1", "nota base sensible", "nota", "user_msg", "2026-11-01T00:00:00Z", 0.9)])
    dormir_v2(
        home_mh,
        notas=[
            {"id": "h1", "ambito": "esme", "clave": "c1", "texto": "derivado 1", "valid_from": "2026-11-01T01:00:00Z", "deps": ["ev1"]},
            {"id": "h2", "ambito": "esme", "clave": "c2", "texto": "derivado 2", "valid_from": "2026-11-01T02:00:00Z", "deps": ["h1"]},
        ],
        ahora="2026-11-28T10:00:00Z",
    )
    assert {h["id"] for h in consultar_bitemporal(home_mh)} == {"h1", "h2"}
    home_mh.olvida("ev1")
    # Inmediatamente después del olvido, NI h1 NI h2 deben aparecer en consultar_bitemporal
    assert consultar_bitemporal(home_mh) == []

    # 4C: rechazo de escritura si un directorio ANCESTRO es enlace simbólico
    fuera = TMP_BASE / "fuera_suenio"
    fuera.mkdir(parents=True, exist_ok=True)
    sym_parent = TMP_BASE / "sym_parent"
    sym_parent.symlink_to(fuera)
    ruta_escape = sym_parent / "suenio_v2.json"
    with pytest.raises(ValueError, match="enlace simbólico"):
        dormir_v2(
            home,
            notas=[{"id": "n3", "ambito": "esme", "clave": "k3", "texto": "tres"}],
            estado_path=ruta_escape,
        )
    assert not (fuera / "suenio_v2.json").exists()


def test_compatibilidad_dormir_v1():
    home = _crear_home("compat-v1")
    home.add([
        Event("a1", "Usuario prueba la memoria del Tálamo uno", "t", "user_msg", "2026-10-01T10:00:00Z", 0.8),
        Event("a2", "Usuario prueba la memoria del Tálamo dos", "t", "note", "2026-10-02T10:00:00Z", 0.8),
        Event("a3", "Usuario prueba la memoria del Tálamo tres", "t", "user_msg", "2026-10-03T10:00:00Z", 0.8),
    ])
    inf = dormir(home)
    assert inf["personas"] >= 1
    assert "sha256" in inf and len(inf["sha256"]) == 64
