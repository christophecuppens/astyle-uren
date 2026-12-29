/* Gedeelde code voor de twee Astyle-apps: uren (/) en adressen (/adres/).
   Beide pagina's laden dit bestand met een script-tag. */
(function (global) {
  "use strict";

  /* ---------- toestel en app op het beginscherm ---------- */
  function isIOS() {
    return /iP(hone|od|ad)/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);   // iPadOS in desktop-modus
  }
  function isStandalone() {
    return navigator.standalone === true ||
      !!(global.matchMedia && global.matchMedia("(display-mode: standalone)").matches);
  }
  // Roept fn(pwa) meteen aan en daarna bij elke wissel tussen Safari-tab en beginscherm-app.
  function volgStandalone(fn) {
    if (typeof fn !== "function") return;
    fn(isStandalone());
    if (!global.matchMedia) return;
    const mq = global.matchMedia("(display-mode: standalone)");
    const cb = () => fn(isStandalone());
    if (mq.addEventListener) mq.addEventListener("change", cb);
    else if (mq.addListener) mq.addListener(cb);   // oudere iOS
  }
  // Toont de waarschuwing alleen in een losse Safari-tab op een iPhone of iPad.
  function toonSafariHint(el, pwa) {
    if (el) el.hidden = !!pwa || !isIOS();
  }

  /* ---------- thema: licht, donker of volgens toestel ---------- */
  const THEMA_KEUZES = ["auto", "licht", "donker"];
  function themaLees(sleutel) {
    try { const t = global.localStorage.getItem(sleutel); return t === "licht" || t === "donker" ? t : "auto"; }
    catch (e) { return "auto"; }
  }
  function themaBewaar(sleutel, keuze) {
    try {
      if (!keuze || keuze === "auto") global.localStorage.removeItem(sleutel);
      else global.localStorage.setItem(sleutel, keuze === "donker" ? "donker" : "licht");
    } catch (e) {}
    return themaLees(sleutel);
  }
  function themaVolgende(sleutel) {
    return THEMA_KEUZES[(THEMA_KEUZES.indexOf(themaLees(sleutel)) + 1) % THEMA_KEUZES.length];
  }
  function themaIsDonker(keuze) {
    return keuze === "donker" || (keuze !== "licht" &&
      !!(global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches));
  }
  // Zet data-thema op <html> en geeft de gekozen stand terug. De meta-kleur is optioneel.
  function themaPas(sleutel, metaLicht, metaDonker) {
    const keuze = themaLees(sleutel);
    const donker = themaIsDonker(keuze);
    document.documentElement.setAttribute("data-thema", donker ? "donker" : "licht");
    if (metaLicht && metaDonker) {
      const m = document.querySelector('meta[name="theme-color"]');
      if (m) m.setAttribute("content", donker ? metaDonker : metaLicht);
    }
    return keuze;
  }
  // Roept cb aan als de systeemkleur wisselt en de keuze "auto" is.
  function themaVolgSysteem(sleutel, cb, bijWissel) {
    if (!global.matchMedia) return;
    const mq = global.matchMedia("(prefers-color-scheme: dark)");
    const fn = () => { if (themaLees(sleutel) === "auto") { if (bijWissel) bijWissel(); cb(); } };
    if (mq.addEventListener) mq.addEventListener("change", fn);
    else if (mq.addListener) mq.addListener(fn);   // oudere iOS
  }

  /* ---------- versienummer ---------- */
  function versieNummer(v) {
    const m = String(v || "").match(/\d+/);
    return m ? parseInt(m[0], 10) : 0;
  }

  /* ---------- back-up in de app (localStorage) ---------- */
  function backupLees(sleutel) {
    try { return JSON.parse(global.localStorage.getItem(sleutel) || "null"); }
    catch (e) { return null; }
  }
  function backupBewaar(sleutel, waarde) {
    try { global.localStorage.setItem(sleutel, JSON.stringify(waarde)); return true; }
    catch (e) { return false; }
  }

  /* ---------- tekst naar het klembord ---------- */
  function kopieerNaarKlembord(tekst) {
    const oud = () => {
      try {
        const t = document.createElement("textarea");
        t.value = tekst; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
        document.body.appendChild(t); t.select(); t.setSelectionRange(0, tekst.length);
        let ok = false;
        try { ok = document.execCommand("copy"); } catch (e) {}
        t.remove();
        return ok;
      } catch (e) { return false; }
    };
    return new Promise(res => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(tekst).then(() => res(true), () => res(oud()));
      } else res(oud());
    });
  }

  global.Astyle = {
    isIOS: isIOS,
    isStandalone: isStandalone,
    volgStandalone: volgStandalone,
    toonSafariHint: toonSafariHint,
    themaLees: themaLees,
    themaBewaar: themaBewaar,
    themaVolgende: themaVolgende,
    themaIsDonker: themaIsDonker,
    themaPas: themaPas,
    themaVolgSysteem: themaVolgSysteem,
    versieNummer: versieNummer,
    backupLees: backupLees,
    backupBewaar: backupBewaar,
    kopieerNaarKlembord: kopieerNaarKlembord
  };
})(typeof window !== "undefined" ? window : this);
