from daimon.immune import TRUST, clean, is_excluded, redact


def test_redacta_claves():
    out = redact("key sk-ant-api03-AbCdEf1234567890xyz y ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")
    assert "sk-ant" not in out and "ghp_" not in out
    assert out.count("[SECRET_REDACTED]") == 2


def test_redacta_password():
    a = redact("password: hunter2!")
    b = redact("contraseña = Clave.123")
    assert "hunter2" not in a and "Clave.123" not in b


def test_sin_exclusiones_por_defecto(monkeypatch):
    monkeypatch.delenv("ESME_EXCLUDE_PATTERNS", raising=False)
    monkeypatch.setenv("ESME_EXCLUDE_FILE", "")
    assert not is_excluded("Daimon memoria")
    assert not is_excluded("acme-corp")


def test_excluye_por_env(monkeypatch):
    monkeypatch.setenv(
        "ESME_EXCLUDE_PATTERNS",
        r"acme-corp|project[\s_-]*omega|proyecto[\s_-]*omega|198\.51\.100\.10",
    )
    for t in [
        "Proyecto acme-corp",
        "la nota de project-omega",
        "PROYECTO ÓMEGA deploy",
        "/mnt/data/acme-corp/x",
        "ssh 198.51.100.10",
    ]:
        assert is_excluded(t), t
    assert not is_excluded("Daimon memoria")


def test_excluye_por_fichero(tmp_path, monkeypatch):
    monkeypatch.delenv("ESME_EXCLUDE_PATTERNS", raising=False)
    cfg = tmp_path / "esme"
    cfg.mkdir()
    (cfg / "exclude.txt").write_text(
        "# Comentario ignorado\n\nacme-corp\nproject[\\s_-]*omega\n198\\.51\\.100\\.10\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("ESME_EXCLUDE_FILE", raising=False)
    monkeypatch.setenv("XDG_CONFIG_HOME", str(tmp_path))
    assert is_excluded("Notas de ACME-CORP")
    assert is_excluded("Deploy de Project_Omega en 198.51.100.10")
    assert not is_excluded("Daimon memoria")


def test_patron_invalido_no_rompe(monkeypatch):
    monkeypatch.setenv("ESME_EXCLUDE_PATTERNS", "sin-cerrar[abc\nacme-corp")
    assert is_excluded("literal sin-cerrar[abc")
    assert is_excluded("acme-corp")
    assert not is_excluded("texto normal")


def test_clean(monkeypatch):
    monkeypatch.setenv("ESME_EXCLUDE_PATTERNS", r"acme-corp|project[\s_-]*omega")
    assert clean("hablemos de ProjectOmega") is None
    assert clean("token: abcdefghijklmnop") == "token: [SECRET_REDACTED]"
    assert clean("hola") == "hola"


def test_trust_orden():
    assert TRUST["user"] > TRUST["file"] > TRUST["ai_verified"] > TRUST["ai"] > TRUST["web"]


def test_redacta_formatos_extra():
    casos = ["DB_PASSWORD=supersecreta1", "JWT_SECRET=abcdef123456", 'NEXTAUTH_SECRET="xyz987654321"',
             '{"password": "hunter22"}', "postgres://user:Pa55word@db.local:5432/x",
             "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----",
             "AIzaSyA1234567890abcdefghijklmnopqrstuv", "xoxb-1234567890-abcdefghij", "la contraseña es Gato.2024"]
    secretos = ["supersecreta1", "abcdef123456", "xyz987654321", "hunter22", "Pa55word", "MIIEow",
                "AIzaSyA1234567890", "xoxb-1234567890", "Gato.2024"]
    for c, s in zip(casos, secretos):
        assert s not in redact(c), c
