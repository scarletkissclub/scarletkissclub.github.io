// Scarlet Kiss public site. Every page shares this script; each part runs only on the page that has its box.
// The content comes from the files the staff panel keeps up to date (data/*.json and roles.txt, the same file the
// VRChat world reads), so owners and staff change the site without touching these pages.
(function () {
  "use strict";

  var DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var INQUIRY_TYPES = ["Poster", "Report", "Partnership", "Request", "Other"];

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function lines(s) { return esc(s).replace(/\n/g, "<br>"); }
  function safeUrl(u) { u = String(u || "").trim(); return /^https:\/\//i.test(u) ? u : ""; }
  function getJson(path) {
    return fetch(path, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : []; }).then(function (v) { return Array.isArray(v) ? v : []; }).catch(function () { return []; });
  }
  function getText(path) {
    return fetch(path, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return ""; });
  }
  function empty(text) { return '<p class="empty-note">' + text + "</p>"; }

  // ---- menu: the current page is highlighted; on phones the menu folds behind a button
  var page = document.body.getAttribute("data-page");
  Array.prototype.forEach.call(document.querySelectorAll("#site-nav a"), function (a) {
    if (a.getAttribute("data-page") === page) { a.classList.add("on"); a.setAttribute("aria-current", "page"); }
  });
  var toggle = document.querySelector(".menu-toggle");
  if (toggle) toggle.addEventListener("click", function () {
    var open = document.body.classList.toggle("menu-open");
    toggle.setAttribute("aria-expanded", open ? "true" : "false");
  });

  // ---- announcements (newest first)
  if ($("news-list")) getJson("data/announcements.json").then(function (list) {
    if (!list.length) { $("news-list").innerHTML = empty("No announcements right now. Check the boards in the club lobby."); return; }
    $("news-list").innerHTML = list.slice().reverse().map(function (a) {
      return '<article class="news"><h3>' + esc(a.title || "Announcement") + "</h3>" + (a.date ? '<p class="news-date">' + esc(a.date) + "</p>" : "") +
             "<p>" + lines(a.text) + "</p></article>";
    }).join("");
  });

  // ---- staff introductions
  if ($("staff-grid")) getJson("data/staff.json").then(function (staff) {
    if (!staff.length) { $("staff-grid").innerHTML = empty("Staff introductions are coming soon."); return; }
    $("staff-grid").innerHTML = staff.map(function (s) {
      var photo = s.photo ? esc(s.photo) : "assets/dancer_placeholder.png";
      var intro = s.intro ? '<p class="intro">' + esc(s.intro) + "</p>" : '<p class="intro empty">Introduction coming soon.</p>';
      return '<article class="card"><img src="' + photo + '" alt="' + esc(s.name) + '" loading="lazy">' +
             "<h3>" + esc(s.name) + '</h3><p class="role">' + esc(s.role) + "</p>" + intro + "</article>";
    }).join("");
  });

  // ---- club photos
  if ($("photo-grid")) getJson("data/photos.json").then(function (items) {
    if (!items.length) { $("photo-grid").innerHTML = empty("Club photos are coming soon."); return; }
    $("photo-grid").innerHTML = items.slice().reverse().map(function (it) {
      if (!it.image) return "";
      var cap = it.caption ? "<figcaption>" + esc(it.caption) + (it.date ? " &middot; " + esc(it.date) : "") + "</figcaption>" : "";
      return '<figure class="shot" data-full="' + esc(it.image) + '" data-caption="' + esc(it.caption || "") + '"><img src="' + esc(it.image) + '" alt="' + esc(it.caption || "Club photo") + '" loading="lazy">' + cap + "</figure>";
    }).join("");
  });

  // ---- weekly schedule: one entry per day ({ day, title, time, details })
  if ($("schedule-list")) getJson("data/schedule.json").then(function (list) {
    var byDay = {};
    list.forEach(function (d) { if (d && d.day) byDay[d.day] = d; });
    var any = DAYS.some(function (d) { var e = byDay[d]; return e && (e.title || e.time || e.details); });
    if (!any) { $("schedule-list").innerHTML = empty("The weekly schedule is coming soon."); return; }
    $("schedule-list").innerHTML = DAYS.map(function (d) {
      var e = byDay[d] || {};
      var off = !(e.title || e.time || e.details);
      return '<article class="day' + (off ? " off" : "") + '"><h3>' + d + "</h3>" +
        (off ? '<p class="day-title">Nothing scheduled</p>' :
          (e.title ? '<p class="day-title">' + esc(e.title) + "</p>" : "") + (e.time ? '<p class="day-time">' + esc(e.time) + "</p>" : "") +
          (e.details ? '<p class="day-details">' + lines(e.details) + "</p>" : "")) + "</article>";
    }).join("");
  });

  // ---- events: the [official events] section of roles.txt ("day or date | time | event | where")
  if ($("events-list")) getText("roles.txt").then(function (text) {
    var found = [], on = false;
    text.split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim(), head = line.match(/^\[(.+)\]$/);
      if (head) { var k = head[1].toLowerCase().replace(/[\s_-]/g, ""); on = k === "officialevents" || k === "official" || k === "events" || k === "scarletkissevents"; return; }
      if (on && line && line.charAt(0) !== "#") found.push(line);
    });
    if (!found.length) { $("events-list").innerHTML = empty("No events posted yet. Check the weekly schedule and the events board in the club lobby."); return; }
    $("events-list").innerHTML = found.map(function (l) {
      var f = l.split("|").map(function (x) { return x.trim(); });
      return '<div class="event"><span class="when">' + esc(f[0] || "") + '</span><span class="time">' + esc(f[1] || "") +
             '</span><span class="what"><strong>' + esc(f[2] || "") + "</strong>" + (f[3] ? " <span>&middot; " + esc(f[3]) + "</span>" : "") + "</span></div>";
    }).join("");
  });

  // ---- partners
  if ($("partner-grid")) getJson("data/partners.json").then(function (list) {
    list = list.filter(function (p) { return p && p.name; });
    if (!list.length) { $("partner-grid").innerHTML = empty("Our partners will be listed here soon."); return; }
    $("partner-grid").innerHTML = list.map(function (p) {
      var url = safeUrl(p.link);
      return '<article class="partner">' + (p.photo ? '<img src="' + esc(p.photo) + '" alt="' + esc(p.name) + '" loading="lazy">' : "") +
        '<div class="partner-body"><h3>' + esc(p.name) + "</h3>" + (p.description ? "<p>" + lines(p.description) + "</p>" : "") +
        (url ? '<a class="button" href="' + esc(url) + '" target="_blank" rel="noopener">Visit</a>' : "") + "</div></article>";
    }).join("");
  });

  // ---- support: one button per platform
  if ($("support-links")) getJson("data/links.json").then(function (list) {
    list = list.filter(function (l) { return l && l.name && safeUrl(l.url); });
    if (!list.length) { $("support-links").innerHTML = empty("Support links are coming soon."); return; }
    $("support-links").innerHTML = list.map(function (l) {
      return '<a class="platform" href="' + esc(safeUrl(l.url)) + '" target="_blank" rel="noopener"><span class="platform-name">' + esc(l.name) + "</span>" +
        (l.note ? '<span class="platform-note">' + esc(l.note) + "</span>" : "") + "</a>";
    }).join("");
  });

  // ---- answered questions on the Contact page, with a filter by type and a search
  if ($("faq-list")) getJson("data/faq.json").then(function (list) {
    var type = "All";
    $("faq-filter").innerHTML = ["All"].concat(INQUIRY_TYPES).map(function (t) {
      return '<button type="button" class="filter' + (t === "All" ? " on" : "") + '" data-type="' + t + '">' + t + "</button>";
    }).join("");
    function render() {
      var q = $("faq-search").value.trim().toLowerCase();
      var shown = list.slice().reverse().filter(function (f) {
        return (type === "All" || f.type === type) && (!q || (String(f.question) + " " + String(f.answer)).toLowerCase().indexOf(q) >= 0);
      });
      $("faq-list").innerHTML = shown.length ? shown.map(function (f) {
        return '<article class="faq"><p class="faq-type">' + esc(f.type || "Other") + (f.date ? " &middot; " + esc(f.date) : "") + "</p>" +
          '<p class="faq-q">' + lines(f.question) + '</p><p class="faq-a">' + lines(f.answer) + "</p></article>";
      }).join("") : empty(list.length ? "No answered questions match that." : "Answered questions will appear here.");
    }
    $("faq-filter").addEventListener("click", function (e) {
      var b = e.target.closest("[data-type]");
      if (!b) return;
      type = b.getAttribute("data-type");
      Array.prototype.forEach.call(document.querySelectorAll("#faq-filter .filter"), function (x) { x.classList.toggle("on", x === b); });
      render();
    });
    $("faq-search").addEventListener("input", render);
    render();
  });

  // ---- contact form: sent to the staff panel's server, which keeps it for staff only
  var form = $("contact-form");
  if (form) {
    var opened = Date.now();
    var api = String(window.SK_API || "").replace(/\/+$/, "");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var box = $("contact-msg"), button = form.querySelector("button[type=submit]");
      function say(text, good) { box.textContent = text; box.className = "msg " + (good ? "good" : "bad"); box.hidden = false; }
      var data = new FormData(form);
      var body = {
        type: data.get("type") || "", name: data.get("name") || "", inDiscord: data.get("inDiscord") || "", discord: data.get("discord") || "",
        message: data.get("message") || "", consent: data.get("consent") || "", website: data.get("website") || "", t: Date.now() - opened
      };
      if (!body.type || !String(body.message).trim() || !body.consent) { say("Please fill in the required fields (marked *)."); return; }
      if (!api) { say("The contact form isn't connected yet. Please ask in the Discord for now."); return; }
      button.disabled = true;
      say("Sending...", true);
      fetch(api + "/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || "Something went wrong. Try again."); return j; }); })
        .then(function (j) { form.reset(); say(j.message || "Thank you! The staff team will read your message.", true); },
              function (err) { say(err.message); })
        .then(function () { button.disabled = false; });
    });
  }

  // ---- photo lightbox
  var box = $("lightbox");
  if (box) {
    document.addEventListener("click", function (e) {
      var shot = e.target.closest ? e.target.closest(".shot[data-full]") : null;
      if (shot) {
        box.querySelector("img").src = shot.getAttribute("data-full");
        box.querySelector(".lightbox-caption").textContent = shot.getAttribute("data-caption");
        box.hidden = false;
      } else if (e.target === box || e.target.classList.contains("lightbox-close")) {
        box.hidden = true;
      }
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") box.hidden = true; });
  }
})();
