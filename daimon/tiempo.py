"""Cuándo deja de valer lo que se dice con fecha: «tengo examen mañana», «hasta el viernes no se despliega».

supermemory hace que estos hechos caduquen solos; Graphiti les pone `invalid_at`. Aquí se hace sin llamar a ningún
modelo: unas reglas en español y en inglés leen la expresión de tiempo y dicen hasta cuándo vale, contando desde que
se dijo y en la zona horaria de la persona (el día acaba a sus 23:59:59, no a las de Greenwich).

Lo que manda es no equivocarse hacia el lado malo. Caducar algo que valía para siempre lo saca de lo que recibe la IA;
no caducar algo que sí caducaba solo lo deja un poco más. Por eso:

- **Lo que ya pasó no caduca.** «Hoy decidí usar pnpm» es una decisión, no un estado de hoy: con un verbo en pasado
  (decidí, se cayó, hemos migrado, was, learned…) o un «ayer» no se pone fecha.
- **Lo que se repite tampoco:** siempre, cada, los lunes, cumpleaños, every, birthday…
- **Lo que empieza no acaba:** «desde el lunes usamos pnpm» dice cuándo empieza, no cuándo deja de valer.
- **En la duda, más tarde.** Si hay varias fechas, la más lejana. «El próximo viernes» o «next Friday» es el de la
  semana que viene, aunque hoy sea miércoles.
- **Una fecha suelta** («la demo es el 20 de noviembre») caduca si es futura, y no es `firme`: basta para un hecho,
  pero no convierte un apunte en hecho (podría ser un cumpleaños que se repite cada año).
"""
from __future__ import annotations

import calendar
import re
import unicodedata
from datetime import date, datetime, time, timedelta, timezone, tzinfo
from typing import NamedTuple


class Vence(NamedTuple):
    cuando: datetime   # el final del último día en que vale, en UTC
    frase: str         # la expresión que lo fija, tal como se leyó
    firme: bool        # dicho como límite («hasta», «mañana», «durante…»), no una fecha suelta


DIAS = {"lunes": 0, "martes": 1, "miercoles": 2, "jueves": 3, "viernes": 4, "sabado": 5, "domingo": 6,
        "monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6}
MESES = {"enero": 1, "febrero": 2, "marzo": 3, "abril": 4, "mayo": 5, "junio": 6, "julio": 7, "agosto": 8,
         "septiembre": 9, "setiembre": 9, "octubre": 10, "noviembre": 11, "diciembre": 12,
         "january": 1, "jan": 1, "february": 2, "feb": 2, "march": 3, "mar": 3, "april": 4, "apr": 4, "may": 5,
         "june": 6, "jun": 6, "july": 7, "jul": 7, "august": 8, "aug": 8, "september": 9, "sept": 9, "sep": 9,
         "october": 10, "oct": 10, "november": 11, "nov": 11, "december": 12, "dec": 12}
NUMEROS = {"un": 1, "una": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7,
           "ocho": 8, "nueve": 9, "diez": 10, "quince": 15, "a": 1, "an": 1, "one": 1, "two": 2, "three": 3,
           "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "fifteen": 15}

_DIA = "|".join(DIAS)
_MES = "|".join(sorted(MESES, key=len, reverse=True))
_NUM = r"\d{1,3}|" + "|".join(sorted(NUMEROS, key=len, reverse=True))
_LIMITE = r"(?:hasta|de aqui al?|until|till|through|thru|antes de|antes del|before|by|no later than)"

# Una fecha: «20 de noviembre (de 2026)», «November 20(th)(, 2026)», «20(th) (of) November», «2026-11-20».
_FECHA = (rf"(?:(?P<d1>\d{{1,2}})\s+de\s+(?P<m1>{_MES})(?:\s+de(?:l)?\s+(?P<a1>\d{{4}}))?"
          rf"|(?P<m2>{_MES})\.?\s+(?P<d2>\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(?P<a2>\d{{4}}))?"
          rf"|(?P<d3>\d{{1,2}})(?:st|nd|rd|th)?\s+(?:of\s+)?(?P<m3>{_MES})(?:,?\s+(?P<a3>\d{{4}}))?"
          rf"|(?P<iso>\d{{4}}-\d{{2}}-\d{{2}}))")

# ── lo que no caduca ──────────────────────────────────────────────────────────────────────────
_SE_REPITE = re.compile(
    r"\b(siempre|cada|todos los|todas las|nunca|a diario|diariamente|semanalmente|mensualmente|cumpleanos|"
    r"aniversario|santo|every|always|never|daily|weekly|monthly|each|birthday|birthdays|anniversary)\b"
    rf"|\blos\s+(lunes|martes|miercoles|jueves|viernes|sabados|domingos)\b"
    r"|\b(mondays|tuesdays|wednesdays|thursdays|fridays|saturdays|sundays)\b")
_HOY_EN_DIA = re.compile(r"\b(hoy en dia|hoy dia|hoy por hoy|nowadays|these days|today's)\b")
_EMPIEZA = re.compile(
    rf"\b(desde|a partir de)\s+(el|la|los|las|hoy|manana|ahora|ayer|este|esta|ese|esa|que|ya|\d|{_DIA})\b"
    rf"|\b(since|starting|as of|from now on|from (today|tomorrow|{_DIA}))\b")
_PASADO_ES = re.compile(
    r"\b(ayer|anteayer|anoche|la semana pasada|el mes pasado|el año pasado|el ano pasado)\b"
    r"|\bhace\s+(\d+|un|una|unos|unas|dos|tres|cuatro|cinco|varios|varias|poco|mucho)\b"
    r"|\b(he|has|ha|hemos|habéis|han|había|habían|hubo)\s+\w+(ado|ada|ido|ida|to|cho|so)\b"
    r"|\b\w+(aron|ieron)\b"
    r"|\b(decidimos|acordamos|aprendimos|descubrimos|elegimos|fui|fue|fuimos|fueron|hice|hizo|hicimos|tuve|tuvo|"
    r"tuvimos|dije|dijo|dijimos|vino|vine|pude|pudo|puse|puso|supe|supo|estuve|estuvo|quise|quiso|traje|trajo)\b")
_PASADO_EN = re.compile(
    r"\b(was|were|did|had|went|yesterday|ago|last (night|week|month|year)|decided|learned|learnt|found|"
    r"discovered|realized|realised|agreed|chose|moved|switched|fixed|changed|broke|crashed|happened|talked|"
    r"discussed|said|told)\b")
# Palabras con tilde al final que no son un pretérito (qué, aquí, así…), y el futuro («estaré», «iré»), que tampoco.
_NO_PRETERITO = {"qué", "porqué", "sé", "té", "fé", "café", "bebé", "josé", "puré", "comité", "cliché", "carné", "bidé",
                 "chalé", "consomé", "rosé", "olé", "esté", "dé", "aquí", "allí", "ahí", "así", "sí", "mí", "tí",
                 "rubí", "esquí", "maniquí", "colibrí", "jabalí", "israelí", "iraní", "marroquí", "dominó", "buró"}
_FUTURO = ("aré", "eré", "iré", "dré", "bré", "rré")
_TILDE_FINAL = re.compile(r"\b(\w+[éíó])\b")


def _plano(texto: str) -> str:
    """En minúsculas y sin tildes, para que «mañana», «Mañana» y «manana» sean lo mismo."""
    t = unicodedata.normalize("NFKD", texto.lower())
    return " ".join("".join(c for c in t if not unicodedata.combining(c)).split())


def ya_paso(texto: str) -> bool:
    """¿Habla de algo que ya pasó? (un pretérito, un compuesto, «ayer», was, learned…)."""
    t = texto.lower()
    if _PASADO_ES.search(t) or _PASADO_EN.search(t):
        return True
    for w in _TILDE_FINAL.findall(t):
        if w in _NO_PRETERITO or (w.endswith("é") and w.endswith(_FUTURO)):
            continue
        return True
    return False


# ── las cuentas ───────────────────────────────────────────────────────────────────────────────
def _fin_de(d: date, tz: tzinfo) -> datetime:
    return datetime.combine(d, time(23, 59, 59), tzinfo=tz).astimezone(timezone.utc)


def _fin_de_mes(d: date, mas: int = 0) -> date:
    y, m = d.year + (d.month - 1 + mas) // 12, (d.month - 1 + mas) % 12 + 1
    return date(y, m, calendar.monthrange(y, m)[1])


def _mas_meses(d: date, n: int) -> date:
    y, m = d.year + (d.month - 1 + n) // 12, (d.month - 1 + n) % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def _proximo(hoy: date, dia: int, incluido_hoy: bool) -> date:
    falta = (dia - hoy.weekday()) % 7
    if falta == 0 and not incluido_hoy:
        falta = 7
    return hoy + timedelta(days=falta)


def _num(x: str) -> int | None:
    return int(x) if x.isdigit() else NUMEROS.get(x)


def _fecha_de(m: re.Match, hoy: date, siguiente: bool) -> date | None:
    """La fecha leída. Sin año: este año, o el que viene si ya pasó y `siguiente` (un «hasta el 5 de enero» dicho en
    noviembre); si ya pasó y no, None (lo que ya pasó no caduca)."""
    try:
        if m.group("iso"):
            return date.fromisoformat(m.group("iso"))
        for i in "123":
            if m.group(f"m{i}"):
                d, mes, a = int(m.group(f"d{i}")), MESES[m.group(f"m{i}")], m.group(f"a{i}")
                if a:
                    return date(int(a), mes, d)
                f = date(hoy.year, mes, d)
                if f < hoy:
                    return date(hoy.year + 1, mes, d) if siguiente else None
                return f
    except ValueError:                      # «31 de febrero»: no se inventa una fecha
        return None
    return None


def vence_de(texto: str, desde: datetime, tz: tzinfo | None = None) -> Vence | None:
    """Hasta cuándo vale lo que dice `texto`, dicho en `desde`, o None si no lo dice (o vale para siempre)."""
    if not texto or not texto.strip():
        return None
    tz = tz or desde.astimezone().tzinfo or timezone.utc
    if desde.tzinfo is None:
        desde = desde.replace(tzinfo=timezone.utc)
    hoy = desde.astimezone(tz).date()
    s = _plano(texto)
    if _SE_REPITE.search(s) or _HOY_EN_DIA.search(s) or ya_paso(texto):
        return None
    limites = list(re.finditer(
        rf"\b{_LIMITE}\s+(?:el\s+|la\s+|the\s+)?(?:(?P<fin>fin(?:al)?(?:es)?\s+de(?:l)?\s+(?:la\s+)?(?P<que>semana|mes|ano)"
        rf"|end\s+of\s+(?:the\s+)?(?P<what>week|month|year))|(?P<dia>{_DIA})\b|{_FECHA}"
        rf"|(?P<rel>pasado manana|manana|hoy|tomorrow|today|tonight)|(?P<n1>\d{{1,2}})/(?P<n2>\d{{1,2}})(?:/(?P<n3>\d{{4}}))?\b)", s))
    if _EMPIEZA.search(s) and not limites:       # «desde el lunes…» dice cuándo empieza, no cuándo acaba
        return None

    vistos: list[tuple[date, str, bool]] = []

    def ve(d: date | None, m: re.Match, firme: bool = True) -> None:
        if d is not None and d >= hoy:
            vistos.append((d, m.group(0).strip(), firme))

    # con un límite delante: «hasta el viernes», «until November 20», «antes del 1 de diciembre», «by the end of the month»
    for m in limites:
        que = m.group("que") or m.group("what")
        if m.group("rel"):
            continue                        # «hasta mañana»: lo cuentan las reglas de los días con nombre
        if que:
            d = (hoy + timedelta(days=6 - hoy.weekday()) if que in ("semana", "week") else
                 _fin_de_mes(hoy) if que in ("mes", "month") else date(hoy.year, 12, 31))
            ve(d, m)
        elif m.group("n1"):
            # 15/12 tras «hasta» es día/mes; 12/15 tras «until», mes/día. Sin año, el próximo que llegue.
            a, b = int(m.group("n1")), int(m.group("n2"))
            d, mes = (b, a) if re.match(r"(until|till|through|thru|before|by|no later)", m.group(0)) else (a, b)
            try:
                f = date(int(m.group("n3")), mes, d) if m.group("n3") else date(hoy.year, mes, d)
                if not m.group("n3") and f < hoy:
                    f = date(hoy.year + 1, mes, d)
            except ValueError:
                continue
            ve(f, m)
        elif m.group("dia"):
            ve(_proximo(hoy, DIAS[m.group("dia")], incluido_hoy=False), m)
        else:
            ve(_fecha_de(m, hoy, siguiente=True), m)
    # cuánto dura: «durante dos semanas», «los próximos 3 días», «for two weeks», «the next 10 days»
    for m in re.finditer(rf"\b(?:durante|por|for|during|(?:los|las)\s+proxim[oa]s|(?:the\s+)?next)\s+(?P<n>{_NUM})\s+"
                         r"(?P<u>dias?|semanas?|mes(?:es)?|days?|weeks?|months?)\b", s):
        n = _num(m.group("n"))
        if not n:
            continue
        u = m.group("u")
        ve(_mas_meses(hoy, n) if u.startswith(("mes", "month")) else hoy + timedelta(days=n * (7 if u.startswith(("semana", "week")) else 1)), m)
    # días y semanas con nombre
    reglas: list[tuple[str, date]] = [
        (r"\bpasado manana\b|\bthe day after tomorrow\b", hoy + timedelta(days=2)),
        (r"(?<!\bla )(?<!\blas )(?<!\besta )(?<!\buna )(?<!\bcada )(?<!\bde )\bmanana\b|\btomorrow\b", hoy + timedelta(days=1)),
        (r"\bhoy\b|\besta (?:tarde|noche|manana)\b|\btoday\b|\btonight\b|\bthis (?:morning|afternoon|evening)\b", hoy),
        (r"\beste fin de semana\b|\bthis weekend\b|\besta semana\b|\bthis week\b", hoy + timedelta(days=6 - hoy.weekday())),
        (r"\b(?:la )?semana que viene\b|\b(?:la )?proxima semana\b|\bnext week\b", hoy + timedelta(days=13 - hoy.weekday())),
        (r"\beste mes\b|\bthis month\b", _fin_de_mes(hoy)),
        (r"\b(?:el )?mes que viene\b|\b(?:el )?proximo mes\b|\bnext month\b", _fin_de_mes(hoy, 1)),
        (r"\beste ano\b|\bthis year\b", date(hoy.year, 12, 31)),
    ]
    for patron, d in reglas:
        for m in re.finditer(patron, s):
            ve(d, m)
    for m in re.finditer(rf"\b(?:el\s+)?proximo\s+(?P<a>{_DIA})\b|\b(?P<b>{_DIA})\s+que\s+viene\b|\bnext\s+(?P<c>{_DIA})\b", s):
        lunes = hoy + timedelta(days=7 - hoy.weekday())
        ve(lunes + timedelta(days=DIAS[m.group("a") or m.group("b") or m.group("c")]), m)
    for m in re.finditer(rf"\beste\s+(?P<a>{_DIA})\b|\bthis\s+(?P<b>{_DIA})\b", s):
        ve(_proximo(hoy, DIAS[m.group("a") or m.group("b")], incluido_hoy=True), m)
    # una fecha suelta: si es futura caduca después de ese día, pero no es firme
    for m in re.finditer(_FECHA, s):
        ve(_fecha_de(m, hoy, siguiente=False), m, firme=False)

    if not vistos:
        return None
    d, frase, _ = max(vistos, key=lambda x: (x[0], x[2]))
    return Vence(_fin_de(d, tz), frase, any(f for _, _, f in vistos))


def dia_corto(cuando: str | datetime, tz: tzinfo | None = None) -> str:
    """«15-nov»: cómo se dice en el núcleo hasta cuándo vale algo."""
    if isinstance(cuando, str):
        cuando = datetime.fromisoformat(cuando.replace("Z", "+00:00"))
    if cuando.tzinfo is None:
        cuando = cuando.replace(tzinfo=timezone.utc)
    d = cuando.astimezone(tz) if tz else cuando.astimezone()
    meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
    return f"{d.day}-{meses[d.month - 1]}"
