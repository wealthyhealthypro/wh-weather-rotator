/* ═══════════════════════════════════════════════════════════════════════════
   WealthyHealthy · header weather + AQI for ONE place (drop-in widget)
   Served by wh-macro at /weather.js (versioned: /weather.v1.js).

   2026-12-07 (owner: "Remove weather rotor from all headers, instead only show weather of location the person is
   visiting from, based on location check like the clock, and keep the search icon with search function"):
   - No rotation. Shows the weather of the SAME place the header clock shows: the strip script publishes it as
     window.WH_LOC + a "wh:loc" event (the visitor's location when they allowed geolocation, else Dubai). Before the
     strip has run, or on a page without it, the default is Dubai.
   - Shows the country flag (the strip hides its own flag next to the clock when this widget is present, so the
     header carries ONE flag).
   - Search icon -> city search (/api/geocode) -> that city's weather + flag for this page view; "My location" in the
     results goes back. Nothing is stored between visits.
   - Data: Open-Meteo straight from the visitor's browser (their own IP quota), falling back to /api/point on the
     Worker; cached 20 min per place in sessionStorage; refreshed every 30 min while the tab is visible. Hidden until
     a temperature is known (never a bare city name).
   - Self-contained, Shadow DOM. Mount selector: #hdr-wx, [data-wh-wx].
   - Data © Open-Meteo (CC BY 4.0). Flags: circle-flags (MIT).
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";
  if (window.WH_WX) return;

  var script = document.currentScript ||
    (function () { var s = document.getElementsByTagName("script"); return s[s.length - 1]; })();
  var BASE = "";
  try { BASE = new URL(script.src).origin; } catch (e) {}

  var CACHE_MS = 20 * 60 * 1000;    // reuse a reading for 20 min (per place, per tab)
  var REFRESH_MS = 30 * 60 * 1000;  // re-read while the tab stays open and visible
  var CKEY = "wh-wx-pt:";
  var DUBAI = { lat: 25.2048, lon: 55.2708, cc: "ae", place: "Dubai", name: "United Arab Emirates" };
  try { localStorage.removeItem("wh-wx-pins"); sessionStorage.removeItem("wh-wx-cache"); } catch (e) {} // rotator-era keys

  // Search glyph as an inline SVG (theme-aware via currentColor), not the platform-coloured emoji.
  var MAG = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.6" cy="10.6" r="6.1" fill="none" stroke="currentColor" stroke-width="2.1"/><line x1="15.3" y1="15.3" x2="20.4" y2="20.4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';

  // ── WMO weather_code -> inline SVG icon ───────────────────────────────────
  var ICON = {
    sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5" fill="var(--wx-i-sun)"/><g stroke="var(--wx-i-sun)" stroke-width="2" stroke-linecap="round"><line x1="12" y1="1.5" x2="12" y2="4"/><line x1="12" y1="20" x2="12" y2="22.5"/><line x1="1.5" y1="12" x2="4" y2="12"/><line x1="20" y1="12" x2="22.5" y2="12"/><line x1="4.2" y1="4.2" x2="6" y2="6"/><line x1="18" y1="18" x2="19.8" y2="19.8"/><line x1="19.8" y1="4.2" x2="18" y2="6"/><line x1="6" y1="18" x2="4.2" y2="19.8"/></g></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4 6.5 6.5 0 0 0 20 14.5z" fill="var(--wx-i-moon)"/></svg>',
    partly: '<svg viewBox="0 0 24 24"><circle cx="8" cy="8" r="3.4" fill="var(--wx-i-sun)"/><path d="M9 19h8a3.5 3.5 0 0 0 .3-6.98A5 5 0 0 0 8 13a3 3 0 0 0 1 6z" fill="var(--wx-i-cloud)"/></svg>',
    cloud: '<svg viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 0 0 .4-7.98A6 6 0 0 0 5.7 11 3.5 3.5 0 0 0 7 18z" fill="var(--wx-i-cloud)"/></svg>',
    fog: '<svg viewBox="0 0 24 24"><path d="M7 13h10a4 4 0 0 0 .4-7.98A6 6 0 0 0 5.7 6 3.5 3.5 0 0 0 7 13z" fill="var(--wx-i-cloud)"/><g stroke="var(--wx-i-cloud)" stroke-width="2" stroke-linecap="round"><line x1="5" y1="17" x2="19" y2="17"/><line x1="7" y1="20" x2="17" y2="20"/></g></svg>',
    rain: '<svg viewBox="0 0 24 24"><path d="M7 15h10a4 4 0 0 0 .4-7.98A6 6 0 0 0 5.7 8 3.5 3.5 0 0 0 7 15z" fill="var(--wx-i-cloud)"/><g stroke="var(--wx-i-rain)" stroke-width="2" stroke-linecap="round"><line x1="9" y1="18" x2="8" y2="21"/><line x1="13" y1="18" x2="12" y2="21"/><line x1="17" y1="18" x2="16" y2="21"/></g></svg>',
    snow: '<svg viewBox="0 0 24 24"><path d="M7 15h10a4 4 0 0 0 .4-7.98A6 6 0 0 0 5.7 8 3.5 3.5 0 0 0 7 15z" fill="var(--wx-i-cloud)"/><g fill="var(--wx-i-snow)"><circle cx="9" cy="19" r="1.1"/><circle cx="13" cy="20" r="1.1"/><circle cx="16" cy="19" r="1.1"/></g></svg>',
    thunder: '<svg viewBox="0 0 24 24"><path d="M7 14h10a4 4 0 0 0 .4-7.98A6 6 0 0 0 5.7 7 3.5 3.5 0 0 0 7 14z" fill="var(--wx-i-cloud)"/><path d="M12 14l-3 5h2.2l-1 4 4-6h-2.4l1.2-3z" fill="var(--wx-i-sun)"/></svg>'
  };
  var WORDS = { sun: "Clear", moon: "Clear", partly: "Partly cloudy", cloud: "Cloudy", fog: "Fog", rain: "Rain", snow: "Snow", thunder: "Thunderstorm" };
  function kind(code, isDay) {
    if (code == null) return "";
    if (code === 0 || code === 1) return isDay === 0 ? "moon" : "sun";
    if (code === 2) return "partly";
    if (code === 3) return "cloud";
    if (code === 45 || code === 48) return "fog";
    if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return "snow";
    if (code >= 95) return "thunder";
    if (code >= 51 && code <= 82) return "rain";
    return "cloud";
  }
  function tClass(t) { return t <= 0 ? "frz" : t < 16 ? "cold" : t < 30 ? "mild" : t < 40 ? "hot" : "ext"; }
  function aqiClass(a) { return a <= 50 ? "good" : a <= 100 ? "mod" : "bad"; }

  var CSS = "" +
    ":host{all:initial;display:inline-block;font-family:'IBM Plex Mono',ui-monospace,monospace;color:var(--wx-ink,#243b45);--wx-i-sun:#A9760B;--wx-i-cloud:#5B7280;--wx-i-moon:#5B7280;--wx-i-snow:#5B7280;--wx-i-rain:#2B6CB0;}" +
    ".root{display:inline-flex;align-items:center;gap:7px;opacity:0;transition:opacity .35s ease;}" +
    ".root.show{opacity:1;}" +
    ".wx{display:flex;align-items:center;gap:7px;min-height:30px;white-space:nowrap;font-size:12.5px;line-height:1;overflow:hidden;}" +
    ".f{width:16px;height:16px;border-radius:50%;flex:0 0 auto;box-shadow:0 0 0 1px rgba(0,0,0,.12);}" +
    ".ic{width:19px;height:19px;flex:0 0 auto;}" +
    ".ic svg{width:100%;height:100%;display:block;}" +
    ".city{font-weight:700;letter-spacing:.01em;color:var(--wx-ink,#1c2b33);overflow:hidden;text-overflow:ellipsis;}" +
    ".t{font-weight:700;}" +
    // Temperature colours: dark enough to clear WCAG AA (>=4.5:1) on the LIGHT pages; bright under :host(.wx-dark).
    ".t.frz{color:#1E63C4;}.t.cold{color:#0A6FA8;}.t.mild{color:#127A43;}.t.hot{color:#8A6B00;}.t.ext{color:#A24E12;}" +
    ".h{color:var(--wx-soft,#5b7280);font-size:11.5px;}" +
    ".aqi{font-size:11px;font-weight:700;letter-spacing:.03em;padding:2px 7px;border-radius:10px;}" +
    ".aqi.good{background:rgba(79,217,154,.16);color:#0E7040;}" +
    ".aqi.mod{background:rgba(255,207,107,.22);color:#7E6200;}" +
    ".aqi.bad{background:rgba(255,127,102,.20);color:#A03018;}" +
    ".btn{border:0;background:none;padding:4px;margin:-4px 0;cursor:pointer;color:var(--wx-soft,#5b7280);line-height:1;flex:0 0 auto;border-radius:6px;}" +
    ".btn svg{width:15px;height:15px;display:block;}" +
    ".btn:hover{color:var(--wx-ink,#1c2b33);}" +
    ".btn:focus-visible{outline:2px solid currentColor;outline-offset:1px;}" +
    ".srch{position:relative;flex:0 0 auto;}" +
    ".inp{position:absolute;top:26px;left:0;z-index:5;width:210px;padding:6px 8px;font:inherit;font-size:16px;" +
      "border:1px solid var(--wx-line,#cfdae0);border-radius:8px;background:var(--wx-bg,#fff);color:inherit;" +
      "box-shadow:0 6px 18px rgba(0,0,0,.14);display:none;}" +
    ".inp.on{display:block;}" +
    ".res{position:absolute;top:62px;left:0;z-index:6;width:230px;max-height:220px;overflow:auto;" +
      "background:var(--wx-bg,#fff);border:1px solid var(--wx-line,#cfdae0);border-radius:8px;" +
      "box-shadow:0 8px 22px rgba(0,0,0,.16);display:none;}" +
    ".res.on{display:block;}" +
    ".res button{display:flex;gap:7px;align-items:center;width:100%;text-align:left;border:0;background:none;" +
      "padding:8px 9px;font:inherit;font-size:12px;cursor:pointer;color:inherit;}" +
    ".res button:hover,.res button:focus-visible{background:rgba(127,160,175,.14);outline:none;}" +
    ".res .c{color:var(--wx-soft,#5b7280);font-size:11px;}" +
    ".res .me{font-weight:700;border-bottom:1px solid var(--wx-line,#cfdae0);}" +
    ":host(.wx-dark){--wx-ink:#e7eef2;--wx-soft:#9fb3bd;--wx-bg:#1b2429;--wx-line:#33454e;--wx-i-sun:#ffcf6b;--wx-i-cloud:#c7d6ea;--wx-i-moon:#dfe8f5;--wx-i-snow:#e8f0fb;--wx-i-rain:#7fb3ff;}" +
    ":host(.wx-dark) .t.frz{color:var(--wx-i-rain);}:host(.wx-dark) .t.cold{color:#8fd0ff;}:host(.wx-dark) .t.mild{color:#4fd99a;}:host(.wx-dark) .t.hot{color:var(--wx-i-sun);}:host(.wx-dark) .t.ext{color:#ff7f66;}" +
    ":host(.wx-dark) .aqi.good{color:#4fd99a;}:host(.wx-dark) .aqi.mod{color:var(--wx-i-sun);}:host(.wx-dark) .aqi.bad{color:#ff7f66;}" +
    "@media (max-width:640px){.city{max-width:96px;}.h{display:none;}.inp{width:190px;}.res{width:210px;}}";

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function tfetch(url, ms) {
    var c = typeof AbortController === "function" ? new AbortController() : null;
    var t = setTimeout(function () { if (c) c.abort(); }, ms || 8000);
    return fetch(url, c ? { signal: c.signal } : {}).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e; });
  }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }

  // One reading for a place: Open-Meteo from the visitor's browser first, the Worker's /api/point second.
  function reading(lat, lon) {
    lat = round2(lat); lon = round2(lon);
    var key = CKEY + lat + "," + lon, hit = null;
    try { hit = JSON.parse(sessionStorage.getItem(key) || "null"); } catch (e) {}
    if (hit && hit.T != null && Date.now() - hit.at < CACHE_MS) return Promise.resolve(hit);
    var q = "latitude=" + lat + "&longitude=" + lon;
    var out = { T: null, h: null, k: null, i: null, a: null };
    var fc = tfetch("https://api.open-meteo.com/v1/forecast?" + q + "&current=temperature_2m,relative_humidity_2m,weather_code,is_day&forecast_days=1&timezone=UTC")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var c = j && j.current; if (c) { out.T = c.temperature_2m; out.h = c.relative_humidity_2m; out.k = c.weather_code; out.i = c.is_day; } })
      .catch(function () {});
    var aq = tfetch("https://air-quality-api.open-meteo.com/v1/air-quality?" + q + "&current=us_aqi&timezone=UTC")
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { var a = j && j.current && j.current.us_aqi; if (a != null) out.a = Math.round(a); })
      .catch(function () {});
    return Promise.all([fc, aq]).then(function () {
      if (out.T != null || !BASE) return out;
      return tfetch(BASE + "/api/point?lat=" + lat + "&lon=" + lon)
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (p) { if (p && p.T != null) { out.T = p.T; out.h = p.h; out.k = p.k; out.i = p.i; if (out.a == null) out.a = p.a; } return out; })
        .catch(function () { return out; });
    }).then(function (o) {
      if (o.T != null) { o.at = Date.now(); try { sessionStorage.setItem(key, JSON.stringify(o)); } catch (e) {} }
      return o;
    });
  }

  function mount(host) {
    var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var style = document.createElement("style");
    style.textContent = CSS;
    var box = el("div", "wx");
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "off");

    var srch = el("div", "srch");
    var btn = el("button", "btn");
    btn.innerHTML = MAG;
    btn.type = "button";
    btn.setAttribute("aria-label", "Search weather for another city");
    btn.setAttribute("aria-expanded", "false");
    btn.title = "Search a city";
    var inp = el("input", "inp");
    inp.type = "search";
    inp.placeholder = "Search a city…";
    inp.setAttribute("aria-label", "Search a city for weather");
    inp.setAttribute("autocomplete", "off");
    inp.setAttribute("enterkeyhint", "search");
    var res = el("div", "res");
    srch.appendChild(btn); srch.appendChild(inp); srch.appendChild(res);

    var wrap = el("div", "root");
    wrap.appendChild(box);
    wrap.appendChild(srch);
    root.appendChild(style);
    root.appendChild(wrap);

    // Follow the HOST PAGE's theme (<html data-theme="gray">), not the OS.
    function applyTheme() {
      var dark = document.documentElement.getAttribute("data-theme") === "gray";
      if (host.classList) host.classList.toggle("wx-dark", dark);
    }
    applyTheme();
    try { new MutationObserver(applyTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); } catch (e) {}

    var mine = normalise(window.WH_LOC) || DUBAI;   // the clock's place
    var picked = null;                             // a searched city (this page view only)
    var seq = 0, timer = null;

    function normalise(l) {
      if (!l || typeof l.lat !== "number" || typeof l.lon !== "number") return null;
      return { lat: l.lat, lon: l.lon, cc: String(l.cc || "").toLowerCase(), place: l.place || l.name || "", name: l.name || "" };
    }
    function current() { return picked || mine; }

    function render(p, r) {
      box.textContent = "";
      if (p.cc) {
        var img = el("img", "f");
        img.src = BASE + "/flags/" + p.cc + ".svg";
        img.alt = p.name || p.cc.toUpperCase();
        img.title = p.name || "";
        img.width = 16; img.height = 16;
        img.decoding = "async";
        box.appendChild(img);
      }
      var k = kind(r.k, r.i == null ? 1 : r.i);
      if (k) {
        var ic = el("span", "ic");
        ic.innerHTML = ICON[k];
        ic.setAttribute("aria-hidden", "true");
        box.appendChild(ic);
      }
      box.appendChild(el("span", "city", p.place));
      box.appendChild(el("span", "t " + tClass(r.T), Math.round(r.T) + "°C"));
      if (r.h != null) box.appendChild(el("span", "h", Math.round(r.h) + "% RH"));
      if (r.a != null) box.appendChild(el("span", "aqi " + aqiClass(r.a), "AQI " + r.a));
      box.setAttribute("aria-label", "Weather in " + p.place + ": " + (WORDS[k] ? WORDS[k] + ", " : "") + Math.round(r.T) + " degrees Celsius" +
        (r.h != null ? ", humidity " + Math.round(r.h) + "%" : "") + (r.a != null ? ", air quality index " + r.a : ""));
      box.title = (picked ? "Searched city" : "Weather where you are") + " — data by Open-Meteo (CC BY 4.0)";
      wrap.classList.add("show");
    }

    function show() {
      var p = current(), my = ++seq;
      reading(p.lat, p.lon).then(function (r) {
        if (my !== seq) return;           // a newer place was asked for meanwhile
        if (r.T == null) return;          // no data: stay hidden, or keep the last good reading on screen
        render(p, r);
      });
      clearTimeout(timer);
      timer = setTimeout(function again() { if (document.hidden) { timer = setTimeout(again, 60000); return; } show(); }, REFRESH_MS);
    }

    // The clock publishes its place; follow it unless the visitor searched a city.
    document.addEventListener("wh:loc", function (e) {
      var l = normalise(e && e.detail);
      if (!l) return;
      if (mine && l.lat === mine.lat && l.lon === mine.lon && l.cc === mine.cc) return;
      mine = l;
      if (!picked) show();
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) { var p = current(), hit = null; try { hit = JSON.parse(sessionStorage.getItem(CKEY + round2(p.lat) + "," + round2(p.lon)) || "null"); } catch (e) {} if (!hit || Date.now() - hit.at > REFRESH_MS) show(); }
    });

    // ── search ──
    function closeSearch() {
      inp.classList.remove("on"); res.classList.remove("on");
      inp.value = ""; btn.setAttribute("aria-expanded", "false");
    }
    function meButton() {
      var b = el("button", "me");
      b.type = "button";
      b.appendChild(el("span", null, "↺ My location"));
      b.appendChild(el("span", "c", mine.place));
      b.addEventListener("click", function () { picked = null; closeSearch(); show(); });
      return b;
    }
    function list(hits) {
      res.textContent = "";
      if (picked) res.appendChild(meButton());
      hits.forEach(function (h) {
        var b = el("button");
        b.type = "button";
        b.appendChild(el("span", null, h.name));
        b.appendChild(el("span", "c", h.country || String(h.cc || "").toUpperCase()));
        b.addEventListener("click", function () {
          picked = { lat: Number(h.lat), lon: Number(h.lon), cc: String(h.cc || "").toLowerCase(), place: h.name, name: h.country || "" };
          closeSearch(); show();
        });
        res.appendChild(b);
      });
      res.classList.toggle("on", res.childNodes.length > 0);
    }
    btn.addEventListener("click", function () {
      var open = !inp.classList.contains("on");
      if (!open) { closeSearch(); return; }
      inp.classList.add("on"); btn.setAttribute("aria-expanded", "true");
      list([]);
      inp.focus();
    });
    inp.addEventListener("keydown", function (e) { if (e.key === "Escape") { closeSearch(); btn.focus(); } });
    document.addEventListener("click", function (e) { if (inp.classList.contains("on") && e.composedPath && e.composedPath().indexOf(host) < 0) closeSearch(); });
    var gseq = 0, gt = null;
    inp.addEventListener("input", function () {
      var q = inp.value.trim();
      clearTimeout(gt);
      if (q.length < 2) { list([]); return; }
      gt = setTimeout(function () {
        var my = ++gseq;
        tfetch(BASE + "/api/geocode?q=" + encodeURIComponent(q))
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (j) { if (my === gseq) list((j && j.results) || []); })
          .catch(function () {});
      }, 250);
    });

    show();
    return { el: box };
  }

  function boot() {
    var hosts = document.querySelectorAll("#hdr-wx, [data-wh-wx]");
    for (var i = 0; i < hosts.length; i++) mount(hosts[i]);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.WH_WX = { mount: mount, version: "2", origin: BASE };
})();
