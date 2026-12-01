// Ads, consent and prices for the Dayfold website. No tracking of its own, no third-party code
// until a visitor accepts and an AdSense id is configured in config.js.
(function () {
  "use strict";
  var cfg = window.DAYFOLD_SITE || {};
  var root = document.documentElement;
  var KEY = "dayfold.site.consent";

  function get(k) {
    try {
      return window.localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  }
  function set(k, v) {
    try {
      window.localStorage.setItem(k, v);
    } catch (e) {
      /* private mode: the choice lasts for this visit only */
    }
  }
  function remove(k) {
    try {
      window.localStorage.removeItem(k);
    } catch (e) {
      /* nothing to remove */
    }
  }

  // Prices from config.js, when set.
  var prices = cfg.prices || {};
  Array.prototype.forEach.call(document.querySelectorAll("[data-price]"), function (el) {
    var p = prices[el.getAttribute("data-price")];
    if (typeof p === "string" && p.trim()) el.textContent = p.trim().slice(0, 40);
  });

  var slots = Array.prototype.slice.call(document.querySelectorAll(".ad[data-ad-slot]"));
  var banner = document.getElementById("consent");

  // Pro supporters see no ads and no consent banner.
  if (cfg.adFree === true || get("dayfold.adfree") === "1") {
    root.classList.add("adfree");
    if (banner) banner.hidden = true;
    return;
  }

  var CLIENT = /^ca-pub-\d{10,20}$/;
  var UNIT = /^\d{6,20}$/;
  var loaded = false;

  function loadAds() {
    if (loaded || !CLIENT.test(cfg.adsenseClient || "")) return;
    loaded = true;
    var s = document.createElement("script");
    s.async = true;
    s.crossOrigin = "anonymous";
    s.src =
      "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" +
      encodeURIComponent(cfg.adsenseClient);
    document.head.appendChild(s);
    slots.forEach(function (slot) {
      var id = (cfg.slots || {})[slot.getAttribute("data-ad-slot")];
      if (!UNIT.test(id || "")) return;
      var ins = document.createElement("ins");
      ins.className = "adsbygoogle";
      ins.style.display = "block";
      ins.setAttribute("data-ad-client", cfg.adsenseClient);
      ins.setAttribute("data-ad-slot", id);
      ins.setAttribute("data-ad-format", "auto");
      ins.setAttribute("data-full-width-responsive", "true");
      slot.classList.add("is-live");
      slot.appendChild(ins);
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    });
  }

  function apply() {
    var choice = get(KEY);
    if (banner) banner.hidden = choice === "granted" || choice === "denied";
    root.classList.toggle("noads", choice === "denied");
    if (choice === "granted") loadAds();
  }

  function choose(value) {
    set(KEY, value);
    apply();
  }

  var accept = document.getElementById("consent-accept");
  var decline = document.getElementById("consent-decline");
  var again = document.getElementById("cookie-settings");
  if (accept) accept.addEventListener("click", function () { choose("granted"); });
  if (decline) decline.addEventListener("click", function () { choose("denied"); });
  if (again)
    again.addEventListener("click", function () {
      remove(KEY);
      apply();
      if (banner) banner.hidden = false;
    });

  apply();
})();
