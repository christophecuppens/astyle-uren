# astyle-uren
uren astyle invoeren op ios

Bronnen in deze repo:

- `index.html` — de telefoon-app (PWA) op GitHub Pages.
- `adres/` — aparte telefoon-app (PWA) om klantadressen te beheren. Open `https://christophecuppens.github.io/astyle-uren/adres/` en zet hem via Delen → Zet op beginscherm op de iPhone. De adressen staan alleen op de telefoon.
- `app.py` — de pc-app voor Windows en macOS. Dit is dezelfde bron die in `mac/astyle-main/` staat en meegaat in `astyle-main-fixed.zip`.
- `sw.js`, `manifest.webmanifest`, `versie.json`, `verdiend-vandaag.js`, `verdiend-lockscreen.js`, `agenda.js`, `complicatie.py` — service worker, widgets, Watch-brug en versie.

Release-controle: `sh controle.sh`. Het script kijkt of het versienummer gelijk is in `versie.json`, `sw.js`, `index.html`, de Mac-app en de zip, of `app.py` klopt, en of de live site dezelfde versie toont. Het draait ook `zelftest.js`: uren optellen op telefoon en pc, het versleutelde sync-formaat tussen beide, en de versies.
