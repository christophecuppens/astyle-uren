#!/usr/bin/env python3
"""Maak complicatie.json voor Complica: het bedrag van vandaag uit het publieke widget-topic.

De rekenregels zijn dezelfde als in de Scriptable-widgets: beginuur uit het
nieuwste geldige bericht van vandaag, nachtdienst van gisteren telt na
middernacht mee, en een leeg einduur loopt tot nu. Alleen de publieke velden
(datum, tijden, tarief) worden gebruikt — geen klanten of aankopen.
"""

import base64
import datetime as dt
import hashlib
import hmac
import json
import os
import re
import urllib.request

# Het widget-kanaal hangt af van de koppelcode: het topic wordt daaruit afgeleid
# en elk bericht is versleuteld en ondertekend. De code komt uit de omgeving
# (ASTYLE_KOPPELCODE, een repository-secret in de GitHub Action).
NTFY_BASIS = "https://ntfy.envs.net/"
KOPPELCODE_RE = re.compile(r"^[A-HJKMNP-Z2-9]{24}$")
UURLOON_FALLBACK = 13.0


def koppelcode():
    code = re.sub(r"[^A-Z0-9]", "", os.environ.get("ASTYLE_KOPPELCODE", "").strip().upper())
    return code if KOPPELCODE_RE.fullmatch(code) else ""


def ntfy_sleutels(code):
    """Zelfde afleiding als in de app en de widgets: label + 'widget'."""
    sec = code.encode("utf-8")
    h = lambda label: hmac.new(sec, label + b"widget", hashlib.sha256).digest()
    return "wu-" + h(b"topic")[:16].hex(), h(b"enc"), h(b"mac")


def open_bericht(tekst, k_enc, k_mac):
    """Controleer de handtekening en ontcijfer een widgetbericht; None bij twijfel."""
    try:
        raw = base64.b64decode(str(tekst or "").strip(), validate=True)
    except Exception:
        return None
    if len(raw) < 49:
        return None
    nonce, tag, ct = raw[:16], raw[16:48], raw[48:]
    if not hmac.compare_digest(tag, hmac.new(k_mac, nonce + ct, hashlib.sha256).digest()):
        return None
    out = bytearray()
    for i in range((len(ct) + 31) // 32):
        ks = hmac.new(k_enc, nonce + i.to_bytes(4, "big"), hashlib.sha256).digest()
        out += bytes(a ^ b for a, b in zip(ct[i * 32:(i + 1) * 32], ks))
    try:
        return json.loads(bytes(out).decode("utf-8"))
    except Exception:
        return None


class NederlandseTijd(dt.tzinfo):
    """CET/CEST zonder externe tijdzone-database (werkt ook op Windows)."""

    @staticmethod
    def _laatste_zondag(jaar, maand):
        if maand == 12:
            laatste = dt.date(jaar, 12, 31)
        else:
            laatste = dt.date(jaar, maand + 1, 1) - dt.timedelta(days=1)
        return laatste - dt.timedelta(days=(laatste.weekday() + 1) % 7)

    @classmethod
    def _zomer(cls, d):
        if d is None:
            return False
        utc = d.replace(tzinfo=None) - dt.timedelta(hours=1)
        begin = dt.datetime(utc.year, 3, cls._laatste_zondag(utc.year, 3).day, 1, 0)
        eind = dt.datetime(utc.year, 10, cls._laatste_zondag(utc.year, 10).day, 1, 0)
        return begin <= utc < eind

    def utcoffset(self, d):
        return dt.timedelta(hours=2 if self._zomer(d) else 1)

    def dst(self, d):
        return dt.timedelta(hours=1) if self._zomer(d) else dt.timedelta(0)

    def tzname(self, d):
        return "CEST" if self._zomer(d) else "CET"


TIJDZONE = NederlandseTijd()
BESTAND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "complicatie.json")
GRATIS_BESTAND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "complicatie-gratis.json")
WIT_BESTAND = os.path.join(os.path.dirname(os.path.abspath(__file__)), "complicatie-wit.json")
DAG_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
AFROND_MINUTEN = 5


def dag_sleutel(d):
    return d.strftime("%Y-%m-%d")


def parse_tijd(waarde):
    """'8', '08:00' en '08.15' zijn allemaal geldig, net als in de app."""
    s = str(waarde or "").strip()
    if not s:
        return None
    m = re.fullmatch(r"(\d{1,2})", s)
    if m:
        u = int(m.group(1))
        return (u, 0) if u <= 23 else None
    m = re.fullmatch(r"(\d{1,2})[:.](\d{2})", s)
    if m:
        u, mi = int(m.group(1)), int(m.group(2))
        return (u, mi) if u <= 23 and mi <= 59 else None
    return None


def fmt_tijd(t):
    return "%02d:%02d" % t


def start_uit(d, sleutel):
    t = parse_tijd(d.get("start"))
    if t:
        return t
    rec = (d.get("records") or {}).get(sleutel)
    return parse_tijd(rec.get("start")) if isinstance(rec, dict) else None


def eind_uit(d, sleutel):
    t = parse_tijd(d.get("end"))
    if t:
        return t
    rec = (d.get("records") or {}).get(sleutel)
    return parse_tijd(rec.get("end")) if isinstance(rec, dict) else None


def tijden_voor(rec, sleutel):
    """Absolute start- en eindtijd; een eind vóór de start is nachtdienst."""
    if not isinstance(rec, dict) or not DAG_RE.match(str(sleutel)):
        return None
    s = parse_tijd(rec.get("start"))
    if not s:
        return None
    try:
        jaar, maand, dag = (int(x) for x in sleutel.split("-"))
        start = dt.datetime(jaar, maand, dag, s[0], s[1], tzinfo=TIJDZONE)
    except ValueError:
        return None
    e = parse_tijd(rec.get("end"))
    eind = None
    if e:
        try:
            eind = dt.datetime(jaar, maand, dag, e[0], e[1], tzinfo=TIJDZONE)
        except ValueError:
            eind = None
        if eind and eind < start:
            eind += dt.timedelta(days=1)
    return start, eind


def minuten_op_vandaag(rec, sleutel, nu):
    t = tijden_voor(rec, sleutel)
    if not t:
        return 0.0
    start, eind = t
    dag_start = dt.datetime(nu.year, nu.month, nu.day, tzinfo=TIJDZONE)
    a = max(start, dag_start)
    b = min(eind or nu, nu)
    return max(0.0, (b - a).total_seconds() / 60.0)


def nacht_overdracht(rec, sleutel, nu):
    """Alleen een échte nachtdienst (eind vóór begin) loopt door naar vandaag."""
    if not isinstance(rec, dict):
        return 0.0
    s, e = parse_tijd(rec.get("start")), parse_tijd(rec.get("end"))
    if not s or not e or (e[0] * 60 + e[1]) >= (s[0] * 60 + s[1]):
        return 0.0
    t = tijden_voor(rec, sleutel)
    if not t or not t[1]:
        return 0.0
    dag_start = dt.datetime(nu.year, nu.month, nu.day, tzinfo=TIJDZONE)
    a, b = max(t[0], dag_start), min(t[1], nu)
    return max(0.0, (b - a).total_seconds() / 60.0)


def haal_berichten(nu):
    code = koppelcode()
    if not code:
        return []
    topic, k_enc, k_mac = ntfy_sleutels(code)
    verzoek = urllib.request.Request(
        NTFY_BASIS + topic + "/json?poll=1&since=all",
        headers={"User-Agent": "astyle-complicatie/1.0", "Cache-Control": "no-cache"},
    )
    with urllib.request.urlopen(verzoek, timeout=20) as antwoord:
        tekst = antwoord.read().decode("utf-8", "replace")

    uit, nu_ms = [], nu.timestamp() * 1000
    for regel in tekst.splitlines()[-500:]:
        if not regel.strip():
            continue
        try:
            ev = json.loads(regel)
            if ev.get("event") != "message":
                continue
            d = open_bericht(ev.get("message", ""), k_enc, k_mac)
            if not isinstance(d, dict):
                continue
            at = float(d.get("at") or 0)
            if at < 1e12:  # older bericht met seconden in plaats van milliseconden
                at = float(ev.get("time") or 0) * 1000
            if not at or at > nu_ms + 5 * 60 * 1000:
                continue
            if d.get("date") and not DAG_RE.match(str(d["date"])):
                continue
            if d.get("rate") is not None:
                rate = float(d["rate"])
                if not (0 < rate <= 1000):
                    continue
            uit.append({"d": d, "tijd": at})
        except (ValueError, TypeError, KeyError):
            continue
    return uit


def nieuwste(berichten):
    return sorted(berichten, key=lambda b: b["tijd"], reverse=True)


def bereken(nu):
    vandaag, gisteren = dag_sleutel(nu), dag_sleutel(nu - dt.timedelta(days=1))
    berichten = haal_berichten(nu)

    van_vandaag = nieuwste([b for b in berichten if b["d"].get("date") == vandaag])
    met_start = [b for b in van_vandaag if start_uit(b["d"], vandaag)]
    wissing = next((b for b in van_vandaag if b["d"].get("clear") is True), None)

    data = None
    if met_start and (not wissing or met_start[0]["tijd"] > wissing["tijd"]):
        data = met_start[0]["d"]
    elif wissing:
        data = wissing["d"]
    elif van_vandaag:
        data = van_vandaag[0]["d"]

    gister_berichten = nieuwste([
        b for b in berichten
        if b["d"].get("date") == gisteren
        and isinstance(b["d"].get("records"), dict)
        and nacht_overdracht(b["d"]["records"].get(gisteren), gisteren, nu) > 0
    ])

    if data is None and not gister_berichten:
        return 0.0, 0, UURLOON_FALLBACK, False, 0

    recs = dict(data.get("records") or {}) if data else {}
    tarief = UURLOON_FALLBACK
    if data:
        try:
            kandidaat = float(data.get("rate"))
            if 0 < kandidaat <= 1000:
                tarief = kandidaat
        except (TypeError, ValueError):
            pass
    elif gister_berichten:
        try:
            kandidaat = float(gister_berichten[0]["d"].get("rate"))
            if 0 < kandidaat <= 1000:
                tarief = kandidaat
        except (TypeError, ValueError):
            pass

    minuten = 0.0
    if data and start_uit(data, vandaag):
        s = start_uit(data, vandaag)
        e = eind_uit(data, vandaag)
        recs[vandaag] = {"start": fmt_tijd(s), "end": fmt_tijd(e) if e else ""}
        minuten += minuten_op_vandaag(recs[vandaag], vandaag, nu)
    else:
        recs.pop(vandaag, None)  # bewust leeg beginuur: vandaag niet meetellen

    # Een nachtdienst van gisteren staat in een ouder bericht.
    for bron in (gister_berichten[:1] if gister_berichten else []):
        for sleutel, rec in bron["d"]["records"].items():
            if sleutel not in recs:
                recs[sleutel] = rec
    minuten += nacht_overdracht(recs.get(gisteren), gisteren, nu)

    afgerond = int(minuten // AFROND_MINUTEN) * AFROND_MINUTEN
    bron_at = 0
    if data:
        try:
            bron_at = int(float(data.get("at") or 0))
        except (TypeError, ValueError):
            bron_at = 0
    return round(afgerond / 60.0 * tarief, 2), afgerond, tarief, bool(data), bron_at


def euro_tekst(bedrag):
    s = format(bedrag, ",.2f")
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def schrijf_json(pad, data):
    """Schrijf data, maar behoud updatedAt als verder niets veranderd is."""
    vorige = None
    try:
        with open(pad, "r", encoding="utf-8") as f:
            vorige = json.load(f)
    except (OSError, ValueError):
        pass
    if isinstance(vorige, dict):
        sleutels = [k for k in data if k != "updatedAt"]
        if all(vorige.get(k) == data[k] for k in sleutels):
            data["updatedAt"] = vorige.get("updatedAt", data["updatedAt"])
    with open(pad, "w", encoding="utf-8", newline="\n") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    return data


def main():
    if not koppelcode():
        print("Geen koppelcode: zet ASTYLE_KOPPELCODE als repository-secret (Settings, Secrets and variables, Actions).")
        return
    nu = dt.datetime.now(TIJDZONE)
    bedrag, minuten, tarief, heeft_data, bron_at = bereken(nu)
    bijgewerkt = nu.astimezone(dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    if bron_at > 0:
        bron_moment = dt.datetime.fromtimestamp(bron_at / 1000, dt.timezone.utc)
        bron_iso = bron_moment.isoformat(timespec="seconds").replace("+00:00", "Z")
        bron_tijd = bron_moment.astimezone(TIJDZONE).strftime("%H:%M")
    else:
        bron_iso, bron_tijd = "", ""
    tekst = "€ " + euro_tekst(bedrag) if heeft_data or bedrag else "—"
    status = "ok" if heeft_data or bedrag else "geen beginuur"

    # Volledige variant, voor wie Complica Pro heeft.
    uitvoer = {
        "schemaVersion": 3,
        "source": "Astyle uren — vandaag",
        "updatedAt": bijgewerkt,
        "text": tekst,
        "value": bedrag,
        "unit": "€",
        "status": status,
        "label": "Vandaag",
        "icon": "eurosign",
        "color": "#1D4ED8",
        "min": 0,
        "max": 1000,
        "minutes": minuten,
        "rate": tarief,
        "bronAt": bron_iso,
        "bronTijd": bron_tijd,
    }

    # Gratis variant: basisvelden die Complica ook in de gratis laag gebruikt.
    # unit en label zijn gewone JSON-velden; zonder die velden toont Complica
    # streepjes. Weggelaten: min/max (gauge), color, icon en imageUrl — dat
    # zijn de instellingen die in de app als Pro worden gemarkeerd.
    gratis = {
        "schemaVersion": 3,
        "source": "Astyle uren — vandaag (gratis)",
        "updatedAt": bijgewerkt,
        "text": tekst,
        "value": bedrag,
        "unit": "€",
        "label": "Vandaag",
        "status": status,
        "bronAt": bron_iso,
        "bronTijd": bron_tijd,
    }

    # Optionele witte variant: gelijk aan de gratis JSON, maar met een
    # kleurveld. Kleur kan in Complica een Pro-functie zijn; daarom apart.
    wit = dict(gratis)
    wit["source"] = "Astyle uren — vandaag (wit)"
    wit["color"] = "#FFFFFF"

    schrijf_json(BESTAND, uitvoer)
    schrijf_json(GRATIS_BESTAND, gratis)
    schrijf_json(WIT_BESTAND, wit)
    print(json.dumps(uitvoer, ensure_ascii=False))


if __name__ == "__main__":
    main()
