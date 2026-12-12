(function () {
  "use strict";

  var API = "https://egypt-data-api.amr-hamdy-ah93.workers.dev";
  var isEN = (document.documentElement.lang || "ar").slice(0, 2).toLowerCase() === "en";

  var T = isEN
    ? {
        ok: "response received",
        err: "request failed",
        live: "live response",
        kept: "kept the saved example",
        pillOk: "API is up",
        pillErr: "API did not answer",
        pillWait: "checking",
        loading: "Fetching the live response\u2026",
        ms: "ms",
        failed: "The browser could not reach the API just now. The saved example below is from 12 December 2026."
      }
    : {
        ok: "الرد وصل",
        err: "الطلب فشل",
        live: "رد مباشر",
        kept: "المعروض مثال محفوظ",
        pillOk: "الخدمة شغالة",
        pillErr: "الخدمة مش بترد",
        pillWait: "بنتأكد",
        loading: "بنجيب الرد من الخدمة\u2026",
        ms: "مللي ثانية",
        failed: "المتصفح مقدرش يوصل للخدمة دلوقتي. المثال اللي تحت محفوظ من ١٢ ديسمبر ٢٠٢٦."
      };

  function clock() {
    var d = new Date();
    return d.toLocaleTimeString("en-GB", { hour12: false });
  }

  function get(path) {
    var url = API + path;
    var started = Date.now();
    return fetch(url, { headers: { accept: "application/json" }, cache: "no-store" })
      .then(function (res) {
        return res.text().then(function (body) {
          return { res: res, body: body, url: url, ms: Date.now() - started };
        });
      })
      .then(function (r) {
        var data;
        try {
          data = JSON.parse(r.body);
        } catch (e) {
          throw new Error("not JSON");
        }
        if (!r.res.ok) {
          var err = new Error("HTTP " + r.res.status);
          err.data = data;
          err.url = r.url;
          err.ms = r.ms;
          err.status = r.res.status;
          throw err;
        }
        return { data: data, url: r.url, ms: r.ms, status: r.res.status };
      });
  }

  /* header status pill */
  var pill = document.getElementById("api-status");
  var pillText = document.getElementById("api-status-text");
  if (pill && pillText) {
    get("/health")
      .then(function (r) {
        var up = r.data && r.data.status === "ok";
        pill.className = "status-pill " + (up ? "ok" : "down");
        pillText.textContent = up ? T.pillOk : T.pillErr;
        pill.title = API + "/health";
      })
      .catch(function () {
        pill.className = "status-pill down";
        pillText.textContent = T.pillErr;
      });
  }

  /* live panel */
  var tabs = Array.prototype.slice.call(document.querySelectorAll("#live-tabs .tab"));
  var pre = document.getElementById("live-pre");
  var state = document.getElementById("live-state");
  var stateText = document.getElementById("live-state-text");
  var timeEl = document.getElementById("live-time");
  var urlEl = document.getElementById("live-url");

  function loadLive(btn) {
    if (!btn) return;
    tabs.forEach(function (b) {
      b.setAttribute("aria-selected", b === btn ? "true" : "false");
    });
    var path = btn.getAttribute("data-path");
    if (urlEl) urlEl.textContent = API + path;
    if (pre) {
      pre.className = "live-body";
      pre.textContent = T.loading;
    }
    if (state) {
      state.className = "state";
      if (stateText) stateText.textContent = "";
    }
    get(path)
      .then(function (r) {
        if (pre) pre.textContent = JSON.stringify(r.data, null, 2);
        if (state) state.className = "state ok";
        if (stateText) stateText.textContent = T.ok + " \u00b7 HTTP " + r.status + " \u00b7 " + r.ms + " " + T.ms;
        if (timeEl) timeEl.textContent = clock();
      })
      .catch(function (e) {
        if (pre) {
          pre.className = "live-body err";
          pre.textContent = (e && e.data ? JSON.stringify(e.data, null, 2) : "") + "\n" + T.failed;
        }
        if (state) state.className = "state err";
        if (stateText) stateText.textContent = T.err + (e && e.status ? " \u00b7 HTTP " + e.status : "");
        if (timeEl) timeEl.textContent = clock();
      });
  }

  tabs.forEach(function (btn) {
    btn.addEventListener("click", function () {
      loadLive(btn);
    });
  });

  /* endpoint cards: replace the saved example with the live response */
  Array.prototype.slice.call(document.querySelectorAll(".ep-card[data-path]")).forEach(function (card) {
    var path = card.getAttribute("data-path");
    var box = card.querySelector(".json");
    var badge = card.querySelector(".ep-state");
    var badgeText = card.querySelector(".ep-state-text");
    var cap = card.querySelector(".cap-note");
    var savedCap = cap ? cap.textContent : "";
    get(path)
      .then(function (r) {
        if (box) {
          box.textContent = JSON.stringify(r.data, null, 2);
          box.setAttribute("data-live", "1");
        }
        if (badge) badge.className = "ep-state ok";
        if (badgeText) badgeText.textContent = T.live;
        if (cap) cap.textContent = T.live + " \u00b7 " + clock() + " \u00b7 HTTP " + r.status;
      })
      .catch(function () {
        if (badge) badge.className = "ep-state err";
        if (badgeText) badgeText.textContent = T.kept;
        if (cap) cap.textContent = savedCap;
      });
  });

  if (tabs.length) loadLive(tabs[0]);
})();
