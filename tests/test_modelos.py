"""La Lente se baja una vez (316 MB). Mientras baja, quien espera tiene que ver que avanza."""
import sys
import time
import types
from pathlib import Path


def _hub_falso(monkeypatch, escribir):
    monkeypatch.setitem(sys.modules, "huggingface_hub", types.SimpleNamespace(snapshot_download=escribir))


def test_mientras_baja_cuenta_lo_que_lleva(monkeypatch, tmp_path):
    """Sin esto, una descarga lenta parecía un cerebro colgado: la app lo daba por muerto a los 120 s de silencio."""
    from daimon import modelos

    def snapshot_download(repo_id, local_dir, allow_patterns):
        d = Path(local_dir); (d / "onnx").mkdir(parents=True, exist_ok=True)
        (d / "onnx" / "model_quantized.onnx").write_bytes(b"x" * 3 * 1024 * 1024)
        time.sleep(0.4)
        (d / "tokenizer.json").write_text("{}")
    _hub_falso(monkeypatch, snapshot_download)
    avisos: list[str] = []
    modelos.bajar_modelo("embeddinggemma-300m", destino=tmp_path / "lente", progreso=avisos.append, cada=0.1)
    assert any("3 MB de unos 316" in a for a in avisos), avisos
    assert avisos[-1].startswith("Lente lista")
    assert (tmp_path / "lente" / "tokenizer.json").exists()


def test_si_la_descarga_falla_no_queda_nada_a_medias_ni_un_hilo_contando(monkeypatch, tmp_path):
    import threading
    from daimon import modelos

    def snapshot_download(repo_id, local_dir, allow_patterns):
        Path(local_dir).mkdir(parents=True, exist_ok=True)
        raise OSError("403 Forbidden")
    _hub_falso(monkeypatch, snapshot_download)
    antes = threading.active_count()
    try:
        modelos.bajar_modelo("embeddinggemma-300m", destino=tmp_path / "lente", progreso=lambda m: None, cada=0.05)
    except OSError:
        pass
    else:
        raise AssertionError("tenía que fallar")
    time.sleep(0.2)
    assert threading.active_count() == antes
    assert not (tmp_path / "lente").exists()
