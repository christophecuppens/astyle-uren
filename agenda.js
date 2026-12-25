var ASTYLE_AGENDA_VERSION = 5;
var ASTYLE_AGENDA_DATUM = "25 dec 2026";

var p = args.queryParameters || {};
var datum = String(p.date || "");
var startTekst = String(p.start || "");
var eindTekst = String(p.end || "");
var klantenString = String(p.clients || "");
var plaatsenString = String(p.places || "");

function trim(s) {
  s = String(s || "");
  while (s.charAt(0) === " ") { s = s.substring(1); }
  while (s.charAt(s.length - 1) === " ") { s = s.substring(0, s.length - 1); }
  return s;
}

function melding(bericht) {
  var a = new Alert();
  a.title = "Astyle uren agenda";
  a.message = bericht;
  a.addAction("OK");
  return a.show();
}

function minuten(value) {
  var s = trim(value).replace(",", ".");
  var delen = s.split(":");
  if (delen.length === 1) { delen = s.split("."); }
  var u = Number(delen[0]);
  var mi = delen.length > 1 ? Number(delen[1]) : 0;
  if (delen.length > 2 || delen[0].length === 0 || (delen.length > 1 && delen[1].length !== 2)) {
    throw new Error("Ongeldig tijdstip");
  }
  if (!isFinite(u) || !isFinite(mi) || u < 0 || u > 23 || mi < 0 || mi > 59) {
    throw new Error("Ongeldig tijdstip");
  }
  return u * 60 + mi;
}

async function main() {
  if (datum.length !== 10 || datum.charAt(4) !== "-" || datum.charAt(7) !== "-") {
    await melding("Open dit script via de knop Zet in agenda in de Astyle uren-app.");
    return;
  }
  if (!startTekst || !eindTekst) {
    await melding("Open dit script via de knop Zet in agenda in de Astyle uren-app.");
    return;
  }

  var dd = datum.split("-");
  var j = Number(dd[0]);
  var m = Number(dd[1]);
  var d = Number(dd[2]);
  var begin;
  var einde;
  try {
    if (dd[0].length !== 4 || dd[1].length !== 2 || dd[2].length !== 2 ||
        !isFinite(j) || !isFinite(m) || !isFinite(d)) { throw new Error("Datum"); }
    begin = new Date(j, m - 1, d, 0, 0, 0, 0);
    if (begin.getFullYear() !== j || begin.getMonth() !== m - 1 || begin.getDate() !== d) {
      throw new Error("Datum");
    }
    var sm = minuten(startTekst);
    var em = minuten(eindTekst);
    begin = new Date(j, m - 1, d, Math.floor(sm / 60), sm % 60, 0, 0);
    einde = new Date(j, m - 1, d, Math.floor(em / 60), em % 60, 0, 0);
    if (em <= sm) { einde.setDate(einde.getDate() + 1); }
  } catch (e) {
    await melding("Datum of tijden zijn niet geldig. Controleer de dag in de app.");
    return;
  }

  var kal = await Calendar.defaultForEvents();
  if (!kal || !kal.allowsContentModifications) {
    await melding("De standaard agenda is niet beschrijfbaar.");
    return;
  }

  var klanten = [];
  var plaatsen = [];
  var plaatsDelen = plaatsenString.length ? plaatsenString.split("|") : [];
  if (klantenString.length) {
    var delen = klantenString.split("|");
    for (var i = 0; i < delen.length; i++) {
      var naam = trim(delen[i]);
      if (naam.length) { klanten.push(naam); plaatsen.push(trim(plaatsDelen[i] || "")); }
    }
  }
  // Het eerste bekende adres wordt de locatie van de afspraak; alle adressen staan ook in de notities.
  var locatie = "";
  for (var a = 0; a < plaatsen.length; a++) { if (plaatsen[a].length) { locatie = plaatsen[a]; break; } }

  var marker = "[astyle " + datum + "]";
  var regels = [marker, "Begin: " + startTekst, "Eind: " + eindTekst, "Klanten:"];
  if (klanten.length) {
    for (var n = 0; n < klanten.length; n++) {
      regels.push("- " + klanten[n] + (plaatsen[n] ? " \u2014 " + plaatsen[n] : ""));
    }
  } else {
    regels.push("- (geen)");
  }
  var notities = regels.join("\n");

  var van = new Date(begin.getTime() - 3 * 24 * 60 * 60 * 1000);
  var tot = new Date(einde.getTime() + 3 * 24 * 60 * 60 * 1000);
  var bestaand = null;
  var lijst = await CalendarEvent.between(van, tot, [kal]);
  for (var k = 0; k < lijst.length; k++) {
    if (String(lijst[k].notes || "").indexOf(marker) >= 0) { bestaand = lijst[k]; break; }
  }

  var ev = bestaand || new CalendarEvent();
  ev.calendar = kal;
  ev.title = "Werkuren";
  ev.startDate = begin;
  ev.endDate = einde;
  ev.notes = notities;
  ev.location = locatie;
  try { if (kal.supportsAvailability("busy")) { ev.availability = "busy"; } } catch (e2) { }
  ev.save();

  console.log((bestaand ? "Bijgewerkt: " : "Aangemaakt: ") + datum + " " + startTekst + "-" + eindTekst);
}

await main();
