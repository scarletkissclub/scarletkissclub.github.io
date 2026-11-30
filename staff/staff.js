// Scarlet Kiss staff panel.
// Staff sign in with their VRChat name and password (the first time with the starting password, then their own,
// with an email address for resets), through the panel's server (window.SK_API). It edits the files the world and
// the public site read: roles.txt (roles + staff board sections, the same format as the old Pastebin) and
// data/staff.json, data/photos.json, data/moments.json. Every save is a commit with the staff member's name.
// With no server configured (or ?demo) it runs in demo mode: it reads the site's own files and saves nothing.
(function () {
  "use strict";
  var API = (window.SK_API || "").replace(/\/+$/, "");
  var DEMO = !API || /[?&]demo\b/.test(location.search);

  // the roles the world knows, in its order ("co-owner" counts as owner in the world)
  var ROLES = [
    ["owner", "Owner"], ["co-owner", "Co-owner", "same as owner"], ["head of security", "Head of Security"], ["security", "Security"],
    ["bouncer", "Bouncer"], ["silent security", "Silent Security", "never shown to guests"], ["bartender", "Bartender"], ["dancer", "Dancer"],
    ["photographer", "Photographer"], ["dj", "DJ"], ["vip", "VIP"], ["supporter", "Supporter"], ["verified guest", "Verified Guest", "let in at the door"]
  ];
  var ALIASES = {
    owner: "owner", owners: "owner", coowner: "co-owner", headofsecurity: "head of security", headsecurity: "head of security", hos: "head of security",
    security: "security", bouncer: "bouncer", bouncers: "bouncer", doorman: "bouncer", silentsecurity: "silent security", spy: "silent security", spies: "silent security",
    bartender: "bartender", bartenders: "bartender", dancer: "dancer", dancers: "dancer", photographer: "photographer", photographers: "photographer",
    videographer: "photographer", dj: "dj", djs: "dj", vip: "vip", vips: "vip", supporter: "supporter", supporters: "supporter",
    verified: "verified guest", verifiedguest: "verified guest", verifiedguests: "verified guest"
  };
  var SECTIONS = [
    ["official events", "Official events", "one per line:  day or date | time | event | where"],
    ["host events", "Host events", "events Host-tier supporters run:  date | time | event | host | where"],
    ["blacklist", "Blacklist", "one per line:  Player: VRChat name - reason   or   Group: group name - reason"],
    ["dancers", "Dancer locker profiles", "one per locker:  locker | display name | title | introduction | more about them | link"]
  ];

  var token = null, me = null;
  var files = {};          // path -> { sha, original }
  var model = null;        // parsed roles.txt
  var staff = [], photos = [], moments = [];
  var uploads = [];        // { path, data (base64), preview (data URL) }
  var previews = {};       // path -> data URL, for pictures not on the site yet
  var changes = [];
  var dirty = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function norm(s) { return String(s).trim().toLowerCase(); }
  function keyOf(k) { return ALIASES[k.toLowerCase().replace(/[\s_-]/g, "")] || null; }
  function setStatus(t) { $("status").textContent = t; }
  function markDirty(path, what) {
    dirty[path] = true;
    if (what) changes.push(what);
    $("save").disabled = false;
    setStatus("Unsaved changes");
  }
  function can(a) { return me && me.abilities && (me.abilities.admin || me.abilities[a]); }

  // ------------------------------------------------------------------ sign in (VRChat name + password)

  var setupToken = null, resetToken = null;

  function show(id) { ["login", "setup", "reset"].forEach(function (s) { $(s).hidden = s !== id; }); }
  function msg(id, text, good) { var e = $(id); e.textContent = text || ""; e.className = "msg " + (good ? "good" : "bad"); e.hidden = !text; }
  function signedIn(r) { token = r.token; sessionStorage.setItem("sk_token", token); me = r.user; show(null); load(); }

  function start() {
    if (DEMO) $("demo-banner").hidden = false;
    var m = location.hash.match(/#reset=([^&]+)/);
    if (m) { resetToken = decodeURIComponent(m[1]); history.replaceState(null, "", location.pathname + location.search); show("reset"); return; }
    token = sessionStorage.getItem("sk_token");
    if (!token) return show("login");
    api("GET", "/api/me").then(function (r) { me = r; load(); }, function () { sessionStorage.removeItem("sk_token"); token = null; show("login"); });
  }

  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    msg("login-msg", "");
    api("POST", "/api/login", { username: $("login-name").value, password: $("login-pass").value }).then(function (r) {
      $("login-pass").value = "";
      if (r.setup) { setupToken = r.setup; $("setup-hello").textContent = "Hi " + r.name + ". Choose your own password and give an email address for password resets."; show("setup"); return; }
      signedIn(r);
    }, function (err) { msg("login-msg", err.message); });
  });

  $("forgot-link").addEventListener("click", function (e) { e.preventDefault(); $("login-form").hidden = true; $("forgot-form").hidden = false; $("forgot-name").value = $("login-name").value; msg("login-msg", ""); });
  $("back-to-login").addEventListener("click", function (e) { e.preventDefault(); $("login-form").hidden = false; $("forgot-form").hidden = true; msg("login-msg", ""); });
  $("forgot-form").addEventListener("submit", function (e) {
    e.preventDefault();
    api("POST", "/api/forgot", { username: $("forgot-name").value }).then(function (r) { msg("login-msg", r.message, true); }, function (err) { msg("login-msg", err.message); });
  });

  $("setup-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("setup-pass").value !== $("setup-pass2").value) return msg("setup-msg", "The two passwords don't match.");
    api("POST", "/api/setup", { setup: setupToken, password: $("setup-pass").value, email: $("setup-email").value }).then(signedIn, function (err) { msg("setup-msg", err.message); });
  });

  $("reset-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("reset-pass").value !== $("reset-pass2").value) return msg("reset-msg", "The two passwords don't match.");
    api("POST", "/api/reset", { token: resetToken, password: $("reset-pass").value }).then(signedIn, function (err) { msg("reset-msg", err.message); });
  });

  $("password-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("pw-new").value !== $("pw-new2").value) return msg("pw-msg", "The two new passwords don't match.");
    api("POST", "/api/password", { current: $("pw-current").value, password: $("pw-new").value, email: $("pw-email").value }).then(function (r) {
      msg("pw-msg", r.message + " A confirmation email is on its way.", true);
      $("password-form").reset();
    }, function (err) { msg("pw-msg", err.message); });
  });
  document.querySelector("#password-box .lightbox-close").onclick = function () { $("password-box").hidden = true; msg("pw-msg", ""); };

  function api(method, path, body) {
    if (DEMO) return demoApi(method, path, body);
    var headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(API + path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; });
    });
  }

  // demo mode: the same screens, nothing leaves the browser ("staff123" shows the first sign-in)
  function demoApi(method, path, body) {
    var everything = { admin: true, door: true, content: true };
    var user = { name: sessionStorage.getItem("sk_demo_name") || "Demo staff member", roles: ["owner"], abilities: everything };
    var sign = function (name) { sessionStorage.setItem("sk_demo_name", name || "Demo staff member"); user.name = name || user.name; return { token: "demo", user: user }; };
    return new Promise(function (resolve, reject) {
      if (path === "/api/login") {
        if (!String(body.username || "").trim()) return reject(new Error("Enter your VRChat name."));
        if (body.password === "staff123") return resolve({ setup: "demo", name: body.username.trim() });
        return resolve(sign(body.username.trim()));
      }
      if (path === "/api/setup") {
        if (String(body.password || "").length < 8) return reject(new Error("Choose a password of at least 8 characters."));
        if (body.password === "staff123") return reject(new Error("Choose your own password, not the starting one."));
        return resolve(sign($("login-name").value.trim()));
      }
      if (path === "/api/reset") return String(body.password || "").length < 8 ? reject(new Error("Choose a password of at least 8 characters.")) : resolve(sign(user.name));
      if (path === "/api/forgot") return resolve({ message: "If that account has an email address, a reset link is on its way. It works for 1 hour. (Demo: no email is sent.)" });
      if (path === "/api/password") return resolve({ message: "Password changed (demo)." });
      if (path === "/api/me") return resolve(user);
      if (path === "/api/accounts") {
        var out = [];
        ROLES.slice(0, 10).forEach(function (r) { model.roles[r[0]].forEach(function (n, i) { if (!out.some(function (o) { return norm(o.name) === norm(n); })) out.push({ name: n, roles: [r[1]], set: i % 2 === 0, email: i % 2 === 0 ? "ex***@example.com" : "" }); }); });
        return resolve(out);
      }
      if (path === "/api/accounts/reset") return resolve({ message: "Done (demo)." });
      if (path.indexOf("/api/file?path=") === 0) {
        var p = decodeURIComponent(path.split("=")[1]);
        return fetch("../" + p, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) { resolve({ content: t, sha: null }); });
      }
      reject(new Error("Not in the demo"));
    });
  }

  function readFile(path) {
    return api("GET", "/api/file?path=" + encodeURIComponent(path)).then(function (r) { files[path] = { sha: r.sha, original: r.content }; return r.content; });
  }

  function load() {
    $("app").hidden = false;
    $("who").innerHTML = esc(me.name) + ' <button id="change-pw" type="button">Password</button> <button id="logout" type="button">Sign out</button>';
    $("logout").onclick = function () { sessionStorage.removeItem("sk_token"); sessionStorage.removeItem("sk_demo_name"); location.reload(); };
    $("change-pw").onclick = function () { $("password-box").hidden = false; };
    setStatus("Loading...");
    Promise.all([readFile("roles.txt"), readFile("data/staff.json"), readFile("data/photos.json"), readFile("data/moments.json")]).then(function (t) {
      model = parseRoles(t[0]);
      staff = parseJson(t[1]); photos = parseJson(t[2]); moments = parseJson(t[3]);
      renderRoles(); renderBoard(); renderSite();
      setStatus("Everything is up to date");
      if (!can("content")) document.querySelector('[data-tab="site"]').hidden = true;
      if (!me.abilities.admin) { document.querySelector('[data-tab="board"]').hidden = true; document.querySelector('[data-tab="accounts"]').hidden = true; }
      else renderAccounts();
    }, function (e) { setStatus("Couldn't load the lists: " + e.message); });
  }

  // ------------------------------------------------------------------ accounts (owners)

  function renderAccounts() {
    api("GET", "/api/accounts").then(function (list) {
      $("account-list").innerHTML = list.map(function (a) {
        return '<div class="role"><div class="role-name">' + esc(a.name) + "<small>" + esc(a.roles.join(", ")) + '</small></div><div class="chips">' +
          (a.set ? '<span class="status-set">Password set' + (a.email ? " &middot; " + esc(a.email) : "") + "</span>" : '<span class="status-unset">Not set up yet (opens with the starting password)</span>') +
          (a.set ? ' <button type="button" data-reset-account="' + esc(a.name) + '">Reset to starting password</button>' : "") + "</div></div>";
      }).join("") || '<p class="none">Nobody on the staff list yet.</p>';
    }, function (e) { $("account-list").innerHTML = '<p class="error">' + esc(e.message) + "</p>"; });
  }

  $("account-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-reset-account]");
    if (!b) return;
    var n = b.getAttribute("data-reset-account");
    if (!confirm("Reset " + n + "'s account? Their password stops working and they sign in with the starting password next time.")) return;
    api("POST", "/api/accounts/reset", { name: n }).then(function (r) { setStatus(r.message); renderAccounts(); }, function (err) { setStatus(err.message); });
  });

  function parseJson(t) { try { var v = JSON.parse(t || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }

  // ------------------------------------------------------------------ roles.txt

  function parseRoles(text) {
    var m = { roles: {}, extra: [], sections: [] };
    ROLES.forEach(function (r) { m.roles[r[0]] = []; });
    var section = null;
    text.split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim();
      var head = line.match(/^\[(.+)\]$/);
      if (head) { section = { name: head[1].trim(), lines: [] }; m.sections.push(section); return; }
      if (section) { if (line) section.lines.push(line); return; }
      if (!line || line.charAt(0) === "#") return;
      var c = line.indexOf(":"), k = c > 0 ? keyOf(line.slice(0, c)) : null;
      if (!k) { m.extra.push(line); return; }
      line.slice(c + 1).split(",").forEach(function (n) { n = n.trim(); if (n && !m.roles[k].some(function (x) { return norm(x) === norm(n); })) m.roles[k].push(n); });
    });
    SECTIONS.forEach(function (s) {
      if (!m.sections.some(function (x) { return x.name.toLowerCase() === s[0]; })) m.sections.push({ name: s[0], lines: ["# " + s[2]] });
    });
    return m;
  }

  function writeRoles(m) {
    var out = ["# Scarlet Kiss staff roles - one line per role:  role: Name, Name"];
    ROLES.forEach(function (r) { out.push(r[0] + ":" + (m.roles[r[0]].length ? " " + m.roles[r[0]].join(", ") : "")); });
    m.extra.forEach(function (l) { out.push(l); });
    out.push("", "# Staff board (staff rooms). Lines starting with # are notes and are ignored.");
    m.sections.forEach(function (s) { out.push("[" + s.name + "]"); s.lines.forEach(function (l) { out.push(l); }); out.push(""); });
    return out.join("\n").replace(/\n+$/, "\n");
  }

  function editableRole(k) { return me.abilities.admin || (me.abilities.door && k === "verified guest"); }

  function renderRoles() {
    var q = norm($("search").value);
    $("add-role").innerHTML = ROLES.filter(function (r) { return editableRole(r[0]); }).map(function (r) { return '<option value="' + r[0] + '">' + r[1] + "</option>"; }).join("");
    $("role-list").innerHTML = ROLES.map(function (r) {
      var names = model.roles[r[0]], lock = !editableRole(r[0]);
      var chips = names.length ? names.map(function (n, i) {
        var hit = q && norm(n).indexOf(q) >= 0;
        return '<span class="chip' + (hit ? " hit" : "") + (lock ? " locked" : "") + '">' + esc(n) + ' <button type="button" data-remove="' + r[0] + '" data-i="' + i + '" title="Remove">&times;</button></span>';
      }).join("") : '<span class="none">nobody</span>';
      return '<div class="role"><div class="role-name">' + r[1] + (r[2] ? "<small>" + r[2] + "</small>" : "") + '</div><div class="chips">' + chips + "</div></div>";
    }).join("");
    // search results
    var res = $("search-results");
    if (!q) { res.hidden = true; return; }
    var found = [];
    ROLES.forEach(function (r) { model.roles[r[0]].forEach(function (n) { if (norm(n).indexOf(q) >= 0) found.push("<strong>" + esc(n) + "</strong> &middot; " + r[1]); }); });
    res.innerHTML = found.length ? found.join("<br>") : "Nobody called that is on the list yet. Type their exact VRChat name in the box on the right to add them.";
    res.hidden = false;
  }

  $("search").addEventListener("input", renderRoles);
  $("add-button").addEventListener("click", function () {
    var n = $("add-name").value.trim(), k = $("add-role").value;
    if (!n || !k) return;
    if (n.indexOf(",") >= 0 || n.indexOf(":") >= 0) { setStatus("Names can't contain commas or colons"); return; }
    if (model.roles[k].some(function (x) { return norm(x) === norm(n); })) { setStatus(n + " is already " + label(k)); return; }
    model.roles[k].push(n);
    $("add-name").value = "";
    markDirty("roles.txt", "added " + n + " as " + label(k));
    renderRoles();
  });
  $("add-name").addEventListener("keydown", function (e) { if (e.key === "Enter") $("add-button").click(); });
  $("role-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-remove]");
    if (!b) return;
    var k = b.getAttribute("data-remove"), i = +b.getAttribute("data-i"), n = model.roles[k][i];
    if (!confirm("Remove " + n + " from " + label(k) + "?")) return;
    model.roles[k].splice(i, 1);
    markDirty("roles.txt", "removed " + n + " from " + label(k));
    renderRoles();
  });
  function label(k) { for (var i = 0; i < ROLES.length; i++) if (ROLES[i][0] === k) return ROLES[i][1]; return k; }

  // ------------------------------------------------------------------ staff board sections

  function renderBoard() {
    $("board-sections").innerHTML = SECTIONS.map(function (s, i) {
      var sec = model.sections.filter(function (x) { return x.name.toLowerCase() === s[0]; })[0];
      var body = sec.lines.filter(function (l) { return l.charAt(0) !== "#"; }).join("\n");
      return '<div class="board-section"><label for="sec-' + i + '">' + s[1] + '</label><p class="hint">' + esc(s[2]) + '</p><textarea id="sec-' + i + '" data-section="' + s[0] + '"' + (me.abilities.admin ? "" : " readonly") + ">" + esc(body) + "</textarea></div>";
    }).join("");
  }
  $("board-sections").addEventListener("input", function (e) {
    var t = e.target, name = t.getAttribute("data-section");
    if (!name) return;
    var sec = model.sections.filter(function (x) { return x.name.toLowerCase() === name; })[0];
    var notes = sec.lines.filter(function (l) { return l.charAt(0) === "#"; });
    sec.lines = notes.concat(t.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean));
    if (!dirty["roles.txt"] || changes.indexOf("edited " + name) < 0) markDirty("roles.txt", "edited " + name); else markDirty("roles.txt");
  });

  // ------------------------------------------------------------------ website content

  function imgSrc(p) { return previews[p] || (p ? "../" + p : "../assets/dancer_placeholder.png"); }

  function renderSite() {
    $("staff-edit").innerHTML = staff.map(function (s, i) {
      return '<div class="edit-item"><img src="' + esc(imgSrc(s.photo)) + '" alt=""><div class="fields">' +
        '<input type="text" data-staff="' + i + '" data-field="name" value="' + esc(s.name) + '" placeholder="Name">' +
        '<input type="text" data-staff="' + i + '" data-field="role" value="' + esc(s.role) + '" placeholder="Role (for example Security · Bartender)">' +
        '<textarea data-staff="' + i + '" data-field="intro" placeholder="A short introduction">' + esc(s.intro) + "</textarea></div>" +
        '<div class="side"><label class="button" style="padding:4px 10px;font-size:11px">Photo<input type="file" accept="image/*" data-staff-photo="' + i + '" hidden></label>' +
        '<button type="button" data-staff-move="' + i + '" data-dir="-1">Up</button><button type="button" data-staff-move="' + i + '" data-dir="1">Down</button>' +
        '<button type="button" data-staff-del="' + i + '">Remove</button></div></div>';
    }).join("") || '<p class="none">No introductions yet.</p>';
    $("photos-edit").innerHTML = gallery(photos, "photo");
    $("moments-edit").innerHTML = gallery(moments, "moment");
  }

  function gallery(list, kind) {
    if (!list.length) return '<p class="none">Nothing yet.</p>';
    return list.map(function (it, i) {
      return '<div class="edit-item">' + (it.image ? '<img src="' + esc(imgSrc(it.image)) + '" alt="">' : '<div></div>') +
        '<div class="fields"><input type="text" data-' + kind + '="' + i + '" data-field="caption" value="' + esc(it.caption) + '" placeholder="Caption">' +
        '<input type="text" data-' + kind + '="' + i + '" data-field="date" value="' + esc(it.date) + '" placeholder="Date (optional)"></div>' +
        '<div class="side"><button type="button" data-' + kind + '-del="' + i + '">Remove</button></div></div>';
    }).join("");
  }

  document.addEventListener("input", function (e) {
    var t = e.target, f = t.getAttribute("data-field");
    if (!f) return;
    if (t.hasAttribute("data-staff")) { staff[+t.getAttribute("data-staff")][f] = t.value; markDirty("data/staff.json", changes.indexOf("edited staff introductions") < 0 ? "edited staff introductions" : null); }
    if (t.hasAttribute("data-photo")) { photos[+t.getAttribute("data-photo")][f] = t.value; markDirty("data/photos.json", changes.indexOf("edited photo captions") < 0 ? "edited photo captions" : null); }
    if (t.hasAttribute("data-moment")) { moments[+t.getAttribute("data-moment")][f] = t.value; markDirty("data/moments.json", changes.indexOf("edited moments") < 0 ? "edited moments" : null); }
  });

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-staff-del")) { var i = +t.getAttribute("data-staff-del"); if (confirm("Remove " + (staff[i].name || "this introduction") + "?")) { changes.push("removed " + staff[i].name + "'s introduction"); staff.splice(i, 1); markDirty("data/staff.json"); renderSite(); } }
    if (t.hasAttribute("data-staff-move")) { var a = +t.getAttribute("data-staff-move"), b = a + +t.getAttribute("data-dir"); if (b >= 0 && b < staff.length) { var x = staff[a]; staff[a] = staff[b]; staff[b] = x; markDirty("data/staff.json", "reordered staff"); renderSite(); } }
    if (t.hasAttribute("data-photo-del")) { var p = +t.getAttribute("data-photo-del"); if (confirm("Remove this photo from the site?")) { photos.splice(p, 1); markDirty("data/photos.json", "removed a photo"); renderSite(); } }
    if (t.hasAttribute("data-moment-del")) { var m = +t.getAttribute("data-moment-del"); if (confirm("Remove this moment?")) { moments.splice(m, 1); markDirty("data/moments.json", "removed a moment"); renderSite(); } }
  });

  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.hasAttribute("data-staff-photo") && t.files[0]) {
      var i = +t.getAttribute("data-staff-photo");
      addPicture(t.files[0], "staff", 900).then(function (path) { staff[i].photo = path; markDirty("data/staff.json", "new photo for " + staff[i].name); renderSite(); });
    }
  });

  $("staff-add").addEventListener("click", function () { staff.push({ name: "", role: "", intro: "", photo: "" }); markDirty("data/staff.json", "added a staff introduction"); renderSite(); });

  $("photo-add").addEventListener("click", function () {
    var fl = Array.prototype.slice.call($("photo-file").files), cap = $("photo-caption").value.trim();
    if (!fl.length) { setStatus("Choose one or more pictures first"); return; }
    Promise.all(fl.map(function (f) { return addPicture(f, "photo", 1600); })).then(function (paths) {
      paths.forEach(function (p) { photos.push({ image: p, caption: cap, date: today() }); });
      $("photo-file").value = ""; $("photo-caption").value = "";
      markDirty("data/photos.json", "added " + paths.length + " photo" + (paths.length > 1 ? "s" : ""));
      renderSite();
    });
  });

  $("moment-add").addEventListener("click", function () {
    var f = $("moment-file").files[0], cap = $("moment-caption").value.trim();
    if (!f && !cap) { setStatus("Add a picture or a caption"); return; }
    (f ? addPicture(f, "moment", 1600) : Promise.resolve("")).then(function (p) {
      moments.push({ image: p, caption: cap, date: today() });
      $("moment-file").value = ""; $("moment-caption").value = "";
      markDirty("data/moments.json", "added a funny moment");
      renderSite();
    });
  });

  function today() { var d = new Date(); return ("0" + (d.getMonth() + 1)).slice(-2) + "/" + ("0" + d.getDate()).slice(-2) + "/" + d.getFullYear(); }

  /** Shrinks a picture to at most 'max' pixels on its long side as a JPEG, queues it for upload, returns its site path. */
  function addPicture(file, kind, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        var url = c.toDataURL("image/jpeg", 0.86);
        var d = new Date(), stamp = d.toISOString().replace(/[-:T]/g, "").slice(0, 14);
        var path = "photos/" + kind + "-" + stamp + "-" + Math.random().toString(36).slice(2, 7) + ".jpg";
        uploads.push({ path: path, data: url.split(",")[1] });
        previews[path] = url;
        URL.revokeObjectURL(img.src);
        resolve(path);
      };
      img.onerror = function () { setStatus("That file isn't a picture"); reject(); };
      img.src = URL.createObjectURL(file);
    });
  }

  // ------------------------------------------------------------------ tabs and saving

  document.querySelector(".tabs").addEventListener("click", function (e) {
    var b = e.target.closest("[data-tab]");
    if (!b) return;
    Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (x) { x.classList.toggle("on", x === b); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-pane]"), function (p) { p.hidden = p.getAttribute("data-pane") !== b.getAttribute("data-tab"); });
  });

  $("save").addEventListener("click", function () {
    var out = [];
    if (dirty["roles.txt"]) out.push({ path: "roles.txt", content: writeRoles(model) });
    if (dirty["data/staff.json"]) out.push({ path: "data/staff.json", content: JSON.stringify(staff.filter(function (s) { return s.name.trim(); }), null, 2) + "\n" });
    if (dirty["data/photos.json"]) out.push({ path: "data/photos.json", content: JSON.stringify(photos, null, 2) + "\n" });
    if (dirty["data/moments.json"]) out.push({ path: "data/moments.json", content: JSON.stringify(moments, null, 2) + "\n" });
    var message = changes.filter(Boolean).join("; ") || "updated";
    if (DEMO) {
      var pre = document.querySelector("#preview pre");
      pre.textContent = "Change note: " + message + "\n" + (uploads.length ? uploads.length + " picture(s) would be uploaded\n" : "") + "\n" +
        out.map(function (f) { return "===== " + f.path + " =====\n" + f.content; }).join("\n");
      $("preview").hidden = false;
      return;
    }
    $("save").disabled = true;
    setStatus("Saving...");
    var chain = Promise.resolve();
    uploads.forEach(function (u) { chain = chain.then(function () { return api("POST", "/api/upload", { path: u.path, data: u.data, message: message }); }); });
    out.forEach(function (f) {
      chain = chain.then(function () {
        return api("PUT", "/api/file", { path: f.path, content: f.content, sha: files[f.path].sha, message: message }).then(function (r) { files[f.path] = { sha: r.sha, original: f.content }; });
      });
    });
    chain.then(function () {
      uploads = []; dirty = {}; changes = [];
      setStatus("Saved. The site updates in about a minute; the world reads role changes when an instance starts (or an owner presses Reload).");
    }, function (e) {
      $("save").disabled = false;
      setStatus("Couldn't save: " + e.message + (/conflict|sha/i.test(e.message) ? " - someone else saved first; reload the page and make your change again." : ""));
    });
  });

  document.querySelector("#preview .lightbox-close").onclick = function () { $("preview").hidden = true; };
  window.addEventListener("beforeunload", function (e) { if (Object.keys(dirty).length) { e.preventDefault(); e.returnValue = ""; } });

  start();
})();
