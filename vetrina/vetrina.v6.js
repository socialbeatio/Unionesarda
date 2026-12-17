/* Vetrina Vaionline, versione 4: legge i due file della vetrina, sceglie da 1 a 3 prodotti e monta il box
 * dopo #article-body in uno Shadow DOM. Nessun framework, nessuna dipendenza, testi solo con textContent.
 * Dalla 1: sulle pagine React (Next.js) monta dopo l'idratazione del contenitore e rimonta il box se la pagina
 * lo toglie (un errore di idratazione fa ricostruire il DOM al client). */
(function () {
  "use strict";

  var w = /** @type {Window & { __vtrVetrina?: boolean }} */ (window);
  if (w.__vtrVetrina) return; // doppia esecuzione (il tag GTM sparato due volte)
  w.__vtrVetrina = true;

  var SHOP = "https://www.vaionline.com/";
  var TIMEOUT_MS = 5000;
  var ANCHOR_WAIT_MS = 10000;
  var MAX_PRODUCTS = 3;
  var HYDRATION_WAIT_MS = 5000;
  var MAX_REMOUNTS = 3;
  var KEEP_MOUNTED_MS = 60000;
  var PUBLIC_ID = /-([A-Za-z0-9]{8})$/;
  var VERSION = 6;
  var MONEY = /^\d+\.\d{2}$/;
  var LABEL = "Pubblicità · VaiOnLine";
  var SCHEMA_ITEM = "socialbeat.io/placement_item/jsonschema/1-0-0";
  var DWELL_MS = 1000; // impression: card visibile almeno al VISIBLE_RATIO per DWELL_MS di fila
  var VISIBLE_RATIO = 0.5;

  var CSS =
    ":host{all:initial;display:block;margin:32px 0 24px;font-family:var(--vtr-font,inherit);color:var(--vtr-ink,#1a1a1a)}" +
    ".box{border-top:3px solid var(--vtr-accent,#c8102e);padding-top:12px}" +
    ".lab{font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#666;margin:0 0 10px}" +
    ".row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;justify-items:start}" +
    "a{color:inherit;text-decoration:none;display:block;width:100%}" +
    "img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:6px;background:#f2f2f2}" +
    ".n{font-size:14px;line-height:1.3;margin:6px 0 2px}" +
    ".p{font-size:14px;font-weight:700;display:inline}" +
    ".pp{font-size:12px;color:#666;margin-left:6px}" +
    "@media (max-width:480px){.row{gap:8px}.n{font-size:12px}}";

  /**
   * @typedef {{ sku: string, motivo: string, posizione: number }} ArticleProduct
   * @typedef {{ nome: string, url: string, immagine: string, prezzo: string, prezzo_pieno: string | null,
   *   negozio_id: string | null, negozio: string | null }} UsableProduct
   * @typedef {UsableProduct & { sku: string, motivo: string }} ShownProduct
   */

  /**
   * Id pubblico come `apps/articles/atex.py::public_id_from_url`: ultimi 8 alfanumerici
   * dell'ultimo segmento del percorso, con almeno due segmenti.
   * @param {string} url
   * @returns {string}
   */
  function publicIdFromUrl(url) {
    var segments = new URL(url, location.href).pathname.split("/").filter(Boolean);
    if (segments.length < 2) return "";
    var match = PUBLIC_ID.exec(segments[segments.length - 1]);
    return match ? match[1] : "";
  }

  /** @returns {string} */
  function articleId() {
    var canonical = document.querySelector('link[rel="canonical"]');
    var href = canonical instanceof HTMLLinkElement && canonical.href ? canonical.href : "";
    return publicIdFromUrl(href || location.href);
  }

  /**
   * Vetrina in sola anteprima (`anteprima` di vetrina.json): il box compare solo se la pagina ha
   * `vaionline` nella querystring (`?vaionline`, `&vaionline=1`).
   * @returns {boolean}
   */
  function previewRequested() {
    return new URLSearchParams(location.search).has("vaionline");
  }

  /** @returns {string} cartella dei dati: `data-vtr-base` del caricatore (copia jsDelivr), altrimenti quella dello script */
  function baseUrl() {
    var script = document.currentScript;
    if (!(script instanceof HTMLScriptElement)) return "";
    return script.getAttribute("data-vtr-base") || script.src.replace(/[^/]*$/, "");
  }

  /**
   * @param {string} url
   * @param {string} schema
   * @returns {Promise<Record<string, unknown>>}
   */
  function readJson(url, schema) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    return fetch(url, { credentials: "omit", signal: controller.signal })
      .then(function (response) {
        if (response.status !== 200) throw new Error("status " + response.status);
        return response.json();
      })
      .then(function (data) {
        if (!isRecord(data) || data.schema_version !== schema) throw new Error("schema");
        return data;
      })
      .finally(function () { clearTimeout(timer); });
  }

  /**
   * @param {unknown} value
   * @returns {value is Record<string, unknown>}
   */
  function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /**
   * @param {unknown} value
   * @returns {value is string}
   */
  function filled(value) {
    return typeof value === "string" && value !== "";
  }

  /**
   * @param {unknown} value
   * @returns {value is string}
   */
  function isMoney(value) {
    return typeof value === "string" && MONEY.test(value);
  }

  /**
   * @param {Record<string, unknown>} catalog
   * @param {string} sku
   * @returns {UsableProduct | null}
   */
  function usable(catalog, sku) {
    var p = catalog[sku];
    if (!isRecord(p)) return null;
    if (p.disponibile !== true || p.escluso !== false) return null;
    var nome = p.nome;
    var url = p.url;
    var immagine = p.immagine;
    var prezzo = p.prezzo;
    if (!filled(nome) || !isMoney(prezzo)) return null;
    if (!filled(url) || url.indexOf(SHOP) !== 0) return null;
    if (!filled(immagine) || immagine.indexOf(SHOP) !== 0) return null;
    var pieno = p.prezzo_pieno;
    return { nome: nome, url: url, immagine: immagine, prezzo: prezzo, prezzo_pieno: isMoney(pieno) ? pieno : null,
      negozio_id: filled(p.negozio_id) ? p.negozio_id : null, negozio: filled(p.negozio) ? p.negozio : null };
  }

  /**
   * Primi 3 prodotti utilizzabili in ordine di posizione; se tra questi non c'e' un «in_articolo»,
   * il primo «in_articolo» utilizzabile va in testa. Nessun «in_articolo» utilizzabile: lista vuota.
   * @param {Record<string, unknown>} article
   * @param {Record<string, unknown>} catalog
   * @returns {ShownProduct[]}
   */
  function select(article, catalog) {
    var items = article.prodotti;
    if (!Array.isArray(items)) throw new Error("prodotti");
    /** @type {ShownProduct[]} */
    var list = [];
    items
      .filter(isRecord)
      .slice()
      .sort(function (a, b) { return Number(a.posizione) - Number(b.posizione); })
      .forEach(function (item) {
        var sku = item.sku;
        var u = filled(sku) ? usable(catalog, sku) : null;
        if (filled(sku) && filled(item.motivo) && u) list.push({ sku: sku, motivo: item.motivo, nome: u.nome, url: u.url,
          immagine: u.immagine, prezzo: u.prezzo, prezzo_pieno: u.prezzo_pieno, negozio_id: u.negozio_id, negozio: u.negozio });
      });
    var shown = list.slice(0, MAX_PRODUCTS);
    if (shown.some(isDirect)) return shown;
    var direct = list.find(isDirect);
    if (!direct) return [];
    return [direct].concat(list.filter(function (p) { return p !== direct; })).slice(0, MAX_PRODUCTS);
  }

  /** @param {ShownProduct} p */
  function isDirect(p) {
    return p.motivo === "in_articolo";
  }

  /**
   * @param {ShownProduct} product
   * @param {string} id
   * @returns {string}
   */
  function productUrl(product, id) {
    var url = new URL(product.url);
    url.searchParams.set("utm_source", "unionesarda");
    url.searchParams.set("utm_medium", "display");
    url.searchParams.set("utm_campaign", "vetrina-contestuale");
    url.searchParams.set("utm_content", product.sku);
    url.searchParams.set("utm_term", id);
    return url.toString();
  }

  /**
   * Consenso TCF: l'ultimo tcData ricevuto da addEventListener (segue anche una revoca).
   * Senza __tcfapi non c'e' consenso; se compare piu' tardi lo registra una riprova ogni 500 ms
   * (per ANCHOR_WAIT_MS dal montaggio) o, dopo, la prima verifica successiva. Il listener resta uno solo.
   * @param {() => void} onChange
   * @returns {() => boolean}
   */
  function watchConsent(onChange) {
    var ok = false;
    var registered = false;
    var retry = 0;
    var register = function () {
      var tcf = /** @type {Window & { __tcfapi?: Function }} */ (window).__tcfapi;
      if (registered || typeof tcf !== "function") return;
      registered = true; // il callback sincrono rientra in register(): niente secondo listener
      try {
        tcf("addEventListener", 2, function (/** @type {unknown} */ data, /** @type {unknown} */ success) {
          ok = success !== false && isRecord(data) && isGranted(data);
          onChange();
        });
      } catch { ok = false; registered = false; return; } // non registrato: la riprova o la prossima verifica ritentano
      clearInterval(retry);
    };
    register();
    if (!registered) {
      retry = window.setInterval(register, 500);
      setTimeout(function () { clearInterval(retry); }, ANCHOR_WAIT_MS);
    }
    return function () {
      register();
      return ok;
    };
  }

  /**
   * @param {Record<string, unknown>} data
   * @returns {boolean}
   */
  function isGranted(data) {
    if (data.gdprApplies === false) return true;
    if (data.eventStatus !== "tcloaded" && data.eventStatus !== "useractioncomplete") return false;
    var purpose = data.purpose;
    var consents = isRecord(purpose) ? purpose.consents : null;
    return isRecord(consents) && !!consents[1] && !!consents[7];
  }

  /**
   * @param {string} command
   * @param {Record<string, unknown>} payload
   */
  function track(command, payload) {
    try {
      var sb = /** @type {Window & { socialbeatIntelligence?: Function }} */ (window).socialbeatIntelligence;
      if (typeof sb === "function") sb(command, payload);
    } catch { /* il tracker non deve mai rompere il box */ }
  }

  /**
   * Beacon del click (D16, D20): POST in background a `base + "b"`, a ogni click e anche senza consenso, con gli
   * UTM della card, la posizione mostrata e il consenso dichiarato; corpo `URLSearchParams` (form, che Django legge),
   * nessun cookie, nessun identificativo. Non blocca il link: un fetch assente, che solleva o che fallisce, e un
   * errore nella costruzione del corpo si ignorano, senza riprove.
   * @param {string} base
   * @param {string} targetUrl
   * @param {number} position
   * @param {boolean} granted
   */
  function beacon(base, targetUrl, position, granted) {
    try {
      var utm = new URL(targetUrl).searchParams;
      var params = new URLSearchParams();
      ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(function (key) {
        params.append(key, utm.get(key) || "");
      });
      params.append("utm_pos", String(position));
      params.append("k", granted ? "1" : "0");
      fetch(base + "b", { method: "POST", body: params, keepalive: true, credentials: "omit", mode: "no-cors" })
        .catch(function () {});
    } catch { /* il beacon non deve mai rompere il box ne' il link */ }
  }

  /**
   * Impression per card: una volta per box disegnato, quando la card resta visibile almeno al VISIBLE_RATIO
   * per DWELL_MS di fila, con consenso. Click: uno per click, con consenso; se la card non ha ancora mandato
   * la sua impression, prima parte quella (stesso impressionId); il link si apre con sb_click=<clickId>.
   * Contesto placement_item su entrambi.
   * Lo stato delle card vive in questa closure: niente stato globale. Il click non viene mai bloccato.
   * @param {HTMLElement} host
   * @param {ShownProduct[]} shown
   * @param {NodeListOf<HTMLAnchorElement>} links
   * @param {string} id
   * @param {number} revision
   * @param {string} base indirizzo base dei JSON, letto all'avvio (al click `document.currentScript` vale null)
   */
  function measure(host, shown, links, id, revision, base) {
    // stato per card, creato al disegno del box: targetUrl e' il link con gli UTM, senza sb_click
    var cards = shown.map(function (_p, i) {
      return { impressionId: crypto.randomUUID(), targetUrl: links[i].href, sent: false, dwelled: false, timer: 0 };
    });
    /** @param {number} i @returns {Record<string, unknown>} */
    var fields = function (i) {
      var p = shown[i];
      /** @type {Record<string, unknown>} */
      var data = { position: i + 1, product_id: p.sku, price: Number(p.prezzo), currency: "EUR" };
      if (p.negozio_id !== null && p.negozio !== null) {
        data.shop_id = p.negozio_id;
        data.shop_name = p.negozio;
      }
      return { impressionId: cards[i].impressionId, advertiserId: "vaionline", campaignId: "vetrina-v" + VERSION,
        zoneId: "r" + revision, bannerId: p.sku, targetUrl: cards[i].targetUrl,
        context: [{ schema: SCHEMA_ITEM, data: data }] };
    };
    /**
     * Unico punto di invio dell'impression: con `force` (click) non serve la permanenza.
     * @param {number} i
     * @param {boolean} force
     */
    var impress = function (i, force) {
      var card = cards[i];
      if (card.sent) return;
      if (!force && !card.dwelled) return;
      if (!consent() || card.sent) return; // consent() puo' registrare il listener e rientrare in impress
      card.sent = true; // invio tentato: niente riprove
      clearTimeout(card.timer);
      observer.unobserve(links[i]);
      track("trackAdImpression:cf", fields(i));
    };
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var i = Array.prototype.indexOf.call(links, entry.target);
        var card = cards[i];
        if (!card || card.sent) return;
        if (entry.isIntersecting && entry.intersectionRatio >= VISIBLE_RATIO) {
          if (card.timer || card.dwelled) return;
          card.timer = window.setTimeout(function () {
            card.timer = 0;
            card.dwelled = true;
            impress(i, false);
          }, DWELL_MS);
        } else {
          clearTimeout(card.timer);
          card.timer = 0;
          card.dwelled = false;
        }
      });
    }, { threshold: [0, VISIBLE_RATIO] });
    // watchConsent registra subito il listener e il CMP puo' rispondere in modo sincrono, prima che `consent`
    // sia assegnata: regge perche' impress esce su `sent` e `dwelled` prima di chiamare consent()
    var consent = watchConsent(function () {
      cards.forEach(function (_c, i) { impress(i, false); });
    });
    links.forEach(function (a, i) {
      observer.observe(a);
      /** @param {MouseEvent} event */
      var onClick = function (event) {
        if (event.type === "auxclick" && event.button !== 1) return;
        beacon(base, cards[i].targetUrl, i + 1, consent());
        if (!consent()) {
          a.href = cards[i].targetUrl; // senza consenso nessun identificativo nel link
          return;
        }
        impress(i, true);
        var clickId = crypto.randomUUID();
        var url = new URL(cards[i].targetUrl);
        url.searchParams.set("sb_click", clickId);
        a.href = url.toString(); // prima dell'azione predefinita: la scheda si apre con sb_click
        var payload = fields(i);
        payload.clickId = clickId;
        payload.targetUrl = a.href;
        track("trackAdClick:cf", payload);
        // dopo l'azione predefinita il link torna senza sb_click: menu contestuale, copia o una revoca
        // successiva non riportano fuori questo clickId
        setTimeout(function () { a.href = cards[i].targetUrl; }, 0);
      };
      a.addEventListener("click", onClick);
      a.addEventListener("auxclick", onClick);
    });
  }

  /**
   * @param {ShownProduct[]} shown
   * @param {string} id
   * @param {number} revision
   * @param {Element} anchor
   * @param {string} base
   */
  function mount(shown, id, revision, anchor, base) {
    if (document.querySelector("[data-vtr]")) return;
    var money = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
    var host = document.createElement("div");
    host.setAttribute("data-vtr", id);
    var shadow = host.attachShadow({ mode: "open" });
    var style = document.createElement("style");
    style.textContent = CSS;
    var box = document.createElement("div");
    box.className = "box";
    var label = document.createElement("p");
    label.className = "lab";
    label.textContent = LABEL;
    var row = document.createElement("div");
    row.className = "row";
    shown.forEach(function (product) {
      var a = document.createElement("a");
      a.className = "it";
      a.href = productUrl(product, id);
      a.target = "_blank";
      a.rel = "sponsored noopener";
      var img = document.createElement("img");
      img.src = product.immagine;
      img.alt = "";
      img.loading = "lazy";
      var name = document.createElement("div");
      name.className = "n";
      name.textContent = product.nome;
      var price = document.createElement("div");
      price.className = "p";
      price.textContent = money.format(Number(product.prezzo));
      a.append(img, name, price);
      if (product.prezzo_pieno !== null) {
        var full = document.createElement("s");
        full.className = "pp";
        full.textContent = money.format(Number(product.prezzo_pieno));
        a.append(full);
      }
      row.append(a);
    });
    box.append(label, row);
    shadow.append(style, box);
    anchor.insertAdjacentElement("afterend", host);
    measure(host, shown, shadow.querySelectorAll("a.it"), id, revision, base);
    keepMounted(host, id);
  }

  /**
   * Se la pagina toglie il box (React che ricostruisce il DOM), rimette lo stesso nodo dopo il nuovo
   * #article-body: shadow, listener e osservatore della visibilita' restano, l'impression non si ripete.
   * L'osservatore vive al massimo KEEP_MOUNTED_MS dal montaggio e si spegne al MAX_REMOUNTS-esimo rimontaggio:
   * dopo, un box tolto resta tolto. Se nel frattempo la pagina passa a un altro articolo (navigazione client:
   * contenuto o canonico cambiano, in qualunque ordine) il box del precedente si toglie e l'osservatore si spegne.
   * @param {HTMLElement} host
   * @param {string} id
   */
  function keepMounted(host, id) {
    var remounts = 0;
    var observer = new MutationObserver(function () {
      if (articleId() !== id) { observer.disconnect(); host.remove(); return; }
      if (host.isConnected) return;
      var anchor = document.getElementById("article-body");
      if (!anchor) return;
      anchor.insertAdjacentElement("afterend", host);
      remounts += 1;
      if (remounts >= MAX_REMOUNTS) observer.disconnect();
    });
    setTimeout(function () { observer.disconnect(); }, KEEP_MOUNTED_MS);
    // href: il canonico puo' cambiare senza che cambi l'albero
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
  }

  /** @returns {boolean} pagina React di Next.js (app router o pages router) */
  function isNextPage() {
    return "__next_f" in window || document.getElementById("__next") !== null;
  }

  /**
   * @param {Element} el
   * @returns {boolean} il nodo ha gia' la sua fiber React (idratato o reso dal client)
   */
  function hydrated(el) {
    return Object.keys(el).some(function (key) { return key.indexOf("__reactFiber$") === 0; });
  }

  /**
   * Sulle pagine Next.js aspetta che React abbia idratato il contenitore di #article-body (il box ci entra
   * accanto: inserito prima, fa fallire l'idratazione). Oltre HYDRATION_WAIT_MS monta comunque.
   * @param {Element} anchor
   * @returns {Promise<Element>} l'ancora da usare (quella corrente, se React l'ha sostituita)
   */
  function afterHydration(anchor) {
    if (!isNextPage()) return Promise.resolve(anchor);
    return new Promise(function (resolve) {
      var started = Date.now();
      var check = function () {
        var current = document.getElementById("article-body") || anchor;
        var parent = current.parentElement;
        if ((parent && hydrated(parent)) || Date.now() - started >= HYDRATION_WAIT_MS) {
          clearInterval(timer);
          resolve(current);
        }
      };
      var timer = window.setInterval(check, 50);
      check();
    });
  }

  /**
   * Aspetta #article-body: subito se c'e', altrimenti con un osservatore del DOM che si spegne
   * al ritrovamento o dopo 10 s (rete di sicurezza).
   * @returns {{ found: Promise<Element | null>, stop: () => void }}
   */
  function waitAnchor() {
    var existing = document.getElementById("article-body");
    if (existing) return { found: Promise.resolve(existing), stop: function () {} };
    /** @type {() => void} */
    var stop = function () {};
    var found = new Promise(function (resolve) {
      var timer = setTimeout(function () { stop(); resolve(null); }, ANCHOR_WAIT_MS);
      var observer = new MutationObserver(function () {
        var el = document.getElementById("article-body");
        if (el) { stop(); resolve(el); }
      });
      stop = function () { clearTimeout(timer); observer.disconnect(); };
      observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
    });
    return { found: found, stop: stop };
  }

  function run() {
    var id = articleId();
    if (!id) return Promise.resolve();
    var base = baseUrl();
    var anchor = waitAnchor();
    // Dalla 6: vetrina.json già letto dal caricatore (una sola lettura per pagina); senza, come la 5.
    var handed = /** @type {Window & { __vtrDati?: unknown }} */ (window).__vtrDati;
    var storefrontRead = isRecord(handed) && handed.schema_version === "vaionline-vetrina/1"
      ? Promise.resolve(handed)
      : readJson(base + "vetrina.json", "vaionline-vetrina/1");
    return storefrontRead
      .then(function (storefront) {
        if (storefront.attivo !== true || !Array.isArray(storefront.articoli)) return null;
        if (storefront.anteprima === true && !previewRequested()) return null;
        if (storefront.articoli.indexOf(id) === -1) return null;
        return readJson(base + "contenuti.json", "vaionline-contenuti/1");
      })
      .then(function (contents) {
        if (!contents || !isRecord(contents.articoli) || !isRecord(contents.catalogo)) return null;
        var article = contents.articoli[id];
        if (!isRecord(article)) return null;
        return { shown: select(article, contents.catalogo), revision: Number(article.revisione) };
      })
      .then(function (result) {
        if (!result || result.shown.length === 0) { anchor.stop(); return null; }
        var shown = result.shown;
        return anchor.found.then(function (el) {
          if (!el) return null;
          return afterHydration(el).then(function (ready) {
            mount(shown, id, result.revision, ready, base);
          });
        });
      })
      .catch(function () { anchor.stop(); }); // fallisce chiuso: nessun box
  }

  run();
})();
