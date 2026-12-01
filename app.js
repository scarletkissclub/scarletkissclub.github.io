// Scarlet Kiss public site: fills the staff, photo, moment and event sections from the data files the
// staff panel keeps up to date (data/*.json and roles.txt, the same file the VRChat world reads).
(function () {
  "use strict";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function getJson(path) {
    return fetch(path, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }

  function getText(path) {
    return fetch(path, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).catch(function () { return ""; });
  }

  // ---- announcements (newest first)
  getJson("data/announcements.json").then(function (list) {
    var box = document.getElementById("news-list");
    if (!list.length) { box.innerHTML = '<p class="empty-note">No announcements right now. Check the boards in the club lobby.</p>'; return; }
    box.innerHTML = list.slice().reverse().map(function (a) {
      return '<article class="news"><h3>' + esc(a.title || "Announcement") + "</h3>" + (a.date ? '<p class="news-date">' + esc(a.date) + "</p>" : "") +
             "<p>" + esc(a.text || "").replace(/\n/g, "<br>") + "</p></article>";
    }).join("");
  });

  // ---- staff introductions
  getJson("data/staff.json").then(function (staff) {
    var grid = document.getElementById("staff-grid");
    if (!staff.length) { grid.innerHTML = '<p class="empty-note">Staff introductions are coming soon.</p>'; return; }
    grid.innerHTML = staff.map(function (s) {
      var photo = s.photo ? esc(s.photo) : "assets/dancer_placeholder.png";
      var intro = s.intro ? '<p class="intro">' + esc(s.intro) + "</p>" : '<p class="intro empty">Introduction coming soon.</p>';
      return '<article class="card"><img src="' + photo + '" alt="' + esc(s.name) + '" loading="lazy">' +
             "<h3>" + esc(s.name) + '</h3><p class="role">' + esc(s.role) + "</p>" + intro + "</article>";
    }).join("");
  });

  // ---- photos and funny moments (a picture with a caption, or a quote on its own)
  function gallery(id, path, empty) {
    getJson(path).then(function (items) {
      var grid = document.getElementById(id);
      if (!items.length) { grid.innerHTML = '<p class="empty-note">' + empty + "</p>"; return; }
      items = items.slice().reverse();   // newest first
      grid.innerHTML = items.map(function (it) {
        var cap = it.caption ? "<figcaption>" + esc(it.caption) + (it.date ? " &middot; " + esc(it.date) : "") + "</figcaption>" : "";
        if (!it.image) return '<figure class="shot text-only"><blockquote>' + esc(it.caption || "") + "</blockquote>" + (it.date ? "<figcaption>" + esc(it.date) + "</figcaption>" : "") + "</figure>";
        return '<figure class="shot" data-full="' + esc(it.image) + '" data-caption="' + esc(it.caption || "") + '"><img src="' + esc(it.image) + '" alt="' + esc(it.caption || "") + '" loading="lazy">' + cap + "</figure>";
      }).join("");
    });
  }
  gallery("photo-grid", "data/photos.json", "Club photos are coming soon.");
  gallery("moment-grid", "data/moments.json", "The best moments will be collected here.");

  // ---- events: the [official events] section of roles.txt ("day or date | time | event | where")
  getText("roles.txt").then(function (text) {
    var list = document.getElementById("events-list");
    var lines = [], on = false;
    text.split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      var head = line.match(/^\[(.+)\]$/);
      if (head) { var k = head[1].toLowerCase().replace(/[\s_-]/g, ""); on = k === "officialevents" || k === "official" || k === "events" || k === "scarletkissevents"; return; }
      if (on && line && line.charAt(0) !== "#") lines.push(line);
    });
    if (!lines.length) { list.innerHTML = '<p class="empty-note">No events posted yet. Check the events board in the club lobby.</p>'; return; }
    list.innerHTML = lines.map(function (l) {
      var f = l.split("|").map(function (x) { return x.trim(); });
      return '<div class="event"><span class="when">' + esc(f[0] || "") + '</span><span class="time">' + esc(f[1] || "") +
             '</span><span class="what"><strong>' + esc(f[2] || "") + "</strong>" + (f[3] ? " <span>&middot; " + esc(f[3]) + "</span>" : "") + "</span></div>";
    }).join("");
  });

  // ---- lightbox
  var box = document.getElementById("lightbox");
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

  // ---- copy the Patreon link
  var copy = document.getElementById("copy-patreon");
  copy.addEventListener("click", function () {
    var url = document.getElementById("patreon").href;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () {
      copy.textContent = "Copied!";
    }, function () {
      window.getSelection().selectAllChildren(document.getElementById("patreon"));
      copy.textContent = "Press Ctrl+C";
    });
    setTimeout(function () { copy.textContent = "Copy link"; }, 2500);
  });
})();
