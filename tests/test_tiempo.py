"""Cuándo deja de valer lo que se dice con fecha («tengo examen mañana»): daimon/tiempo.py.

Las frases las escribió quien escribió las reglas, así que no miden lo bien que acierta con frases de verdad: fijan lo
que tiene que pasar y, sobre todo, lo que NO (una decisión de «hoy» que vale para siempre no puede caducar esta noche).
"""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from daimon.tiempo import vence_de

UTC = timezone.utc
MIERCOLES = datetime(2026, 11, 11, 10, 0, tzinfo=UTC)     # miércoles 11-nov-2026, 10:00


def fin(dia: str, tz=UTC) -> datetime:
    """El final de ese día (23:59:59) en la zona dada, en UTC."""
    y, m, d = (int(x) for x in dia.split("-"))
    return datetime(y, m, d, 23, 59, 59, tzinfo=tz).astimezone(UTC)


CADUCAN = [
    # en español
    ("Tengo examen mañana", "2026-11-12"),
    ("Hoy trabajo desde casa", "2026-11-11"),
    ("Esta tarde no estoy", "2026-11-11"),
    ("Pasado mañana hay demo con el cliente", "2026-11-13"),
    ("Esta semana estoy con el login", "2026-11-15"),
    ("La semana que viene estoy de vacaciones", "2026-11-22"),
    ("La próxima semana no hay reuniones", "2026-11-22"),
    ("Este mes el presupuesto está congelado", "2026-11-30"),
    ("El mes que viene cambiamos de servidor", "2026-12-31"),
    ("Hasta el viernes no se despliega nada", "2026-11-13"),
    ("Estoy de vacaciones hasta el lunes", "2026-11-16"),
    ("Hasta el miércoles la rama main está congelada", "2026-11-18"),   # hoy es miércoles: el que viene
    ("Hasta el 20 de noviembre la API va en beta", "2026-11-20"),
    ("Hasta el 5 de enero la oficina está cerrada", "2027-01-05"),
    ("Hasta fin de mes usamos el plan gratis", "2026-11-30"),
    ("Hasta final de año no hay contrataciones", "2026-12-31"),
    ("Durante dos semanas el servidor de pruebas está en mantenimiento", "2026-11-25"),
    ("Los próximos 3 días estoy fuera", "2026-11-14"),
    ("Antes del 1 de diciembre hay que entregar el informe", "2026-12-01"),
    ("La demo es el 20 de noviembre", "2026-11-20"),
    ("El próximo viernes es la revisión", "2026-11-20"),          # en la duda, el de la semana que viene
    ("El servidor nuevo llega el jueves que viene", "2026-11-19"),
    ("De aquí al viernes estoy con el informe", "2026-11-13"),
    ("Hasta el 15/12 la API va lenta", "2026-12-15"),
    ("Nos dijeron que hasta el viernes no hay presupuesto", "2026-11-13"),
    ("Este fin de semana el servidor se apaga", "2026-11-15"),
    ("Hasta mañana el despliegue va a mano", "2026-11-12"),
    ("Mañana estaré fuera de la oficina", "2026-11-12"),          # el futuro («estaré») no es pasado
    ("La beta acaba el 2026-12-15", "2026-12-15"),
    # en inglés
    ("I have an exam tomorrow", "2026-11-12"),
    ("Out of office until Friday", "2026-11-13"),
    ("Until November 20 the API is in beta", "2026-11-20"),
    ("For two weeks the staging server is down", "2026-11-25"),
    ("Next week I'm on holiday", "2026-11-22"),
    ("This week I'm on the login", "2026-11-15"),
    ("The release is on Nov 20", "2026-11-20"),
    ("The demo is next Friday", "2026-11-20"),
    ("Code freeze until 12/15", "2026-12-15"),
    ("Tonight the database gets migrated", "2026-11-11"),
    ("Keep the free plan until the end of the month", "2026-11-30"),
    ("The report is due by December 1", "2026-12-01"),
]

NO_CADUCAN = [
    "Usa pnpm, no npm",
    "Siempre desplegamos los viernes",
    "Cada mañana se hace copia de seguridad",
    "Los lunes hay reunión de equipo",
    "Por la mañana el servidor va más lento",
    "Hoy en día usamos React",
    "Ayer decidimos usar pnpm",
    "Hoy decidí cambiar a pnpm",
    "Esta semana aprendí que el deploy necesita la VPN",
    "Hemos migrado a pnpm esta semana",
    "Hoy se cayó el servidor de pruebas",
    "Desde el lunes usamos pnpm",
    "A partir de mañana los PR van a main",
    "El cumpleaños de Ana es el 20 de noviembre",
    "El 3 de noviembre lanzamos la beta",
    "Lanzamiento de la beta: 2026-10-01",                          # una fecha que ya pasó no vence nada
    "La semana pasada se cayó el servidor",
    "El día de mañana esto habrá que reescribirlo",
    "El viernes hablamos de la arquitectura del motor",
    "Every Friday we deploy",
    "We decided yesterday to use pnpm",
    "Today I learned that the deploy needs the VPN",
    "Nowadays we use React",
    "Starting tomorrow PRs go to main",
    "Since Monday we use pnpm",
    "The meeting was moved to Friday",
    "Our anniversary is on November 20",
]


@pytest.mark.parametrize("frase,dia", CADUCAN)
def test_lo_que_se_dice_con_fecha_caduca_al_acabar_ese_dia(frase, dia):
    r = vence_de(frase, MIERCOLES, UTC)
    assert r is not None, frase
    assert r[0] == fin(dia), (frase, r)
    assert r[1]                                           # y dice por qué: la expresión que lo fija


@pytest.mark.parametrize("frase", NO_CADUCAN)
def test_lo_que_vale_para_siempre_o_ya_paso_no_caduca(frase):
    assert vence_de(frase, MIERCOLES, UTC) is None, frase


def test_si_hay_varias_manda_la_mas_lejana():
    # en la duda, que siga valiendo: caducar antes de tiempo pierde algo; tarde, solo lo arrastra un poco más
    r = vence_de("Mañana empiezo y hasta el viernes estoy con la migración", MIERCOLES, UTC)
    assert r[0] == fin("2026-11-13")


def test_el_dia_acaba_en_tu_zona_no_en_utc():
    madrid = ZoneInfo("Europe/Madrid")
    tarde = datetime(2026, 11, 11, 23, 30, tzinfo=UTC)            # ya es jueves en Madrid (00:30)
    assert vence_de("Tengo examen mañana", tarde, madrid)[0] == fin("2026-11-13", madrid)
    assert vence_de("Tengo examen mañana", tarde, UTC)[0] == fin("2026-11-12")


def test_sin_texto_o_con_fecha_que_no_existe_no_se_inventa():
    assert vence_de("", MIERCOLES, UTC) is None
    assert vence_de("Hasta el 31 de febrero no hay cambios", MIERCOLES, UTC) is None
