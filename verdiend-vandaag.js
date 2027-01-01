// ─────────────────────────────────────────────────────────────
// VERDIEND - Scriptable widget voor astyle (Werkuren)
// Grote widget: vandaag / deze week / deze maand
// ─────────────────────────────────────────────────────────────

const NTFY = "https://ntfy.envs.net/";
const UURLOON_FALLBACK = 13;
const REFRESH_MINUTEN = 5;                   // vraag elke 5 minuten; iOS beslist uiteindelijk
const SYNC_MINUTEN = REFRESH_MINUTEN;        // één gedeelde ophaalronde per 5 minuten
const VERSIE = "29";                         // staat in de voetregel van de widget
// Een tik op de widget opent de app op de week van vandaag.
const APP_URL = "https://christophecuppens.github.io/astyle-uren/?fromWidget=1";
// Nieuwste code van dit script (voor de knop "Bijwerken" in de app).
const BRON_URL = "https://raw.githubusercontent.com/christophecuppens/astyle-uren/main/verdiend-vandaag.js";

const fm = FileManager.local();
const cachePath = fm.joinPath(fm.documentsDirectory(), "werkuren-widget-cache.json");

// ── Hulpfuncties ─────────────────────────────────────────────

function pad(n) { return String(n).padStart(2, "0"); }

function dateKey(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Vaste grens (09:00, 09:05, 09:10, ...). Beide widgets rekenen met
// dezelfde slot, zodat ze binnen één slot dezelfde momentopname gebruiken.
function syncSlot(datum) {
  const stap = SYNC_MINUTEN * 60 * 1000;
  return Math.floor(((datum ? datum.getTime() : Date.now()) / stap)) * stap;
}

function hhmm(h, m) { return `${pad(h)}:${pad(m)}`; }

function parseTime(value) {
  const v = String(value || "").trim();
  if (!v) return null;

  // astyle accepteert ook een los uur: "8" betekent 08:00 (net als in de app).
  let match = v.match(/^(\d{1,2})$/);
  if (match) {
    const h = Number(match[1]);
    if (h > 23) return null;
    return { h: h, m: 0, mins: h * 60 };
  }

  match = v.match(/^(\d{1,2})[:.](\d{2})$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return { h: h, m: m, mins: h * 60 + m };
}

// Begin-/einduur kan bovenaan het bericht staan of in records[vandaag].
function startUit(d, key) {
  if (!d) return null;
  const a = parseTime(d.start);
  if (a) return a;
  const r = d.records && d.records[key];
  return r ? parseTime(r.start) : null;
}

function eindUit(d, key) {
  if (!d) return null;
  const a = parseTime(d.end);
  if (a) return a;
  const r = d.records && d.records[key];
  return r ? parseTime(r.end) : null;
}

function euroBedrag(n) {
  const delen = n.toFixed(2).replace(".", ",").split(",");
  delen[0] = delen[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return "€ " + delen.join(",");
}

// Tijdstempel van het laatst ontvangen bericht, kort en eerlijk. Staat het
// bericht niet van vandaag, dan komt de datum erbij.
// Altijd met datum én uur, voor de voetregel van de widget.
function bijgewerktVolledig(ms, nu) {
  if (!ms) return "bijgewerkt onbekend";
  const d = new Date(ms), n = nu || new Date();
  const tijd = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const datum = d.getFullYear() === n.getFullYear()
    ? `${pad(d.getDate())}-${pad(d.getMonth() + 1)}`
    : `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  return `bijgewerkt ${datum} ${tijd}`;
}

function bijgewerktTekst(ms, nu) {
  if (!ms) return "bijgewerkt onbekend";
  const d = new Date(ms), n = nu || new Date();
  const tijd = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const zelfdeDag = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  if (zelfdeDag) return `bijgewerkt ${tijd}`;
  if (d.getFullYear() === n.getFullYear()) return `bijgewerkt ${pad(d.getDate())}-${pad(d.getMonth() + 1)} ${tijd}`;
  return `bijgewerkt ${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()} ${tijd}`;
}
// ntfy bewaart berichten ongeveer 12 uur. Is het getoonde bericht ouder, dan
// staat er "oud" bij zodat oude cijfers niet als actueel doorgaan.
function isVerouderd(ms, nu) {
  return !!ms && (nu || new Date()).getTime() - ms > 12 * 60 * 60 * 1000;
}

function duurTekst(minuten) {
  return `${Math.floor(minuten / 60)}:${pad(Math.floor(minuten % 60))}`;
}

function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7;   // maandag = 0
  x.setDate(x.getDate() - wd);
  return x;
}

async function haalBerichten() {
  if (!sleutel) return [];
  const url = `${NTFY}${sleutel.topic}/json?poll=1&since=all&_=${Date.now()}`;
  const req = new Request(url);
  req.timeoutInterval = 12;
  const tekst = await req.loadString();
  const berichten = [];
  // Alleen de laatste berichten: een widget heeft weinig geheugen.
  tekst.split("\n").slice(-500).forEach(function (regel) {
    if (!regel.trim()) return;
    try {
      const ev = JSON.parse(regel);
      if (ev.event !== "message") return;
      // Alleen eigen, ondertekende berichten: platte tekst of nep wordt genegeerd.
      const d = openBericht(String(ev.message || "").trim(), sleutel);
      if (!d || typeof d !== "object") return;
      const t = Number(d.at) || Date.parse(ev.time) || 0;
      if (!t || t > Date.now() + 5 * 60 * 1000) return;   // geen berichten uit de toekomst
      if (d.date && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return;
      if (d.rate !== undefined && (!(Number(d.rate) > 0) || Number(d.rate) > 1000)) return;
      berichten.push({ d: d, tijd: t });
    } catch (error) { /* geen geldig bericht */ }
  });
  return berichten;
}

function readCache() {
  try {
    if (!fm.fileExists(cachePath)) return null;
    return JSON.parse(fm.readString(cachePath));
  } catch (error) { return null; }
}

function writeCache(obj) {
  obj.gecachet = Date.now();   // wanneer deze momentopname is opgeslagen
  try { fm.writeString(cachePath, JSON.stringify(obj)); } catch (error) {}
}
// Beide widgets delen één cache. Overschrijf hem niet met oudere gegevens.
function schrijfCache(obj) {
  if (oud && typeof oud.at === "number" && (Number(obj.at) || 0) < oud.at) return;
  writeCache(obj);
}

// De gedeelde slot opnieuw omzetten naar berichten. Zo hoeft de tweede widget
// niet nog eens ntfy op te halen en ziet hij exact dezelfde cijfers.
function berichtenUitCache(c, datum) {
  const uit = [];
  const at = Number(c.at) || 0;
  uit.push({ d: {
    date: c.date, start: c.start || "", end: c.end || "",
    rate: c.rate, records: c.records, yearMin: c.yearMin, yearPay: c.yearPay,
    at: at, clear: c.clear === true
  }, tijd: at });
  const gister = dateKey(new Date(datum.getFullYear(), datum.getMonth(), datum.getDate() - 1));
  if (c.gisterRecords && c.gisterRecords[gister]) {
    uit.push({ d: { date: gister, records: c.gisterRecords,
      rate: c.rate, at: at }, tijd: at });
  }
  if (typeof c.pcYearMin === "number") {
    uit.push({ d: { source: "pc", year: c.pcYear || Number(String(c.date || "").slice(0, 4)),
      yearMin: c.pcYearMin, yearPay: c.pcYearPay,
      at: Number(c.pcYearAt) || at }, tijd: at });
  }
  return uit;
}

// Absolute start-/einddatum van een record. Eind vóór start = nachtdienst.
function tijdenVoor(rec, key) {
  const s = parseTime(rec && rec.start);
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return null;
  const p = String(key).split("-").map(Number);
  const start = new Date(p[0], p[1] - 1, p[2], s.h, s.m, 0, 0);
  const e = parseTime(rec && rec.end);
  let end = null;
  if (e) {
    end = new Date(p[0], p[1] - 1, p[2], e.h, e.m, 0, 0);
    if (end < start) end.setDate(end.getDate() + 1);   // doorlopend naar morgen
  }
  return { start: start, end: end };
}

// Minuten van een record die op vandaag vallen (ook het stuk na middernacht).
function minutenOpVandaag(rec, key, nu) {
  const t = tijdenVoor(rec, key);
  if (!t) return 0;
  const dagStart = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate());
  const a = Math.max(t.start.getTime(), dagStart.getTime());
  const b = Math.min(t.end ? t.end.getTime() : nu.getTime(), nu.getTime());
  return b > a ? (b - a) / 60000 : 0;
}

// Alleen een échte nachtdienst (einduur vóór beginuur) loopt door naar
// vandaag. Een leeg einduur betekent "nog niet ingevuld", niet "doorlopend".
function nachtOverdracht(rec, key, nu) {
  const s = parseTime(rec && rec.start);
  const e = parseTime(rec && rec.end);
  if (!s || !e || e.mins >= s.mins) return 0;
  const t = tijdenVoor(rec, key);
  if (!t || !t.end) return 0;
  const dagStart = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate());
  const a = Math.max(t.start.getTime(), dagStart.getTime());
  const b = Math.min(t.end.getTime(), nu.getTime());
  return b > a ? (b - a) / 60000 : 0;
}

// Minuten voor één dagrecord, voor de week- en maandtotalen.
function minutenVoor(rec, key, nu, vandaag) {
  const t = tijdenVoor(rec, key);
  if (!t) return 0;
  const einde = key === vandaag
    ? Math.min(t.end ? t.end.getTime() : nu.getTime(), nu.getTime())
    : (t.end ? t.end.getTime() : 0);
  return einde > t.start.getTime() ? (einde - t.start.getTime()) / 60000 : 0;
}

// ── Koppelcode, sleutels en ontsleuteling ────────────────────
// Het widget-kanaal hangt af van de koppelcode: het topic wordt daaruit
// afgeleid en elk bericht is versleuteld en ondertekend (HMAC-SHA256).
// Een vreemde kan de uren niet lezen en geen nepbericht sturen.
const KEYCHAIN_KEY = "astyle-koppelcode";
const KOPPELCODE_RE = /^[A-HJKMNP-Z2-9]{24}$/;

function utf8Bytes(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
      const c2 = str.charCodeAt(i + 1);
      if (c2 >= 0xDC00 && c2 <= 0xDFFF) { c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00); i++; }
    }
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xC0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) bytes.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else bytes.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return bytes;
}

function utf8Text(bytes) {
  let uit = "";
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i++];
    let c;
    if (b < 0x80) c = b;
    else if (b >= 0xF0) c = ((b & 7) << 18) | ((bytes[i++] & 63) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else if (b >= 0xE0) c = ((b & 15) << 12) | ((bytes[i++] & 63) << 6) | (bytes[i++] & 63);
    else c = ((b & 31) << 6) | (bytes[i++] & 63);
    if (c > 0xFFFF) { c -= 0x10000; uit += String.fromCharCode(0xD800 + (c >> 10), 0xDC00 + (c & 1023)); }
    else uit += String.fromCharCode(c);
  }
  return uit;
}

const B64_ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64Bytes(str) {
  const out = [];
  let buf = 0, bits = 0;
  const s = String(str || "").replace(/[^A-Za-z0-9+/]/g, "");
  for (let i = 0; i < s.length; i++) {
    buf = (buf << 6) | B64_ABC.indexOf(s[i]);
    bits += 6;
    if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); }
  }
  return out;
}

function sha256(bytes) {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const m = bytes.slice();
  const bitLen = bytes.length * 8;
  m.push(0x80);
  while (m.length % 64 !== 56) m.push(0);
  const hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
  m.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255,
         (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  const w = new Array(64);
  for (let i = 0; i < m.length; i += 64) {
    for (let t = 0; t < 16; t++) {
      w[t] = ((m[i + t * 4] << 24) | (m[i + t * 4 + 1] << 16) | (m[i + t * 4 + 2] << 8) | m[i + t * 4 + 3]) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const s0 = (rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10)) >>> 0;
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let t = 0; t < 64; t++) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (h + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  const out = [];
  for (let i = 0; i < 8; i++) out.push((H[i] >>> 24) & 255, (H[i] >>> 16) & 255, (H[i] >>> 8) & 255, H[i] & 255);
  return out;
}

function hmacSha256(key, msg) {
  let k = key.slice();
  if (k.length > 64) k = sha256(k);
  while (k.length < 64) k.push(0);
  const binnen = [], buiten = [];
  for (let i = 0; i < 64; i++) { binnen.push(k[i] ^ 0x36); buiten.push(k[i] ^ 0x5c); }
  return sha256(buiten.concat(sha256(binnen.concat(msg))));
}

// Zelfde afleiding als in de app (derive(code, "widget")) en de pc (ntfy_keys).
function sleutelsUit(code) {
  const sec = utf8Bytes(code);
  const h = label => hmacSha256(sec, utf8Bytes(label + "widget"));
  const topic = "wu-" + h("topic").slice(0, 16).map(b => b.toString(16).padStart(2, "0")).join("");
  return { topic: topic, kEnc: h("enc"), kMac: h("mac") };
}

// Ontsleutel een bericht van ntfy; null als de handtekening niet klopt.
function openBericht(tekst, sleutels) {
  if (!sleutels) return null;
  const raw = b64Bytes(tekst);
  if (raw.length < 49) return null;
  const nonce = raw.slice(0, 16), tag = raw.slice(16, 48), ct = raw.slice(48);
  const verwacht = hmacSha256(sleutels.kMac, nonce.concat(ct));
  let verschil = 0;
  for (let i = 0; i < 32; i++) verschil |= verwacht[i] ^ tag[i];
  if (verschil) return null;
  const out = [];
  for (let i = 0; i * 32 < ct.length; i++) {
    const ks = hmacSha256(sleutels.kEnc, nonce.concat([(i >>> 24) & 255, (i >>> 16) & 255, (i >>> 8) & 255, i & 255]));
    for (let j = 0; j < 32 && i * 32 + j < ct.length; j++) out.push(ct[i * 32 + j] ^ ks[j]);
  }
  try { return JSON.parse(utf8Text(out)); } catch (error) { return null; }
}

function leesKoppelcode() {
  try { return String(Keychain.get(KEYCHAIN_KEY) || "").toUpperCase(); } catch (error) { return ""; }
}

// Met de hand uitgevoerd in Scriptable: vraag de koppelcode en bewaar die.
async function vraagKoppelcode(huidig) {
  const a = new Alert();
  a.title = "Koppelcode voor de widget";
  a.message = "Plak de koppelcode uit de app (Sync en back-up, Koppelen met de pc). De widget gebruikt die om je uren te ontsleutelen.";
  a.addTextField("Koppelcode", huidig || "");
  a.addAction("Opslaan");
  a.addCancelAction("Annuleren");
  const keuze = await a.presentAlert();
  if (keuze !== 0) return huidig || "";
  const code = String(a.textFieldValue(0) || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!KOPPELCODE_RE.test(code)) {
    const melding = new Alert();
    melding.title = "Koppelcode";
    melding.message = "De code moet 24 tekens hebben, zonder 0, 1, O, I of L.";
    melding.addAction("OK");
    await melding.presentAlert();
    return huidig || "";
  }
  try { Keychain.set(KEYCHAIN_KEY, code); } catch (error) {}
  return code;
}

// ── Zelf bijwerken ───────────────────────────────────────────
// De nieuwste code staat op GitHub. Voer dit script met de hand uit in de
// Scriptable-app (niet in de widget) en er verschijnt een knop "Bijwerken"
// als er nieuwere code klaarstaat. In een widget gebeurt er niets.
function versieNummer(v) {
  const m = String(v || "").match(/\d+/);
  return m ? Number(m[0]) : 0;
}

async function haalBron() {
  const req = new Request(`${BRON_URL}?_=${Date.now()}`);
  req.timeoutInterval = 12;
  const tekst = await req.loadString();
  if (!tekst) return null;
  if (req.response && req.response.statusCode !== 200) return null;
  const m = tekst.match(/const VERSIE\s*=\s*["']([^"']+)["']/);
  if (!m) return null;   // geen geldige widget-code
  return { versie: m[1], code: tekst };
}

function schrijfEigenScript(code) {
  const paden = [];
  try { if (module && module.filename) paden.push(module.filename); } catch (error) {}
  const naam = Script.name() + ".js";
  try { paden.push(FileManager.iCloud().joinPath(FileManager.iCloud().documentsDirectory(), naam)); } catch (error) {}
  try { paden.push(FileManager.local().joinPath(FileManager.local().documentsDirectory(), naam)); } catch (error) {}

  const managers = [];
  try { managers.push(FileManager.iCloud()); } catch (error) {}
  try { managers.push(FileManager.local()); } catch (error) {}

  for (const pad of paden) {
    for (const m of managers) {
      try {
        if (m.fileExists(pad)) {
          m.writeString(pad, code);   // overschrijft dit script
          return pad;
        }
      } catch (error) { /* probeer de volgende */ }
    }
  }
  throw new Error("scriptbestand niet gevonden");
}

async function controleerUpdate() {
  if (config.runsInWidget) return false;
  let bron = null;
  try { bron = await haalBron(); } catch (error) { return false; }   // geen verbinding: gewoon verder
  if (!bron || versieNummer(bron.versie) <= versieNummer(VERSIE)) return false;

  const vraag = new Alert();
  vraag.title = "Nieuwe code";
  vraag.message = `Versie ${bron.versie} staat klaar (nu v${VERSIE}). Wil je bijwerken?`;
  vraag.addAction(`Bijwerken naar v${bron.versie}`);
  vraag.addCancelAction("Niet nu");
  if (await vraag.presentAlert() !== 0) return false;

  try {
    schrijfEigenScript(bron.code);
  } catch (error) {
    const fout = new Alert();
    fout.title = "Bijwerken mislukt";
    fout.message = String((error && error.message) || error);
    fout.addAction("OK");
    await fout.presentAlert();
    return false;
  }

  const klaar = new Alert();
  klaar.title = "Bijgewerkt";
  klaar.message = `De widget is nu v${bron.versie}. Veeg Scriptable weg en open het opnieuw.`;
  klaar.addAction("OK");
  await klaar.presentAlert();
  return true;
}

let koppelcode = leesKoppelcode();
let gestopt = false;
if (!config.runsInWidget) {
  // Eerst kijken of er nieuwere code klaarstaat; anders de koppelcode vragen.
  if (await controleerUpdate()) gestopt = true;
  else koppelcode = await vraagKoppelcode(koppelcode);
}
const sleutel = koppelcode ? sleutelsUit(koppelcode) : null;

if (!gestopt) {
// ── Gegevens ophalen ─────────────────────────────────────────

const nu = new Date();
vandaag = dateKey(nu);
const slot = syncSlot(nu);
const info = { fout: null, cached: false, oud: false, geenStart: false, yearMin: null, yearPay: null };
oud = readCache();
// Alleen een verse cache (minder dan 90 seconden oud) delen. Zo kan een oude
// momentopname een nieuw bericht uit de app (bijv. een ingevuld einduur) niet
// een hele 5-minutenronde tegenhouden.
const gedeeld = !!(oud && oud.date === vandaag && oud.slot === slot && Date.now() - (Number(oud.gecachet) || 0) < 90 * 1000);

let berichten = [];
if (!sleutel) {
  // Geen koppelcode: niets ophalen en niets tonen.
} else if (gedeeld) {
  // Deze slot is al opgehaald door de andere widget: deel die momentopname.
  berichten = berichtenUitCache(oud, nu);
} else {
  try {
    berichten = await haalBerichten();
  } catch (error) {
    console.log("ntfy niet bereikbaar");
  }
}

// Nachtdienst van gisteren moet in de gedeelde slot mee bewaard blijven.
const gisterSleutel = dateKey(new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - 1));
const gisterBron = berichten
  .filter(function (b) {
    return b.d && b.d.date === gisterSleutel && b.d.records &&
      typeof b.d.records === "object";
  })
  .sort(function (a, b) { return b.tijd - a.tijd; })[0];
const gisterRecords = gisterBron ? gisterBron.d.records : null;

// Alle berichten van vandaag, nieuwste eerst.
const vanVandaag = berichten
  .filter(function (b) { return b.d && b.d.date === vandaag; })
  .sort(function (a, b) { return b.tijd - a.tijd; });

// De cache is een extra bron. Zo kan een leeg bericht (bijv. na het openen
// van de app) een eerder ingevuld beginuur niet wegduwen.
let cacheBron = null;
if (oud && oud.date === vandaag) {
  cacheBron = { d: oud, tijd: Number(oud.at) || 0 };
  vanVandaag.push(cacheBron);
  vanVandaag.sort(function (a, b) { return b.tijd - a.tijd; });
}

// Kies het nieuwste bericht mét een geldig beginuur. Hetzelfde algoritme als
// de lockscreen-widget, zodat beide widgets altijd hetzelfde bedrag tonen.
// Een bewuste wissing (clear) gaat wél overheen.
const metStart = vanVandaag.filter(function (b) { return !!startUit(b.d, vandaag); });
const wissing = vanVandaag
  .filter(function (b) { return b.d.clear === true; })
  .sort(function (a, b) { return b.tijd - a.tijd; })[0];

let data = null;
if (metStart.length && (!wissing || metStart[0].tijd > wissing.tijd)) {
  data = metStart[0].d;                      // nieuwste bericht mét beginuur
} else if (wissing) {
  data = wissing.d;                          // beginuur is echt gewist
} else if (vanVandaag.length) {
  data = vanVandaag[0].d;                    // nog geen beginuur ingevuld
}

// Het jaar waar een bericht over gaat. De pc stuurt 'year' mee; bij een ouder
// pc-bericht leiden we het af uit 'date'. Zo telt het jaartotaal van vorig
// jaar (nog geen 12 uur oud op 1 januari) niet mee als 'Dit jaar'.
function berichtJaar(d) {
  const j = Number(d && d.year);
  if (Number.isFinite(j) && j >= 2000 && j <= 2100) return j;
  const m = String((d && d.date) || "").match(/^(\d{4})-/);
  return m ? Number(m[1]) : 0;
}

// De pc stuurt het volledige jaartotaal als los bericht (alleen één getal).
// De telefoon bewaart maar ~28 dagen, dus dat cijfer is onvolledig: geef
// het pc-bericht voorrang. Het veld heet 'dag' zodat het niet als gewoon
// urenbericht van vandaag wordt gezien.
const pcBerichten = berichten
  .filter(function (b) {
    // Versheid van het bericht (d.at) telt, niet de pc-datum: tijdzoneverschil
    // mag het hele jaartotaal niet verwerpen. haalBerichten() hanteert al de
    // 5-minuten toekomst-check.
    return b.d && b.d.source === "pc" &&
      berichtJaar(b.d) === nu.getFullYear() &&
      Date.now() - b.tijd <= 12 * 60 * 60 * 1000 &&
      typeof b.d.yearMin === "number" && isFinite(b.d.yearMin);
  })
  .sort(function (a, b) { return b.tijd - a.tijd; });
// Als het pc-bericht verlopen is (ntfy bewaart ~12 u), gebruik het laatst
// goede getal uit de cache in plaats van het onvolledige telefooncijfer.
const pcBron = pcBerichten.length ? pcBerichten[0] : null;
const pcUitCache = !pcBron && !!(oud && oud.date === vandaag && typeof oud.pcYearMin === "number");
const pcYearMin = pcBron ? pcBron.d.yearMin : (pcUitCache ? oud.pcYearMin : null);
const pcYearPay = pcBron && typeof pcBron.d.yearPay === "number" && isFinite(pcBron.d.yearPay) ?
    pcBron.d.yearPay : (pcUitCache && typeof oud.pcYearPay === "number" ? oud.pcYearPay : null);
// Wanneer kwam het pc-jaartotaal binnen? Dat kan ouder zijn dan het telefoonbericht.
const pcYearAt = pcBron ? (Number(pcBron.d.at) || pcBron.tijd) :
  (pcUitCache ? (Number(oud.pcYearAt) || 0) : 0);

info.cached = !!cacheBron && data === cacheBron.d;
info.bijgewerkt = Number(data && data.at) || (cacheBron ? cacheBron.tijd : 0) || 0;

if (data) {
  info.start = startUit(data, vandaag);
  info.eind = eindUit(data, vandaag);
  info.tarief = Number(data.rate) > 0 ? Number(data.rate) : UURLOON_FALLBACK;
  info.records = (data.records && typeof data.records === "object") ? data.records : null;
  info.geenStart = !info.start;
  info.yearMin = pcYearMin !== null ? pcYearMin :
    ((typeof data.yearMin === "number" && isFinite(data.yearMin)) ? data.yearMin : null);
  info.yearPay = pcYearPay !== null ? pcYearPay :
    ((typeof data.yearPay === "number" && isFinite(data.yearPay)) ? data.yearPay : null);
  info.yearBijgewerkt = (info.yearMin !== null && pcYearAt) ? pcYearAt : info.bijgewerkt;
  if (!info.records) info.oud = true;
  schrijfCache({
    date: vandaag,
    start: info.start ? hhmm(info.start.h, info.start.m) : "",
    end: info.eind ? hhmm(info.eind.h, info.eind.m) : "",
    rate: info.tarief, records: info.records, yearMin: info.yearMin,
    yearPay: info.yearPay,
    pcYearMin: pcBerichten.length ? pcYearMin :
      (oud && typeof oud.pcYearMin === "number" ? oud.pcYearMin : null),
    pcYearPay: pcBerichten.length ? pcYearPay :
      (oud && typeof oud.pcYearPay === "number" ? oud.pcYearPay : null),
    pcYearAt: pcYearAt,
    pcYear: nu.getFullYear(),
    at: Number(data.at) || 0, clear: data.clear === true,
    slot: slot, gisterRecords: gisterRecords
  });
} else {
  // Nachtdienst van gisteren kan nog doorlopen zonder bericht van vandaag.
  const gisterNacht = berichten
    .filter(function (b) {
      return b.d && b.d.date === gisterSleutel && b.d.records &&
        b.d.records[gisterSleutel] &&
        nachtOverdracht(b.d.records[gisterSleutel], gisterSleutel, nu) > 0;
    })
    .sort(function (a, b) { return b.tijd - a.tijd; })[0];
  if (gisterNacht) {
    info.bijgewerkt = Number(gisterNacht.d.at) || 0;
    info.records = gisterNacht.d.records;
    info.tarief = Number(gisterNacht.d.rate) > 0 ?
      Number(gisterNacht.d.rate) : UURLOON_FALLBACK;
    info.geenStart = true;
    info.yearMin = pcYearMin;
    info.yearBijgewerkt = (pcYearMin !== null && pcYearAt) ? pcYearAt : info.bijgewerkt;
    schrijfCache({
      date: vandaag, start: "", end: "", rate: info.tarief,
      records: info.records, yearMin: info.yearMin,
      pcYearMin: pcBerichten.length ? pcYearMin : null,
      pcYearAt: pcYearAt,
      pcYear: nu.getFullYear(),
      at: Number(gisterNacht.d.at) || 0, clear: false,
      slot: slot, gisterRecords: gisterRecords
    });
  } else {
    info.fout = !koppelcode ? "Koppelcode ontbreekt" : (berichten.length ? "Nog geen beginuur ingevuld" : "Geen verbinding");
  }
}

if (!info.fout) {
  const recs = Object.assign({}, info.records || {});
  const gisteren = dateKey(new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - 1));

  // Een nachtdienst van gisteren kan vandaag nog doorlopen. Die uren staan
  // in een bericht van gisteren, niet in dat van vandaag.
  const gisterBericht = berichten
    .filter(function (b) {
      return b.d && b.d.date === gisteren && b.d.records &&
        typeof b.d.records === "object";
    })
    .sort(function (a, b) { return b.tijd - a.tijd; })[0];
  if (gisterBericht) {
    Object.keys(gisterBericht.d.records).forEach(function (k) {
      if (!recs[k]) recs[k] = gisterBericht.d.records[k];
    });
  }

  if (info.start) {
    info.startDate = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate(),
      info.start.h, info.start.m, 0, 0);
    recs[vandaag] = {
      start: hhmm(info.start.h, info.start.m),
      end: info.eind ? hhmm(info.eind.h, info.eind.m) : ""
    };
    info.minuten = minutenOpVandaag(recs[vandaag], vandaag, nu);
    info.afgelopen = !!info.eind && info.eind.mins >= info.start.mins && nu >= new Date(
      nu.getFullYear(), nu.getMonth(), nu.getDate(),
      info.eind.h, info.eind.m, 0, 0);
    info.toekomst = nu < info.startDate;
  } else {
    // Beginuur is in de app leeggehaald: vandaag niet meetellen.
    delete recs[vandaag];
    info.minuten = 0;
  }

  const overdracht = nachtOverdracht(recs[gisteren], gisteren, nu);
  if (overdracht > 0) {
    info.minuten += overdracht;               // ook na middernacht mee verdiend
    if (!info.start) {
      info.start = { h: 0, m: 0, mins: 0 };    // doorlopende nachtdienst
      info.startDate = new Date(nu.getFullYear(), nu.getMonth(), nu.getDate(), 0, 0, 0, 0);
      info.nacht = true;
      info.geenStart = false;
      info.toekomst = false;
    }
  }
  info.duur = duurTekst(info.minuten);

  const weekKey = dateKey(mondayOf(nu));
  const maandPrefix = vandaag.slice(0, 7);
  let weekMin = 0;
  let maandMin = 0;

  Object.keys(recs).forEach(function (k) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
    const m = minutenVoor(recs[k], k, nu, vandaag);
    if (k >= weekKey && k <= vandaag) weekMin += m;
    if (k.slice(0, 7) === maandPrefix && k <= vandaag) maandMin += m;   // geen toekomstige datums
  });

  info.euroVandaag = (info.minuten / 60) * info.tarief;
  info.euroWeek = (weekMin / 60) * info.tarief;
  info.euroMaand = (maandMin / 60) * info.tarief;
  info.weekMin = weekMin;
  info.maandMin = maandMin;
}

// ── Widget bouwen ────────────────────────────────────────────

async function bouwWidget() {
  const WIT = new Color("#FFFFFF");
  const BLAUW = new Color("#1D4ED8");
  const NAVY = new Color("#17365D");
  const ZACHT = new Color("#64748B");
  const WAARSCHUWING = new Color("#B45309");

  const widget = new ListWidget();
  widget.backgroundColor = WIT;
  widget.setPadding(16, 18, 14, 18);
  widget.refreshAfterDate = new Date(syncSlot() + SYNC_MINUTEN * 60 * 1000);
  widget.url = APP_URL;   // tikken opent de app; die start altijd op de week van vandaag

  function voettekst() {
    const nuVoet = new Date();
    const verouderd = isVerouderd(info.bijgewerkt, nuVoet);
    const voet = widget.addText(`${verouderd ? "oud · " : ""}${bijgewerktVolledig(info.bijgewerkt, nuVoet)} · v${VERSIE}`);
    voet.font = Font.systemFont(10);
    voet.textColor = verouderd ? WAARSCHUWING : ZACHT;
    voet.lineLimit = 1;
  }

  const kop = widget.addText(info.oud ? "VERDIEND · VERSE APP NODIG" : "VERDIEND");
  kop.font = Font.mediumSystemFont(13);
  kop.textColor = NAVY;
  widget.addSpacer(8);

  if (info.fout) {
    const groot = widget.addText("—");
    groot.font = Font.boldSystemFont(48);
    groot.textColor = NAVY;

    const melding = widget.addText(info.fout);
    melding.font = Font.mediumSystemFont(14);
    melding.textColor = WAARSCHUWING;
    melding.lineLimit = 2;

    const tip = widget.addText(koppelcode ? "Beginuur invullen in astyle" : "Open Scriptable en voer dit script één keer uit");
    tip.font = Font.systemFont(12);
    tip.textColor = ZACHT;
    widget.addSpacer();
    voettekst();
    return widget;
  }

  // Vandaag
  const hoofd = widget.addStack();
  hoofd.layoutHorizontally();
  hoofd.centerAlignContent();

  const bedrag = hoofd.addText(info.geenStart ? "—" : euroBedrag(info.euroVandaag));
  bedrag.font = Font.boldSystemFont(48);
  bedrag.textColor = info.geenStart || info.toekomst ? ZACHT : BLAUW;
  bedrag.minimumScaleFactor = 0.5;
  bedrag.lineLimit = 1;

  hoofd.addSpacer(10);
  const label = hoofd.addText("vandaag");
  label.font = Font.mediumSystemFont(14);
  label.textColor = ZACHT;

  widget.addSpacer(4);

  const rij = widget.addStack();
  rij.layoutHorizontally();
  rij.centerAlignContent();

  if (info.geenStart) {
    const leeg = rij.addText("nog geen beginuur ingevuld");
    leeg.font = Font.mediumSystemFont(13);
    leeg.textColor = ZACHT;
  } else {
    let timer;
    // Alleen zonder einduur loopt de teller live door. Met een einduur tonen we
    // een vast getal, zodat de teller nooit voorbij het einduur doorloopt als
    // iOS de widget later ververst dan gevraagd.
    if (!info.toekomst && (info.afgelopen || info.eind)) {
      timer = rij.addText(info.duur);
    } else {
      timer = rij.addDate(info.startDate);
      timer.applyTimerStyle();   // loopt live door zonder widget-refresh
    }
    timer.font = Font.mediumMonospacedSystemFont(17);
    timer.textColor = NAVY;

    const achtervoegsel = rij.addText(
      info.toekomst ? "  tot start" : (info.afgelopen ? "  gewerkt · klaar" : "  gewerkt")
    );
    achtervoegsel.font = Font.mediumSystemFont(13);
    achtervoegsel.textColor = ZACHT;
  }

  widget.addSpacer(20);

  function addRegel(titel, euro, minuten, override, subOverride) {
    const regel = widget.addStack();
    regel.layoutHorizontally();
    regel.centerAlignContent();

    const naam = regel.addText(titel);
    naam.font = Font.mediumSystemFont(14);
    naam.textColor = NAVY;

    regel.addSpacer();

    const waarde = regel.addText(override === undefined ? euroBedrag(euro) : override);
    waarde.font = Font.boldSystemFont(21);
    waarde.textColor = NAVY;

    const sub = widget.addText(subOverride !== undefined ? subOverride :
      (override === undefined ? `${duurTekst(minuten)} uur` : "app bijwerken"));
    sub.font = Font.systemFont(12);
    sub.textColor = ZACHT;
  }

  addRegel("Deze week", info.euroWeek, info.weekMin);
  widget.addSpacer(10);
  addRegel("Deze maand", info.euroMaand, info.maandMin);
  widget.addSpacer(10);
  addRegel(`Dit jaar ${nu.getFullYear()}`,
    info.yearPay !== null ? info.yearPay :
      (info.yearMin === null ? 0 : (info.yearMin / 60) * info.tarief),
    info.yearMin === null ? 0 : info.yearMin,
    info.yearMin === null ? "—" : undefined,
    info.yearMin === null ? undefined :
      `${duurTekst(info.yearMin)} uur · ${bijgewerktTekst(info.yearBijgewerkt, nu)}`);

  widget.addSpacer();

  const startTekst = info.geenStart ? "geen start" :
    `start ${hhmm(info.start.h, info.start.m)}${info.nacht ? " · nacht" : ""}`;
  const voet = widget.addText(
    `${startTekst} · €${info.tarief}/u` + (info.cached ? " · offline" : "")
  );
  voet.font = Font.systemFont(11);
  voet.textColor = ZACHT;
  voet.lineLimit = 1;

  // Wanneer kwam het getoonde bericht binnen? Zo zie je meteen of de widget
  // achterloopt, zonder naar de app te hoeven.
  voettekst();

  return widget;
}

const widget = await bouwWidget();

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentLarge();
}

Script.complete();
}
