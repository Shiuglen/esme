"""Pruebas del CLI seguro `daimon/puente_estudio.py` (Ronda 12):
- Bloqueo duro fail-closed de `/home/usuario/esme/data/mente_v2`, `~/.config/Esme/mente`, `~/rea`, `~/.ssh`,
  traversal `..` y enlaces simbólicos (tanto en `--ruta-datos` como en archivos internos `O_NOFOLLOW`).
- Interoperabilidad JSONL + `gobernanza_rutas.json` + `suenio_v2.json`.
- `--accion grafo`, `--accion buscar` (`hold > constraint > context`) y `--accion suenio` conectado a
  `daimon.suenio.reescalar_homeostatico_shy` preservando 100 % `hold`, `constraint` y `bajaFrecuenciaCritica`.
- Cero importaciones pesadas (`numpy`, `onnx`, `mcp`) y escritura atómica `0600`.
"""
from __future__ import annotations

import hashlib
import json
import os
import stat
import subprocess
import sys
from pathlib import Path

import pytest

from daimon.gobernanza_rutas import GOBERNANZA_ARCHIVO, GobernanzaRutas
from daimon.puente_estudio import (
    ARCHIVO_ARISTAS_JSONL,
    ARCHIVO_NODOS_JSONL,
    ARCHIVO_SUENIO_JSON,
    RutaProhibidaError,
    _json_canonico,
    ejecutar_buscar,
    ejecutar_grafo,
    ejecutar_suenio,
    validar_ruta_datos_estudio,
)


def _sellar_nodo(datos: dict) -> dict:
    sin_sha = {k: v for k, v in datos.items() if k != "sha256" and v is not None}
    sha = hashlib.sha256(f"esme-nodo-mente-v1\n{_json_canonico(sin_sha)}".encode("utf-8")).hexdigest()
    return {**sin_sha, "sha256": sha}


def _escribir_nodos_0600(dir_datos: Path, nodos: list[dict]) -> None:
    ruta = dir_datos / ARCHIVO_NODOS_JSONL
    contenido = "\n".join(_json_canonico(_sellar_nodo(n)) for n in nodos) + "\n"
    ruta.write_text(contenido, encoding="utf-8")
    os.chmod(ruta, 0o600)


def _run_cli(*args: str) -> subprocess.CompletedProcess[str]:
    raiz_repo = Path(__file__).resolve().parent.parent
    env = {**os.environ, "PYTHONPATH": str(raiz_repo)}
    return subprocess.run(
        [sys.executable, "-m", "daimon.puente_estudio", *args],
        cwd=str(raiz_repo),
        env=env,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )


def test_bloqueo_fail_closed_mente_v2_rea_ssh_traversal_y_symlinks(tmp_path: Path):
    home = Path(os.path.expanduser("~"))
    prohibidas = [
        "/home/usuario/esme/data/mente_v2",
        "/home/usuario/esme/data/mente_v2/sub",
        str(home / ".config" / "Esme" / "mente"),
        "~/.config/Esme/mente",
        "~/rea",
        str(home / "rea" / "privado"),
        "~/.ssh",
        str(home / ".ssh"),
        "/etc",
        "/",
        str(home),
        str(tmp_path / ".." / "mente_v2"),
        str(tmp_path / "sub" / "mente_v2"),
    ]
    for ruta in prohibidas:
        with pytest.raises(RutaProhibidaError):
            validar_ruta_datos_estudio(ruta)

    # CLI devuelve código 2 y JSON `ok: false` sin tocar mente_v2
    proc = _run_cli("--ruta-datos", "/home/usuario/esme/data/mente_v2", "--accion", "grafo")
    assert proc.returncode == 2
    salida = json.loads(proc.stdout)
    assert salida["ok"] is False
    assert salida["codigo"] == "ruta-prohibida"

    # Symlink apuntando a mente_v2 -> bloqueado por CLI
    sym_mente = tmp_path / "enlace_mente"
    sym_mente.symlink_to("/home/usuario/esme/data/mente_v2")
    proc_sym = _run_cli("--ruta-datos", str(sym_mente), "--accion", "grafo")
    assert proc_sym.returncode == 2
    assert json.loads(proc_sym.stdout)["ok"] is False

    # Symlink interno en archivo JSONL (`O_NOFOLLOW`) -> bloqueado
    dir_aislado = tmp_path / "aislado_sym_interno"
    dir_aislado.mkdir(mode=0o700)
    externo = tmp_path / "externo.jsonl"
    externo.write_text("", encoding="utf-8")
    os.chmod(externo, 0o600)
    (dir_aislado / ARCHIVO_NODOS_JSONL).symlink_to(externo)
    with pytest.raises(RutaProhibidaError):
        ejecutar_grafo(dir_aislado)


def test_cli_grafo_buscar_y_suenio_shy_integrado_con_gobernanza(tmp_path: Path):
    dir_datos = tmp_path / "estudio_vivo"
    dir_datos.mkdir(mode=0o700)

    nodos = [
        {
            "id": "mem-hold-1",
            "texto": "Jamás abrir mente_v2 de producción desde pruebas",
            "nivel": "hold",
            "dominio": "seguridad",
            "validoDesde": "2026-11-20T10:00:00.000Z",
            "confianza": 1.0,
            "origen": "estudio",
        },
        {
            "id": "mem-const-1",
            "texto": "Exigir pruebas deterministas sobre carpeta temporal aislada",
            "nivel": "constraint",
            "dominio": "pruebas",
            "validoDesde": "2026-11-21T10:00:00.000Z",
            "confianza": 0.9,
            "origen": "estudio",
        },
        {
            "id": "mem-fiscal-1",
            "texto": "Cierre fiscal trimestral modelo 303 obligatorio",
            "nivel": "context",
            "dominio": "finanzas",
            "validoDesde": "2026-11-22T10:00:00.000Z",
            "confianza": 0.9,
            "origen": "estudio",
            "bajaFrecuenciaCritica": True,
        },
        {
            "id": "mem-ctx-a",
            "texto": "Nota temporal de pruebas sobre pruebas aisladas en borrador A",
            "nivel": "context",
            "dominio": "pruebas",
            "validoDesde": "2026-11-23T10:00:00.000Z",
            "confianza": 0.8,
            "origen": "estudio",
        },
        {
            "id": "mem-ctx-b",
            "texto": "Nota temporal de pruebas sobre pruebas aisladas en borrador B",
            "nivel": "context",
            "dominio": "pruebas",
            "validoDesde": "2026-11-24T10:00:00.000Z",
            "confianza": 0.8,
            "origen": "estudio",
        },
    ]
    _escribir_nodos_0600(dir_datos, nodos)

    # Añadir también una regla en `gobernanza_rutas.json` para verificar integración
    gob = GobernanzaRutas(dir_datos / GOBERNANZA_ARCHIVO)
    gob.registrar(
        id="reg-01",
        nivel="hold",
        texto="Prohibido exponer tokens Bearer en logs",
        code_refs=["nueva/harness/src/**"],
        fuente="auditoria",
    )

    # 1. `--accion grafo` vía CLI
    p_grafo = _run_cli("--ruta-datos", str(dir_datos), "--accion", "grafo")
    assert p_grafo.returncode == 0, p_grafo.stderr
    res_grafo = json.loads(p_grafo.stdout)
    assert res_grafo["ok"] is True
    assert res_grafo["estadisticas"]["totalNodos"] == 6
    assert res_grafo["estadisticas"]["porNivel"]["hold"] == 2

    # 2. `--accion buscar` prioriza `hold`/`constraint` sobre `context`
    p_buscar = _run_cli("--ruta-datos", str(dir_datos), "--accion", "buscar", "--consulta", "pruebas aisladas", "--limite", "5")
    assert p_buscar.returncode == 0
    res_buscar = json.loads(p_buscar.stdout)
    assert res_buscar["ok"] is True
    assert res_buscar["resultados"][0]["nodo"]["nivel"] in ("hold", "constraint")

    # 3. `--accion suenio` ejecuta SHY v3 real preservando inmunes bit a bit y sellando recibo SHA-256
    # Inmunes: hold(1.0) + gob-hold(1.0) + const(0.9) + fiscal(0.9) = 3.8; escalables = 0.8 + 0.8 = 1.6 -> total 5.4
    # Con presupuesto = 4.2 -> cupo escalable = 0.4 -> cada context baja de 0.8 a 0.2!
    p_suenio = _run_cli(
        "--ruta-datos",
        str(dir_datos),
        "--accion",
        "suenio",
        "--presupuesto",
        "4.2",
        "--ahora",
        "2026-11-29T15:00:00Z",
    )
    assert p_suenio.returncode == 0, p_suenio.stdout + p_suenio.stderr
    res_suenio = json.loads(p_suenio.stdout)
    assert res_suenio["ok"] is True
    informe = res_suenio["informe"]
    assert len(informe["reciboSha256"]) == 64
    assert informe["shy"]["presupuestoCumplido"] is True
    assert set(informe["shy"]["inmunesPreservados"]) >= {"mem-hold-1", "mem-const-1", "mem-fiscal-1", "gob-reg-01"}
    assert set(informe["shy"]["reescalados"]) == {"mem-ctx-a", "mem-ctx-b"}

    # Comprobar que los pesos persistidos en disco respetaron inmunidad y permisos 0600
    assert stat.S_IMODE(os.stat(dir_datos / ARCHIVO_NODOS_JSONL).st_mode) == 0o600
    assert stat.S_IMODE(os.stat(dir_datos / ARCHIVO_SUENIO_JSON).st_mode) == 0o600

    post = ejecutar_grafo(dir_datos)
    por_id = {n["id"]: n for n in post["nodos"]}
    assert por_id["mem-hold-1"]["confianza"] == 1
    assert por_id["mem-const-1"]["confianza"] == 0.9
    assert por_id["mem-fiscal-1"]["confianza"] == 0.9
    assert por_id["mem-ctx-a"]["confianza"] == pytest.approx(0.2, abs=1e-4)
    assert por_id["mem-ctx-b"]["confianza"] == pytest.approx(0.2, abs=1e-4)


def test_puente_estudio_stdlib_ligero_sin_numpy_ni_onnx():
    raiz_repo = Path(__file__).resolve().parent.parent
    codigo = (
        "import sys, daimon.puente_estudio; "
        "pesados = [m for m in ('numpy', 'onnxruntime', 'mcp', 'torch') if m in sys.modules]; "
        "assert not pesados, f'módulos pesados cargados: {pesados}'; "
        "print('STDLIB_OK')"
    )
    proc = subprocess.run(
        [sys.executable, "-c", codigo],
        cwd=str(raiz_repo),
        env={**os.environ, "PYTHONPATH": str(raiz_repo)},
        capture_output=True,
        text=True,
        timeout=10,
        check=True,
    )
    assert "STDLIB_OK" in proc.stdout


def _sellar_arista(datos: dict) -> dict:
    sin_sha = {k: v for k, v in datos.items() if k != "sha256" and v is not None}
    sha = hashlib.sha256(f"esme-arista-mente-v1\n{_json_canonico(sin_sha)}".encode("utf-8")).hexdigest()
    return {**sin_sha, "sha256": sha}


def test_regresiones_260_1_y_6_home_spoof_ciclos_esquema_iso_y_nan(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    # #260-1: HOME manipulado NO burla `.config/Esme/mente`, `.claude`, `.docker`, `claves.env` ni `/var/tmp`
    monkeypatch.setenv("HOME", str(tmp_path / "fakehome"))
    for ruta in (
        tmp_path / "victim" / ".config" / "Esme" / "mente",
        tmp_path / "proj" / ".claude",
        tmp_path / "proj" / ".docker",
        tmp_path / "proj" / ".npmrc",
        tmp_path / "proj" / ".netrc",
        tmp_path / "proj" / ".git-credentials",
        tmp_path / "proj" / "claves.env",
        Path("/var/tmp"),
        Path("/var"),
        Path("/usr"),
    ):
        with pytest.raises(RutaProhibidaError):
            validar_ruta_datos_estudio(ruta)

    # #260-6A: Nodo firmado con `hold` archivado, `confianza: 999` o `campoExtra` -> RECHAZADO
    casos_invalidos = [
        {
            "id": "mem-bad-1",
            "texto": "Hold archivado ilegal",
            "nivel": "hold",
            "dominio": "seguridad",
            "validoDesde": "2026-11-29T10:00:00Z",
            "confianza": 1,
            "origen": "test",
            "archivado": True,
        },
        {
            "id": "mem-bad-2",
            "texto": "Confianza fuera de rango",
            "nivel": "context",
            "dominio": "general",
            "validoDesde": "2026-11-29T10:00:00Z",
            "confianza": 999.0,
            "origen": "test",
        },
        {
            "id": "mem-bad-3",
            "texto": "Campo extra inyectado",
            "nivel": "context",
            "dominio": "general",
            "validoDesde": "2026-11-29T10:00:00Z",
            "confianza": 0.5,
            "origen": "test",
            "campoExtra": "evil",
        },
    ]
    for idx, mal in enumerate(casos_invalidos):
        d = tmp_path / f"mal_nodo_{idx}"
        d.mkdir(mode=0o700)
        _escribir_nodos_0600(d, [mal])
        with pytest.raises(ValueError):
            ejecutar_grafo(d)

    # #260-6B: Ciclo firmado `reemplaza` m1 -> m2 -> m1 -> rechazado en `ejecutar_grafo` y `ejecutar_suenio`
    d_ciclo = tmp_path / "dir_ciclo"
    d_ciclo.mkdir(mode=0o700)
    aristas_ciclo = [
        _sellar_arista({"id": "ar-1", "origen": "m1", "destino": "m2", "tipo": "reemplaza", "creadaEn": "2026-11-29T10:00:00Z"}),
        _sellar_arista({"id": "ar-2", "origen": "m2", "destino": "m1", "tipo": "reemplaza", "creadaEn": "2026-11-29T10:00:00Z"}),
    ]
    ruta_ar = d_ciclo / ARCHIVO_ARISTAS_JSONL
    ruta_ar.write_text("\n".join(_json_canonico(a) for a in aristas_ciclo) + "\n", encoding="utf-8")
    os.chmod(ruta_ar, 0o600)
    with pytest.raises(ValueError, match="ciclo"):
        ejecutar_grafo(d_ciclo)
    with pytest.raises(ValueError, match="ciclo"):
        ejecutar_suenio(d_ciclo)

    # #260-6C: `--ahora "NO-ES-FECHA-ISO"` y `--presupuesto nan` rechazados fail-closed
    d_ok = tmp_path / "dir_ok_iso"
    d_ok.mkdir(mode=0o700)
    with pytest.raises(ValueError, match="ISO-8601"):
        ejecutar_suenio(d_ok, ahora="NO-ES-FECHA-ISO")
    proc_iso = _run_cli("--ruta-datos", str(d_ok), "--accion", "suenio", "--ahora", "NO-ES-FECHA-ISO")
    assert proc_iso.returncode == 1
    assert json.loads(proc_iso.stdout)["ok"] is False

    proc_nan = _run_cli("--ruta-datos", str(d_ok), "--accion", "suenio", "--presupuesto", "nan")
    assert proc_nan.returncode == 1
    assert json.loads(proc_nan.stdout)["ok"] is False

