#!/usr/bin/env python3
"""Zet de versie van de uren-app gelijk in alle bestanden en herbouwt de pc-zip.

Gebruik:  python3 bump_version.py v84
"""
import re
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def fail(msg):
    print("FOUT:", msg)
    sys.exit(1)


def main():
    if len(sys.argv) != 2:
        fail("gebruik: python3 bump_version.py vXX")
    new = sys.argv[1].strip()
    if not re.fullmatch(r"v\d+", new):
        fail("versie moet er zo uitzien: v84")
    num = new[1:]

    # 1. versie.json (root)
    p = ROOT / "versie.json"
    p.write_text('{\n  "version": "%s"\n}\n' % new, encoding="utf-8")
    print("OK  versie.json ->", new)

    # 2. sw.js cache-naam
    p = ROOT / "sw.js"
    s = p.read_text(encoding="utf-8")
    s2 = re.sub(r'const CACHE = "werkuren-v\d+";', 'const CACHE = "werkuren-%s";' % new, s, count=1)
    if s2 == s:
        fail("sw.js: CACHE-regel niet gevonden")
    p.write_text(s2, encoding="utf-8")
    print("OK  sw.js cache -> werkuren-" + new)

    # 3. index.html APP_VER
    p = ROOT / "index.html"
    s = p.read_text(encoding="utf-8")
    s2 = re.sub(r'const APP_VER = "v\d+";', 'const APP_VER = "%s";' % new, s, count=1)
    if s2 == s:
        fail("index.html: APP_VER niet gevonden")
    p.write_text(s2, encoding="utf-8")
    print("OK  index.html APP_VER ->", new)

    # 4. mac/astyle-main/versie.json
    macdir = ROOT / "mac" / "astyle-main"
    macdir.mkdir(parents=True, exist_ok=True)
    (macdir / "versie.json").write_text('{\n  "version": "%s"\n}\n' % new, encoding="utf-8")
    print("OK  mac/astyle-main/versie.json ->", new)

    # 5. mac/astyle-main/app.py gelijk aan app.py
    src = ROOT / "app.py"
    if not src.exists():
        fail("app.py ontbreekt")
    (macdir / "app.py").write_text(src.read_text(encoding="utf-8"), encoding="utf-8")
    print("OK  mac/astyle-main/app.py gekopieerd")

    # 6. zip herbouwen
    zip_path = ROOT / "astyle-main-fixed.zip"
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(macdir / "app.py", "astyle-main/app.py")
        z.write(macdir / "versie.json", "astyle-main/versie.json")
    print("OK  astyle-main-fixed.zip herbouwd")

    print("\nKlaar: versie %s. Draai nu 'sh controle.sh'." % new)


if __name__ == "__main__":
    main()
