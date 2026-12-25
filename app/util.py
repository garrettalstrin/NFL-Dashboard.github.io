"""Small helpers. No browser code here, so everything can be tested."""


def esc(value):
    """Make text safe to put inside HTML."""
    text = "" if value is None else str(value)
    for a, b in (("&", "&amp;"), ("<", "&lt;"), (">", "&gt;"),
                 ('"', "&quot;"), ("'", "&#39;")):
        text = text.replace(a, b)
    return text


def number(value):
    """Convert to float, or None if it is not a number."""
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def days_from_civil(y, m, d):
    """Days since 1970-01-01."""
    y -= m <= 2
    era = y // 400
    yoe = y - era * 400
    doy = (153 * (m + (-3 if m > 2 else 9)) + 2) // 5 + d - 1
    return era * 146097 + yoe * 365 + yoe // 4 - yoe // 100 + doy - 719468


def civil_from_days(z):
    z += 719468
    era = z // 146097
    doe = z - era * 146097
    yoe = (doe - doe // 1460 + doe // 36524 - doe // 146096) // 365
    doy = doe - (365 * yoe + yoe // 4 - yoe // 100)
    mp = (5 * doy + 2) // 153
    m = mp + (3 if mp < 10 else -9)
    return yoe + era * 400 + (m <= 2), m, doy - (153 * mp + 2) // 5 + 1


def parse_time(text):
    """'2026-12-25T18:00Z' -> seconds since 1970 (UTC), or None."""
    try:
        y, m, d = int(text[0:4]), int(text[5:7]), int(text[8:10])
        return days_from_civil(y, m, d) * 86400 + int(text[11:13]) * 3600 + int(text[14:16]) * 60
    except (TypeError, ValueError, IndexError):
        return None


def date_text(seconds):
    y, m, d = civil_from_days(int(seconds) // 86400)
    return "%04d-%02d-%02d" % (y, m, d)


def cents(price):
    """0.535 -> '53.5¢'"""
    if price is None:
        return "–"
    tenths = int(price * 1000 + 0.5)
    whole, part = tenths // 10, tenths % 10
    return "%d.%d¢" % (whole, part) if part else "%d¢" % whole


def signed(line):
    if line is None:
        return ""
    text = ("%g" % abs(line))
    return "PK" if line == 0 else ("+" if line > 0 else "−") + text


def money(value):
    value = value or 0
    if value >= 1000000:
        return "$%.1fM" % (value / 1000000)
    if value >= 1000:
        return "$%dK" % (value // 1000)
    return "$%d" % value
