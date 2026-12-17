/* Caricatore della vetrina Vaionline, versione 1: è il file del tag GTM, servito da jsDelivr col tag esatto
 * caricatore-1.0.0. Legge vetrina.json una volta, lo lascia in window.__vtrDati e inserisce da jsDelivr lo script
 * indicato da `versione` e `integrity` (SRI), che dalla v6 usa quel JSON senza rileggerlo. Senza versione valida,
 * o con vetrina.json in errore, non inserisce nulla. Immutabile dopo la pubblicazione: un cambio è un file nuovo
 * (procedura nell'intestazione di deploy/staging/rilascia_vetrina.sh). */
(function () {
  "use strict";

  var w = /** @type {Window & { __vtrLoader?: boolean, __vtrDati?: unknown }} */ (window);
  if (w.__vtrLoader) return; // doppia esecuzione (il tag GTM sparato due volte)
  w.__vtrLoader = true;

  var BASE = "https://vetrina-vaionline.roboticly.ai/vaionline/";
  var CDN = "https://cdn.jsdelivr.net/gh/socialbeatio/Unionesarda@";

  // Letta ora: dopo l'avvio document.currentScript non vale più.
  var current = /** @type {HTMLScriptElement | null} */ (document.currentScript);
  var custom = current ? current.getAttribute("data-vtr-base") : null;
  var base = custom ? custom : BASE;

  /**
   * @param {unknown} value
   * @returns {value is Record<string, unknown>}
   */
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  fetch(base + "vetrina.json", { credentials: "omit" })
    .then(function (response) {
      if (response.status !== 200) throw new Error("status " + response.status);
      return response.json();
    })
    .then(function (data) {
      if (!isRecord(data) || data.schema_version !== "vaionline-vetrina/1") return;
      var version = data.versione;
      var integrity = data.integrity;
      if (typeof version !== "number" || Math.floor(version) !== version || version < 5) return;
      if (typeof integrity !== "string" || integrity.indexOf("sha256-") !== 0) return;
      w.__vtrDati = data;
      var script = document.createElement("script");
      script.async = true;
      script.src = CDN + "vetrina-" + version + ".0.0/vetrina/vetrina.v" + version + ".js";
      script.integrity = integrity;
      script.crossOrigin = "anonymous";
      script.setAttribute("data-vtr-base", base);
      (document.head || document.documentElement).appendChild(script);
    })
    .catch(function () {}); // fallisce chiuso: nessuno script, nessun box
})();
