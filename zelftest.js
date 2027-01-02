#!/usr/bin/env node
/* Zelftest voor de uren-app: versies, uren optellen, sync-formaat tussen telefoon
   en pc, en de meldingen voor sync en back-up. Draait mee in controle.sh.
   Gebruik: node zelftest.js */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const ROOT = __dirname;

let fout = 0;
function ok(naam) { console.log("OK    zelftest: " + naam); }
function mis(naam, detail) { fout = 1; console.log("FOUT  zelftest: " + naam + (detail ? " - " + detail : "")); }
function eis(voorwaarde, bericht) { if (!voorwaarde) throw new Error(bericht || "voorwaarde onwaar"); }
function lees(pad) { return fs.readFileSync(path.join(ROOT, pad), "utf8"); }
function pakFunctie(src, naam) {
  const m = src.match(new RegExp("function " + naam + "\\([^)]*\\)\\s*\\{[\\s\\S]*?\\n\\}"));
  if (!m) throw new Error(naam + " ontbreekt in de bron");
  return new Function("return (" + m[0] + ")")();
}

const DELEN_PY = `import sys, json, re, hmac, hashlib, base64, secrets, gzip
from datetime import datetime
src = open("app.py", encoding="utf-8").read()
def blok(naam):
    m = re.search(r"^def " + naam + r"\\(.*?(?=^\\S|\\Z)", src, re.S | re.M)
    if not m:
        raise SystemExit("ontbreekt in app.py: " + naam)
    return m.group(0)
ns = {"re": re, "datetime": datetime, "hmac": hmac, "hashlib": hashlib,
      "base64": base64, "secrets": secrets, "gzip": gzip, "json": json}
for naam in ("ntfy_seal", "ntfy_keys", "ntfy_open", "cloud_pack", "cloud_open"):
    exec(blok(naam), ns)
`;

const UREN_PY = DELEN_PY + `
for naam in ("parse_time", "hours_between"):
    exec(blok(naam), ns)
gevallen = [("8:30", "17:00", 8.5), ("8", "17", 9), ("22:00", "06:00", 8),
            ("09.15", "10.45", 1.5), ("", "17:00", 0), ("9:00", "9:00", 0)]
for a, b, w in gevallen:
    u = ns["hours_between"](a, b)
    if abs(u - w) > 1e-9:
        raise SystemExit(f"{a}-{b} = {u}, verwacht {w}")
try:
    ns["parse_time"]("25:00")
    raise SystemExit("25:00 hoort ongeldig te zijn")
except ValueError:
    pass
`;

const SYNC_PY = DELEN_PY + `
invoer = json.load(sys.stdin)
topic, k_enc, k_mac = ns["ntfy_keys"](invoer["code"])
if topic != invoer["topic"]:
    raise SystemExit("topic wijkt af: " + topic)
d = ns["ntfy_open"](invoer["blob"], k_enc, k_mac)
if d.get("format") != "werkuren-telefoon" or d.get("version") != 1:
    raise SystemExit("telefoonbericht heeft niet het juiste formaat")
if d["records"]["2026-12-31"]["end"] != "17:00":
    raise SystemExit("uren in het telefoonbericht kloppen niet")
kapot = invoer["blob"][:-2] + ("AA" if invoer["blob"][-2:] != "AA" else "BB")
try:
    ns["ntfy_open"](kapot, k_enc, k_mac)
    raise SystemExit("een bericht met een kapotte handtekening werd geaccepteerd")
except ValueError:
    pass
pc = {"format": "werkuren-pc", "version": 1, "written": "2027-01-01T10:05:00.000Z", "app": "test",
      "records": {"2026-12-31": {"start": "8:30", "end": "17:00"}}, "deleted": {}, "rate": 13,
      "loon": {"sinds": "", "doel": 1600, "at": ""}}
_, ck_enc, ck_mac = ns["ntfy_keys"](invoer["code"], "-cloud")
print(json.dumps({"enc": ns["cloud_pack"](json.dumps(pc), ck_enc, ck_mac), "pc": pc}))
`;

function draaiPython(script, invoer) {
  return spawnSync("python3", ["-c", script], { cwd: ROOT, input: invoer || "", encoding: "utf8" });
}

(async () => {
  const html = lees("index.html");

  try {
    const v = JSON.parse(lees("versie.json")).version;
    eis(/^v\d+$/.test(v), "ongeldige versie in versie.json: " + v);
    eis(lees("sw.js").includes('const CACHE = "werkuren-' + v + '";'), "sw.js cache wijkt af van " + v);
    eis(html.includes('const APP_VER = "' + v + '";'), "index.html APP_VER wijkt af van " + v);
    const av = (lees("adres/index.html").match(/const APP_VERSIE = "(\d+)";/) || [])[1];
    eis(av && lees("adres/sw.js").includes('const CACHE = "astyle-adressen-v' + av + '"'),
      "versie van de adressen-app wijkt af");
    ok("versies gelijk (" + v + ", adressen v" + av + ")");
  } catch (e) { mis("versies", e.message); }

  try {
    const parseTime = pakFunctie(html, "parseTime");
    const urenBron = html.match(/function hoursBetween\([^)]*\)\s*\{[\s\S]*?\n\}/);
    eis(urenBron, "hoursBetween ontbreekt in de bron");
    const hoursBetween = new Function("parseTime", "return (" + urenBron[0] + ")")(parseTime);
    const gevallen = [["8:30", "17:00", 8.5], ["8", "17", 9], ["22:00", "06:00", 8],
      ["09.15", "10.45", 1.5], ["", "17:00", 0], ["9:00", "9:00", 0]];
    for (const [a, b, w] of gevallen) {
      const u = hoursBetween(a, b);
      eis(Math.abs(u - w) < 1e-9, a + "-" + b + " = " + u + ", verwacht " + w);
    }
    let gooide = false; try { parseTime("25:00"); } catch (e) { gooide = true; }
    eis(gooide, "25:00 hoort ongeldig te zijn");
    ok("uren optellen op de telefoon");
  } catch (e) { mis("uren optellen op de telefoon", e.message); }

  try {
    const r = draaiPython(UREN_PY);
    eis(r.status === 0, (r.stderr || r.stdout || "python3 faalde").trim());
    ok("uren optellen op de pc");
  } catch (e) { mis("uren optellen op de pc", e.message); }

  try {
    const fn = pakFunctie(html, "syncWaarschuwing");
    const nu = Date.UTC(2027, 0, 10, 12, 0, 0);
    eis(fn(nu, false, nu, false, nu - 9e9) === "", "niet gekoppeld hoort stil te zijn");
    eis(fn(nu, true, nu - 3600e3, false, nu - 9e9) === "", "verse sync hoort stil te zijn");
    eis(fn(nu, true, nu - 25 * 3600e3, false, 0) !== "", "sync ouder dan een dag hoort te melden");
    eis(fn(nu, true, nu - 3600e3, true, 0) !== "", "fout hoort te melden");
    eis(fn(nu, true, 0, false, nu - 20 * 60e3) !== "", "nooit gesynct hoort na 10 min te melden");
    eis(fn(nu, true, 0, false, nu - 60e3) === "", "net gekoppeld hoort stil te zijn");
    ok("sync-waarschuwing na een dag");
  } catch (e) { mis("sync-waarschuwing", e.message); }

  try {
    const fn = pakFunctie(html, "backupWaarschuwing");
    const nu = Date.UTC(2027, 0, 10, 12, 0, 0);
    eis(fn(nu, false, 0) === "", "zonder uren hoort stil te zijn");
    eis(fn(nu, true, 0) !== "", "zonder back-up hoort te melden");
    eis(fn(nu, true, nu - 5 * 86400e3) === "", "back-up buiten de telefoon hoort stil te zijn");
    eis(fn(nu, true, nu - 15 * 86400e3) === "", "oudere back-up buiten de telefoon hoort stil te zijn");
    ok("back-up-waarschuwing alleen als er geen kopie buiten de telefoon is");
  } catch (e) { mis("back-up-waarschuwing", e.message); }

  try {
    const bron = html.slice(html.indexOf("/*CRYPTO-START*/"), html.indexOf("/*CRYPTO-END*/")).replace("/*CRYPTO-START*/", "");
    const c = new Function("crypto", "btoa", "atob", "TextEncoder", "TextDecoder", "CompressionStream",
      "DecompressionStream", "Response", "Blob", "CHUNK", bron + "\nreturn { derive, pack, unseal };") (
      globalThis.crypto, btoa, atob, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, Response, Blob, 3000);
    const code = "ABCDEFGHJKMNPQRSTUVWXYZ23";
    const telefoon = { format: "werkuren-telefoon", version: 1, exported: "2027-01-01T10:00:00.000Z",
      records: { "2026-12-31": { start: "8:30", end: "17:00", clients: "Klant A", updated: "2027-01-01T09:00:00.000Z" } },
      deleted: {}, loon: { sinds: "2026-12-01", doel: 1600, at: "" }, cloud: "", by: "iPhone" };
    const { topic, msgs } = await c.pack(JSON.stringify(telefoon), code);
    const blob = msgs.map(m => JSON.parse(m).d).join("");
    const r = draaiPython(SYNC_PY, JSON.stringify({ code, topic, blob }));
    eis(r.status === 0, (r.stderr || r.stdout || "python3 faalde").trim());
    const antwoord = JSON.parse(r.stdout);
    eis(typeof antwoord.enc === "string" && antwoord.enc.startsWith("n1."), "pc-bericht heeft geen n1.-formaat");
    const d = await c.derive(code, "-cloud");
    const raw = Uint8Array.from(atob(antwoord.enc.slice(3)), ch => ch.charCodeAt(0));
    const pc = await c.unseal(d.kEnc, d.kMac, raw);
    eis(pc.format === "werkuren-pc" && pc.version === 1, "pc-bericht heeft niet het juiste formaat");
    eis(pc.records["2026-12-31"].start === "8:30", "uren uit het pc-bericht kloppen niet");
    const kapot = raw.slice(); kapot[kapot.length - 1] ^= 1;
    let gooide = false; try { await c.unseal(d.kEnc, d.kMac, kapot); } catch (e) { gooide = true; }
    eis(gooide, "een pc-bericht met een kapotte handtekening werd geaccepteerd");
    ok("sync-formaat telefoon en pc (versleuteld, zelfde topic)");
  } catch (e) { mis("sync-formaat", e.message); }

  process.exit(fout ? 1 : 0);
})();
