// Scarlet Kiss staff panel.
// Staff and partners sign in with their VRChat name and password (the first time with the starting password, then
// their own; owners reset forgotten passwords).
//  - staff edit their own profile on the Staff page (introduction and picture) and read the Contact inbox;
//  - partners edit their own entry on the Partners page (name, description, link, picture);
//  - owners (owner, co-owner) also change the roles, events and staff board, announcements, the weekly schedule,
//    the site's introductions, photos, support buttons and answered questions, the partners, and the accounts.
//  - the blacklist tab: owners add people and take them off (each change saves straight away); the head of
//    security, security, bouncers and silent security can read it. The server decides who may change it.
// It talks to the panel's server (window.SK_API); every save there is a commit naming the person.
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
    ["official events", "Official events", "one per line:  day or date | time | event | where   (shown on the public site's home page and the club's events boards)"],
    ["host events", "Host events", "events Host-tier supporters run:  date | time | event | host | where"],
    ["blacklist", "Blacklist", "one per line:  Player: VRChat name - reason   or   Group: group name - reason"],
    ["dancers", "Dancer locker profiles", "one per locker:  locker | display name | title | introduction | more about them | link"]
  ];
  var DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  var INQUIRY_TYPES = ["Poster", "Report", "Partnership", "Request", "Other"];
  var FILES = ["roles.txt", "data/staff.json", "data/photos.json", "data/announcements.json", "data/schedule.json", "data/links.json", "data/partners.json", "data/faq.json"];

  var token = null, me = null, setupToken = null;
  var files = {};          // path -> { sha }
  var model = null;        // parsed roles.txt (owners)
  var data = { staff: [], photos: [], ann: [], sched: [], links: [], faq: [], partners: [] };
  // each editable list: its file, and the change note its edits add
  var LISTS = {
    staff: { path: "data/staff.json", note: "edited staff introductions" },
    photos: { path: "data/photos.json", note: "edited photo captions" },
    ann: { path: "data/announcements.json", note: "edited announcements" },
    sched: { path: "data/schedule.json", note: "edited the weekly schedule" },
    links: { path: "data/links.json", note: "edited the support buttons" },
    faq: { path: "data/faq.json", note: "edited answered questions" },
    partners: { path: "data/partners.json", note: "edited partners" }
  };
  var inquiries = [];
  var uploads = [];        // owners' pictures waiting for Save: { path, data }
  var previews = {};       // path -> data URL, for pictures not on the site yet
  var changes = [], dirty = {};
  var profilePhoto = null; // { path, data, preview } waiting for "Save my profile"
  var partnerPhotos = {};  // partner id -> { path, data, preview } waiting for "Save"

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function norm(s) { return String(s).trim().toLowerCase(); }
  function keyOf(k) { return ALIASES[k.toLowerCase().replace(/[\s_-]/g, "")] || null; }
  function setStatus(t) { $("status").textContent = t; }
  function msg(id, text, good) { var e = $(id); e.textContent = text || ""; e.className = "msg " + (good ? "good" : "bad"); e.hidden = !text; }
  function markDirty(path, what) { dirty[path] = true; if (what && changes.indexOf(what) < 0) changes.push(what); $("save").disabled = false; setStatus("Unsaved changes"); }
  function today() { var d = new Date(); return ("0" + (d.getMonth() + 1)).slice(-2) + "/" + ("0" + d.getDate()).slice(-2) + "/" + d.getFullYear(); }
  function label(k) { for (var i = 0; i < ROLES.length; i++) if (ROLES[i][0] === k) return ROLES[i][1]; return k; }
  function parseJson(t) { try { var v = JSON.parse(t || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function myPartners() { return (me && me.partners) || []; }
  function isStaff() { return !!(me && (me.staff || me.owner)); }
  function okLink(u) { return !u || /^https:\/\/[^\s"'<>]+$/i.test(u); }
  function field(list, i, name, value, ph, kind) {
    var a = ' data-list="' + list + '" data-i="' + i + '" data-field="' + name + '"';
    if (kind === "area") return '<textarea' + a + ' placeholder="' + esc(ph) + '">' + esc(value) + "</textarea>";
    return '<input type="text"' + a + ' value="' + esc(value) + '" placeholder="' + esc(ph) + '">';
  }
  function sideButtons(list, i, opts) {
    opts = opts || {};
    return '<div class="side">' + (opts.photo ? '<label class="button small-btn">Photo<input type="file" accept="image/*" data-photo-for="' + list + '" data-i="' + i + '" hidden></label>' : "") +
      (opts.move ? '<button type="button" data-move="' + list + '" data-i="' + i + '" data-dir="-1">Up</button><button type="button" data-move="' + list + '" data-i="' + i + '" data-dir="1">Down</button>' : "") +
      '<button type="button" data-del="' + list + '" data-i="' + i + '">Remove</button></div>';
  }

  // ------------------------------------------------------------------ signing in

  function show(id) { ["login", "setup"].forEach(function (s) { $(s).hidden = s !== id; }); }
  function signedIn(r) { token = r.token; sessionStorage.setItem("sk_token", token); me = r.user; show(null); load(); }

  function start() {
    if (DEMO) $("demo-banner").hidden = false;
    token = sessionStorage.getItem("sk_token");
    if (!token) return show("login");
    api("GET", "/api/me").then(function (r) { me = r; load(); }, function () { sessionStorage.removeItem("sk_token"); token = null; show("login"); });
  }

  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    msg("login-msg", "");
    api("POST", "/api/login", { username: $("login-name").value, password: $("login-pass").value }).then(function (r) {
      $("login-pass").value = "";
      if (r.setup) { setupToken = r.setup; $("setup-hello").textContent = "Hi " + r.name + ". Choose your own password. If you ever forget it, an owner can reset your account."; show("setup"); return; }
      signedIn(r);
    }, function (err) { msg("login-msg", err.message); });
  });

  $("setup-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("setup-pass").value !== $("setup-pass2").value) return msg("setup-msg", "The two passwords don't match.");
    api("POST", "/api/setup", { setup: setupToken, password: $("setup-pass").value }).then(signedIn, function (err) { msg("setup-msg", err.message); });
  });

  $("password-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("pw-new").value !== $("pw-new2").value) return msg("pw-msg", "The two new passwords don't match.");
    api("POST", "/api/password", { current: $("pw-current").value, password: $("pw-new").value }).then(function (r) {
      msg("pw-msg", r.message, true); $("password-form").reset();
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

  // demo mode: the same screens, nothing leaves the browser
  var demoBlacklist = null;
  var demoInbox = [
    { id: "inq:demo-1", at: new Date(Date.now() - 3600e3).toISOString(), type: "Poster", name: "Velvet Fox", inDiscord: "yes", discord: "velvetfox", message: "How much does it cost to rent a poster spot in the corridor for a month?", consent: "yes", status: "new", note: "", by: "" },
    { id: "inq:demo-2", at: new Date(Date.now() - 86400e3).toISOString(), type: "Report", name: "", inDiscord: "no", discord: "", message: "Someone was crashing people near the bar on Saturday around midnight.", consent: "no", status: "handled", note: "Checked the logs, blacklisted.", by: "Demo owner" }
  ];
  function demoApi(method, path, body) {
    function demoUser(name) {
      return fetch("../roles.txt", { cache: "no-cache" }).then(function (r) { return r.text(); }).then(function (t) {
        var m = parseRoles(t), roles = [];
        ROLES.forEach(function (r) { if (m.roles[r[0]].some(function (n) { return norm(n) === norm(name); })) roles.push(r[0]); });
        if (/partner/i.test(name) && !roles.length) return { name: name, roles: [], owner: false, hidden: true, staff: false, partners: ["p-demo"] };
        var owner = /owner/i.test(name) || roles.indexOf("owner") >= 0 || roles.indexOf("co-owner") >= 0;
        if (!roles.length) roles = owner ? ["owner"] : ["bartender"];
        var has = function (k) { return roles.indexOf(k) >= 0; };
        var blacklist = owner ? "edit" : (has("head of security") || has("security") || has("bouncer") || has("silent security") ? "view" : "");
        return { name: name, roles: roles, owner: owner, hidden: roles.length === 1 && roles[0] === "silent security", staff: true, partners: [], blacklist: blacklist };
      });
    }
    function sign(name) { sessionStorage.setItem("sk_demo_name", name); return demoUser(name).then(function (u) { return { token: "demo", user: u }; }); }
    // (the real starting password lives only in the server's settings, never in this public file)
    if (path === "/api/login") {
      var n = String(body.username || "").trim();
      if (!n) return Promise.reject(new Error("Enter your VRChat name."));
      return /^first/i.test(String(body.password || "")) ? Promise.resolve({ setup: "demo", name: n }) : sign(n);
    }
    if (path === "/api/setup") {
      if (String(body.password || "").length < 8) return Promise.reject(new Error("Choose a password of at least 8 characters."));
      return sign($("login-name").value.trim());
    }
    if (path === "/api/me") return demoUser(sessionStorage.getItem("sk_demo_name") || "Demo owner");
    if (path === "/api/password") return Promise.resolve({ message: "Password changed (demo)." });
    if (path === "/api/accounts") {
      var out = [];
      ROLES.slice(0, 10).forEach(function (r) { model.roles[r[0]].forEach(function (nm, i) { if (!out.some(function (o) { return norm(o.name) === norm(nm); })) out.push({ name: nm, roles: [r[1]], set: i % 2 === 0 }); }); });
      data.partners.forEach(function (p) { String(p.logins || "").split(",").forEach(function (l) { l = l.trim(); if (l) out.push({ name: l, roles: ["Partner: " + (p.name || p.id)], set: false }); }); });
      return Promise.resolve(out);
    }
    if (path === "/api/accounts/reset") return Promise.resolve({ message: "Done (demo)." });
    if (path === "/api/profile") return Promise.resolve({ demo: true });
    if (path === "/api/partner") return Promise.resolve({ demo: true, partner: body });
    if (path === "/api/inquiries") return Promise.resolve(demoInbox.slice());
    if (path === "/api/inquiries/update") {
      var it = demoInbox.filter(function (x) { return x.id === body.id; })[0];
      if (!it) return Promise.reject(new Error("That message was deleted."));
      if (body.status) it.status = body.status;
      if (typeof body.note === "string") it.note = body.note;
      it.by = me.name;
      return Promise.resolve(it);
    }
    if (path === "/api/inquiries/delete") { demoInbox = demoInbox.filter(function (x) { return x.id !== body.id; }); return Promise.resolve({ message: "Deleted (demo)." }); }
    if (path === "/api/blacklist") {
      var got = demoBlacklist ? Promise.resolve(demoBlacklist) : fetch("../roles.txt", { cache: "no-cache" }).then(function (r) { return r.text(); }).then(function (t) {
        var sec = parseRoles(t).sections.filter(function (s) { return isBlacklistSection(s.name); })[0];
        return (demoBlacklist = sec ? sec.lines.slice() : []);
      });
      return got.then(function (lines) {
        if (method === "GET") return { lines: lines.slice(), sha: null, canEdit: me.blacklist === "edit" };
        if (me.blacklist !== "edit") throw new Error("Only owners can change the blacklist");
        var at = lines.indexOf(body.line);
        if (body.op === "add") lines.push(body.line);
        else if (at < 0) throw new Error("That entry has changed since you loaded the list. Press Refresh and try again.");
        else if (body.op === "remove") lines.splice(at, 1);
        else lines[at] = body.to;
        return { lines: lines.slice() };
      });
    }
    if (path.indexOf("/api/file?path=") === 0) {
      var p = decodeURIComponent(path.split("=")[1]);
      return fetch("../" + p, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : (p.slice(-5) === ".json" ? "[]" : ""); }).then(function (t) {
        if (p === "data/partners.json" && myPartners().indexOf("p-demo") >= 0 && t.indexOf("p-demo") < 0) {
          var l = parseJson(t); l.push({ id: "p-demo", name: "Demo Partner Club", logins: me.name, description: "", link: "", photo: "" }); t = JSON.stringify(l);
        }
        return { content: t, sha: null };
      });
    }
    return Promise.reject(new Error("Not in the demo"));
  }

  function readFile(path) {
    return api("GET", "/api/file?path=" + encodeURIComponent(path)).then(function (r) { files[path] = { sha: r.sha }; return r.content; });
  }

  // ------------------------------------------------------------------ after signing in

  function load() {
    $("app").hidden = false;
    var tag = me.owner ? " &middot; owner" : (!me.staff && myPartners().length ? " &middot; partner" : "");
    $("who").innerHTML = esc(me.name) + tag + ' <button id="change-pw" type="button">Password</button> <button id="logout" type="button">Sign out</button>';
    $("logout").onclick = function () { sessionStorage.removeItem("sk_token"); sessionStorage.removeItem("sk_demo_name"); location.reload(); };
    $("change-pw").onclick = function () { $("password-box").hidden = false; };
    Array.prototype.forEach.call(document.querySelectorAll("[data-owner]"), function (b) { b.hidden = !me.owner; });
    Array.prototype.forEach.call(document.querySelectorAll("[data-staff]"), function (b) { b.hidden = !isStaff(); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-partner]"), function (b) { b.hidden = !myPartners().length; });
    Array.prototype.forEach.call(document.querySelectorAll("[data-blacklist]"), function (b) { b.hidden = !me.blacklist; });
    $("savebar").hidden = !me.owner;
    setStatus("Loading...");
    var need = me.owner ? FILES : (isStaff() ? ["data/staff.json"] : []).concat(myPartners().length ? ["data/partners.json"] : []);
    Promise.all(need.map(readFile)).then(function (t) {
      function get(p) { var i = need.indexOf(p); return i < 0 ? "[]" : t[i]; }
      data.staff = parseJson(get("data/staff.json"));
      data.partners = parseJson(get("data/partners.json"));
      if (me.owner) {
        model = parseRoles(get("roles.txt"));
        data.photos = parseJson(get("data/photos.json")); data.ann = parseJson(get("data/announcements.json"));
        data.sched = normalSchedule(parseJson(get("data/schedule.json")));
        data.links = parseJson(get("data/links.json")); data.faq = parseJson(get("data/faq.json"));
        renderRoles(); renderBoard(); renderAnnouncements(); renderSchedule(); renderSite(); renderPartners(); renderAccounts();
      }
      if (isStaff()) { renderProfile(); loadInbox(); }
      if (me.blacklist) loadBlacklist();
      if (myPartners().length) renderPartnership();
      setStatus("Everything is up to date");
      openTab(me.owner ? "roles" : isStaff() ? "profile" : "partnership");
    }, function (e) { setStatus("Couldn't load: " + e.message); });
  }

  function openTab(name) {
    Array.prototype.forEach.call(document.querySelectorAll(".tabs button"), function (x) { x.classList.toggle("on", x.getAttribute("data-tab") === name); });
    Array.prototype.forEach.call(document.querySelectorAll("[data-pane]"), function (p) { p.hidden = p.getAttribute("data-pane") !== name; });
  }
  document.querySelector(".tabs").addEventListener("click", function (e) { var b = e.target.closest("[data-tab]"); if (b) openTab(b.getAttribute("data-tab")); });

  // ------------------------------------------------------------------ my profile (staff)

  function imgSrc(p) { return previews[p] || (p ? "../" + p : "../assets/dancer_placeholder.png"); }

  function myEntry() { for (var i = 0; i < data.staff.length; i++) if (norm(data.staff[i].name) === norm(me.name)) return data.staff[i]; return null; }

  function renderProfile() {
    var box = $("profile-box");
    if (me.hidden) { box.innerHTML = '<p class="none">Silent security isn\'t listed on the public site, so there\'s no profile to edit.</p>'; return; }
    var mine = myEntry() || { name: me.name, role: "", intro: "", photo: "" };
    var pic = profilePhoto ? profilePhoto.preview : imgSrc(mine.photo);
    box.innerHTML = '<div class="edit-item profile"><img id="profile-img" src="' + esc(pic) + '" alt=""><div class="fields">' +
      '<p class="profile-name">' + esc(mine.name) + (mine.role ? ' <span class="role">' + esc(mine.role) + "</span>" : "") + "</p>" +
      '<textarea id="profile-intro" maxlength="700" placeholder="A short introduction: who you are at the club, what you love about it...">' + esc(mine.intro) + "</textarea>" +
      '<p class="small">Up to 700 characters. Your name and role come from the staff list.</p></div>' +
      '<div class="side"><label class="button small-btn">Change picture<input id="profile-file" type="file" accept="image/*" hidden></label></div></div>' +
      '<p><button id="profile-save" type="button">Save my profile</button></p><p id="profile-msg" class="msg" hidden></p>';
    $("profile-file").onchange = function () {
      var f = this.files[0];
      if (!f) return;
      shrink(f, 900).then(function (r) {
        profilePhoto = { path: pictureName("staff"), data: r.data, preview: r.url };
        $("profile-img").src = r.url;
        msg("profile-msg", "New picture ready. Press Save my profile.", true);
      });
    };
    $("profile-save").onclick = saveProfile;
  }

  function saveProfile() {
    var intro = $("profile-intro").value.trim();
    var body = { intro: intro, photo: profilePhoto ? profilePhoto.path : "" };
    if (DEMO) { preview("Your profile would be saved as:\n\n" + JSON.stringify({ name: me.name, intro: intro, photo: body.photo || "(unchanged)" }, null, 2)); return; }
    $("profile-save").disabled = true;
    msg("profile-msg", "Saving...", true);
    var step = profilePhoto ? api("POST", "/api/upload", { path: profilePhoto.path, data: profilePhoto.data, message: "profile of " + me.name }) : Promise.resolve();
    step.then(function () { return api("PUT", "/api/profile", body); }).then(function (r) {
      var mine = myEntry();
      if (mine) { mine.intro = r.profile.intro; mine.photo = r.profile.photo; } else data.staff.push(r.profile);
      if (profilePhoto) previews[profilePhoto.path] = profilePhoto.preview;
      profilePhoto = null;
      if (files["data/staff.json"]) files["data/staff.json"].sha = r.sha;
      msg("profile-msg", "Saved. The public site shows it in about a minute.", true);
    }, function (err) { msg("profile-msg", err.message); }).then(function () { $("profile-save").disabled = false; });
  }

  // ------------------------------------------------------------------ inbox (staff; owners publish and delete)

  function loadInbox() {
    $("inbox-list").innerHTML = '<p class="none">Loading...</p>';
    api("GET", "/api/inquiries").then(function (list) { inquiries = list; renderInbox(); }, function (e) { $("inbox-list").innerHTML = '<p class="error">' + esc(e.message) + "</p>"; });
  }

  function renderInbox() {
    var st = $("inbox-status").value, ty = $("inbox-type").value;
    var fresh = inquiries.filter(function (q) { return q.status === "new"; }).length;
    $("inbox-count").textContent = fresh; $("inbox-count").hidden = !fresh;
    var shown = inquiries.filter(function (q) {
      return (st === "all" || (st === "open" ? q.status !== "published" : q.status === st)) && (!ty || q.type === ty);
    });
    $("inbox-list").innerHTML = shown.length ? shown.map(function (q) {
      var when = q.at ? new Date(q.at).toLocaleString() : "";
      var from = [q.name ? esc(q.name) : "<em>no name given</em>",
        q.discord ? "Discord: " + esc(q.discord) : "", q.inDiscord ? (q.inDiscord === "yes" ? "in the Discord server" : "not in the Discord server") : ""].filter(Boolean).join(" &middot; ");
      var canPublish = me.owner && q.consent === "yes" && q.status !== "published";
      return '<div class="edit-item no-img inquiry st-' + esc(q.status) + '" data-id="' + esc(q.id) + '"><div class="fields">' +
        '<p class="inq-head"><span class="tag">' + esc(q.type) + '</span> <span class="inq-status">' + esc(q.status) + "</span> &middot; " + esc(when) + "</p>" +
        '<p class="inq-from">' + from + "</p>" +
        '<p class="inq-msg">' + esc(q.message).replace(/\n/g, "<br>") + "</p>" +
        '<p class="small">May be shared on the website: <strong>' + (q.consent === "yes" ? "yes" : "no") + "</strong>" + (q.by ? " &middot; last changed by " + esc(q.by) : "") + "</p>" +
        '<textarea class="inq-note" placeholder="Note for the staff team (only staff see this)">' + esc(q.note) + "</textarea>" +
        (canPublish ? '<div class="publish-box" hidden><label>Question as shown on the site (take out anything personal)<textarea class="pub-q">' + esc(q.message) + '</textarea></label>' +
          '<label>Answer<textarea class="pub-a" placeholder="Your answer, as it will appear on the Contact page"></textarea></label>' +
          '<div><button type="button" data-inq="publish-go">Publish</button></div></div>' : "") +
        '</div><div class="side">' +
        (q.status === "new" ? '<button type="button" data-inq="handled">Mark handled</button>' : q.status === "handled" ? '<button type="button" data-inq="new">Mark new</button>' : "") +
        '<button type="button" data-inq="note">Save note</button>' +
        (canPublish ? '<button type="button" data-inq="publish">Answer &amp; publish</button>' : "") +
        (me.owner ? '<button type="button" data-inq="delete">Delete</button>' : "") + "</div></div>";
    }).join("") : '<p class="none">No messages here.</p>';
  }

  $("inbox-status").addEventListener("change", renderInbox);
  $("inbox-type").addEventListener("change", renderInbox);
  $("inbox-refresh").addEventListener("click", loadInbox);
  $("inbox-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-inq]");
    if (!b) return;
    var item = b.closest(".inquiry"), id = item.getAttribute("data-id"), what = b.getAttribute("data-inq");
    var q = inquiries.filter(function (x) { return x.id === id; })[0];
    if (!q) return;
    function update(body) {
      body.id = id;
      return api("POST", "/api/inquiries/update", body).then(function (r) { for (var k in r) q[k] = r[k]; renderInbox(); }, function (err) { alert(err.message); });
    }
    if (what === "handled" || what === "new") update({ status: what, note: item.querySelector(".inq-note").value });
    if (what === "note") update({ note: item.querySelector(".inq-note").value });
    if (what === "publish") { var pb = item.querySelector(".publish-box"); pb.hidden = !pb.hidden; }
    if (what === "publish-go") {
      var question = item.querySelector(".pub-q").value.trim(), answer = item.querySelector(".pub-a").value.trim();
      if (!question || !answer) { alert("Write the question and the answer first."); return; }
      data.faq.push({ type: q.type, question: question, answer: answer, date: today() });
      renderFaq();
      saveNow("data/faq.json", JSON.stringify(data.faq, null, 2) + "\n", "published an answer (" + q.type + ")").then(function () {
        return update({ status: "published", note: item.querySelector(".inq-note").value });
      });
    }
    if (what === "delete" && confirm("Delete this message for good? It can't be brought back.")) {
      api("POST", "/api/inquiries/delete", { id: id }).then(function () { inquiries = inquiries.filter(function (x) { return x.id !== id; }); renderInbox(); }, function (err) { alert(err.message); });
    }
  });

  // ------------------------------------------------------------------ my partnership (partners)

  function renderPartnership() {
    var mine = data.partners.filter(function (p) { return myPartners().indexOf(String(p.id)) >= 0; });
    $("partnership-box").innerHTML = mine.length ? mine.map(function (p) {
      var pic = partnerPhotos[p.id] ? partnerPhotos[p.id].preview : imgSrc(p.photo);
      return '<div class="partner-form" data-partner-id="' + esc(p.id) + '"><div class="edit-item profile"><img class="pp-img" src="' + esc(pic) + '" alt=""><div class="fields">' +
        '<label class="lbl">Name<input type="text" class="pp-name" maxlength="80" value="' + esc(p.name) + '"></label>' +
        '<label class="lbl">Description<textarea class="pp-desc" maxlength="1200" placeholder="Who you are, what you host, when to visit...">' + esc(p.description) + "</textarea></label>" +
        '<label class="lbl">Link (optional, starts with https://)<input type="text" class="pp-link" maxlength="300" value="' + esc(p.link) + '"></label></div>' +
        '<div class="side"><label class="button small-btn">Change picture<input type="file" accept="image/*" class="pp-file" hidden></label></div></div>' +
        '<p><button type="button" class="pp-save">Save</button></p><p class="msg pp-msg" hidden></p></div>';
    }).join("") : '<p class="none">Your partner entry isn\'t on the Partners page any more. Ask an owner.</p>';
  }

  $("partnership-box").addEventListener("change", function (e) {
    if (!e.target.classList.contains("pp-file") || !e.target.files[0]) return;
    var form = e.target.closest(".partner-form"), id = form.getAttribute("data-partner-id");
    shrink(e.target.files[0], 1200).then(function (r) {
      partnerPhotos[id] = { path: pictureName("partner"), data: r.data, preview: r.url };
      form.querySelector(".pp-img").src = r.url;
      formMsg(form, "New picture ready. Press Save.", true);
    });
  });

  function formMsg(form, text, good) { var m = form.querySelector(".pp-msg"); m.textContent = text; m.className = "msg pp-msg " + (good ? "good" : "bad"); m.hidden = !text; }

  $("partnership-box").addEventListener("click", function (e) {
    if (!e.target.classList.contains("pp-save")) return;
    var form = e.target.closest(".partner-form"), id = form.getAttribute("data-partner-id"), pic = partnerPhotos[id];
    var body = { id: id, name: form.querySelector(".pp-name").value.trim(), description: form.querySelector(".pp-desc").value.trim(), link: form.querySelector(".pp-link").value.trim(), photo: pic ? pic.path : "" };
    if (!body.name) return formMsg(form, "Give your partnership a name.");
    if (!okLink(body.link)) return formMsg(form, "The link must start with https://");
    if (DEMO) { preview("Your partner entry would be saved as:\n\n" + JSON.stringify(body, null, 2)); return; }
    e.target.disabled = true;
    formMsg(form, "Saving...", true);
    (pic ? api("POST", "/api/upload", { path: pic.path, data: pic.data, message: "partner " + body.name }) : Promise.resolve()).then(function () {
      return api("PUT", "/api/partner", body);
    }).then(function (r) {
      var p = data.partners.filter(function (x) { return String(x.id) === id; })[0];
      if (p) { p.name = r.partner.name; p.description = r.partner.description; p.link = r.partner.link; p.photo = r.partner.photo; }
      if (pic) previews[pic.path] = pic.preview;
      delete partnerPhotos[id];
      if (files["data/partners.json"]) files["data/partners.json"].sha = r.sha;
      formMsg(form, "Saved. The Partners page shows it in about a minute.", true);
    }, function (err) { formMsg(form, err.message); }).then(function () { e.target.disabled = false; });
  });

  // ------------------------------------------------------------------ roles.txt (owners)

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
    SECTIONS.forEach(function (s) { if (!m.sections.some(function (x) { return x.name.toLowerCase() === s[0]; })) m.sections.push({ name: s[0], lines: ["# " + s[2]] }); });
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

  function renderRoles() {
    var q = norm($("search").value);
    $("add-role").innerHTML = ROLES.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + "</option>"; }).join("");
    $("role-list").innerHTML = ROLES.map(function (r) {
      var names = model.roles[r[0]];
      var chips = names.length ? names.map(function (n, i) {
        var hit = q && norm(n).indexOf(q) >= 0;
        return '<span class="chip' + (hit ? " hit" : "") + '">' + esc(n) + ' <button type="button" data-remove="' + r[0] + '" data-i="' + i + '" title="Remove">&times;</button></span>';
      }).join("") : '<span class="none">nobody</span>';
      return '<div class="role"><div class="role-name">' + r[1] + (r[2] ? "<small>" + r[2] + "</small>" : "") + '</div><div class="chips">' + chips + "</div></div>";
    }).join("");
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

  // ------------------------------------------------------------------ events and staff board (owners)

  function renderBoard() {
    // (the blacklist has its own tab)
    $("board-sections").innerHTML = SECTIONS.filter(function (s) { return s[0] !== "blacklist"; }).map(function (s, i) {
      var sec = model.sections.filter(function (x) { return x.name.toLowerCase() === s[0]; })[0];
      var body = sec.lines.filter(function (l) { return l.charAt(0) !== "#"; }).join("\n");
      return '<div class="board-section"><label for="sec-' + i + '">' + s[1] + '</label><p class="hint">' + esc(s[2]) + '</p><textarea id="sec-' + i + '" data-section="' + s[0] + '">' + esc(body) + "</textarea></div>";
    }).join("");
  }
  $("board-sections").addEventListener("input", function (e) {
    var t = e.target, name = t.getAttribute("data-section");
    if (!name) return;
    var sec = model.sections.filter(function (x) { return x.name.toLowerCase() === name; })[0];
    var notes = sec.lines.filter(function (l) { return l.charAt(0) === "#"; });
    sec.lines = notes.concat(t.value.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean));
    markDirty("roles.txt", "edited " + name);
  });

  // ------------------------------------------------------------------ blacklist (owners change it; the security team reads it)
  //
  // The [blacklist] section of roles.txt: "Player: VRChat name - reason" jails that player as soon as they join the
  // club (an exact display-name match, case ignored); "Group: group name - reason" only shows on the staff board.
  // Changes go through the server one at a time (/api/blacklist), each on the latest list, and save straight away.

  var bl = { lines: [], canEdit: false };

  function isBlacklistSection(name) { return ["blacklist", "blacklisted", "blacklistedgroups"].indexOf(String(name).toLowerCase().replace(/[\s_-]/g, "")) >= 0; }

  /** A blacklist line as the world reads it (a line without "Player:" or "Group:" counts as a player). */
  function blEntry(line) {
    var s = String(line).trim(), low = s.toLowerCase(), kind = "player", plain = false;
    if (low.indexOf("group:") === 0) { kind = "group"; s = s.slice(6); }
    else if (low.indexOf("player:") === 0) s = s.slice(7);
    else plain = true;
    s = s.trim();
    var d = s.indexOf(" - "), name = (d >= 0 ? s.slice(0, d) : s).trim(), reason = d >= 0 ? s.slice(d + 3).trim() : "", date = "";
    var m = reason.match(/\s*\(added (\d{2}\/\d{2}\/\d{4})\)$/);
    if (m) { date = m[1]; reason = reason.slice(0, m.index).trim(); }
    return { line: line, kind: kind, name: name, reason: reason, date: date, plain: plain, key: kind + ":" + norm(name) };
  }
  function blLine(kind, name, reason, date) {
    var tail = (reason + (date ? " (added " + date + ")" : "")).trim();
    return (kind === "group" ? "Group: " : "Player: ") + name + (tail ? " - " + tail : "");
  }

  function loadBlacklist() {
    $("bl-list").innerHTML = '<p class="none">Loading...</p>';
    api("GET", "/api/blacklist").then(function (r) { bl.lines = r.lines || []; bl.canEdit = !!r.canEdit; renderBlacklist(); },
      function (e) { $("bl-list").innerHTML = '<p class="error">' + esc(e.message) + "</p>"; });
  }

  function renderBlacklist() {
    var q = norm($("bl-search").value), f = $("bl-filter").value, all = [];
    bl.lines.forEach(function (l, i) { if (l.charAt(0) !== "#") { var e = blEntry(l); e.i = i; all.push(e); } });
    var players = all.filter(function (e) { return e.kind === "player"; }).length, groups = all.length - players;
    $("bl-add-box").hidden = !bl.canEdit;
    $("bl-who").textContent = bl.canEdit
      ? "Changes save straight away; the world picks them up when an instance starts (or an owner presses Reload in the Owner Panel). Anyone can read the list on the club's site, because that's where the world reads it from, so keep reasons short and leave out anything personal."
      : "You can see the list, and check a name before letting someone in. Owners add people and take them off.";
    var typed = $("bl-search").value.trim(), exact = q && all.some(function (e) { return norm(e.name) === q; });
    $("bl-count").innerHTML = players + " player" + (players === 1 ? "" : "s") + " and " + groups + " group" + (groups === 1 ? "" : "s") + " on the blacklist" +
      (q ? (exact ? ' &middot; <strong class="bl-yes">' + esc(typed) + " is on it</strong>" : ' &middot; <span class="bl-no">nobody called exactly "' + esc(typed) + '" is on it</span>') : "");
    var shown = all.filter(function (e) { return (!f || e.kind === f) && (!q || norm(e.name).indexOf(q) >= 0 || norm(e.reason).indexOf(q) >= 0); }).reverse();
    $("bl-list").innerHTML = shown.length ? shown.map(function (e) {
      return '<div class="edit-item no-img bl-item bl-' + e.kind + '" data-i="' + e.i + '"><div class="fields">' +
        '<p class="bl-head"><span class="tag">' + (e.kind === "group" ? "Group" : "Player") + '</span> <span class="bl-name">' + esc(e.name) + "</span>" +
        (e.date ? ' <span class="bl-date">added ' + esc(e.date) + "</span>" : "") + "</p>" +
        (bl.canEdit ? '<input type="text" class="bl-reason-edit" maxlength="200" value="' + esc(e.reason) + '" placeholder="No reason given" aria-label="Reason">'
                    : '<p class="bl-reason">' + (e.reason ? esc(e.reason) : '<span class="none">No reason given</span>') + "</p>") +
        (e.kind === "group" ? '<p class="small">Shows on the staff board only: VRChat doesn\'t let worlds see which groups someone is in.</p>' : "") +
        (e.plain ? '<p class="small">Written without "Player:" in front; the world still treats it as a player\'s name.</p>' : "") +
        "</div>" + (bl.canEdit ? '<div class="side"><button type="button" data-bl="save" hidden>Save reason</button><button type="button" data-bl="remove">Take off</button></div>' : "") + "</div>";
    }).join("") : '<p class="none">' + (all.length ? "No matches." : "Nobody is on the blacklist.") + "</p>";
  }

  /** Sends one change; resolves true when it saved. */
  function blChange(body, done) {
    msg("bl-msg", "Saving...", true);
    return api("POST", "/api/blacklist", body).then(function (r) {
      bl.lines = r.lines;
      // owners: keep the roles editor's copy of the file in step, so saving roles afterwards keeps this change
      if (model) { var sec = model.sections.filter(function (s) { return isBlacklistSection(s.name); })[0]; if (sec) sec.lines = r.lines.slice(); }
      if (files["roles.txt"] && r.prevSha && files["roles.txt"].sha === r.prevSha) files["roles.txt"].sha = r.sha;
      renderBlacklist();
      msg("bl-msg", done + (DEMO ? " (Demo: nothing was saved.)" : " The list on the site updates in about a minute."), true);
      return true;
    }, function (e) { msg("bl-msg", e.message); return false; });
  }

  $("bl-add").addEventListener("click", function () {
    var kind = $("bl-type").value, name = $("bl-name").value.trim().replace(/^(player|group):\s*/i, ""), reason = $("bl-reason").value.trim().replace(/\s+/g, " ");
    if (!name) return msg("bl-msg", kind === "group" ? "Type the group's name first." : "Type their exact VRChat display name first.");
    if (name.indexOf(" - ") >= 0) return msg("bl-msg", 'A name can\'t contain " - " (that separates the name from the reason).');
    var line = blLine(kind, name, reason, today()), key = blEntry(line).key;
    var already = bl.lines.filter(function (l) { return l.charAt(0) !== "#" && blEntry(l).key === key; })[0];
    if (already) return msg("bl-msg", blEntry(already).name + " is already on the blacklist.");
    $("bl-add").disabled = true;
    blChange({ op: "add", line: line }, kind === "group" ? name + " (group) is on the blacklist." : name + " is on the blacklist: they'll be jailed as soon as they join.").then(function (saved) {
      $("bl-add").disabled = false;
      if (saved) { $("bl-name").value = ""; $("bl-reason").value = ""; }
    });
  });
  ["bl-name", "bl-reason"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") $("bl-add").click(); }); });
  $("bl-search").addEventListener("input", renderBlacklist);
  $("bl-filter").addEventListener("change", renderBlacklist);
  $("bl-refresh").addEventListener("click", function () { msg("bl-msg", ""); loadBlacklist(); });
  $("bl-list").addEventListener("input", function (e) {
    var item = e.target.closest(".bl-item"), b = item && item.querySelector('[data-bl="save"]');
    if (b) b.hidden = false;
  });
  $("bl-list").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && e.target.classList.contains("bl-reason-edit")) e.target.closest(".bl-item").querySelector('[data-bl="save"]').click();
  });
  $("bl-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-bl]");
    if (!b) return;
    var item = b.closest(".bl-item"), line = bl.lines[+item.getAttribute("data-i")];
    if (line == null) return;
    var en = blEntry(line);
    if (b.getAttribute("data-bl") === "remove") {
      if (!confirm("Take " + en.name + " off the blacklist?" + (en.kind === "player" ? " They won't be jailed when they join any more." : ""))) return;
      blChange({ op: "remove", line: line }, en.name + " is off the blacklist.");
    } else {
      var to = blLine(en.kind, en.name, item.querySelector(".bl-reason-edit").value.trim().replace(/\s+/g, " "), en.date);
      if (to === line) { b.hidden = true; return; }
      blChange({ op: "edit", line: line, to: to }, "Saved the reason for " + en.name + ".");
    }
  });

  // ------------------------------------------------------------------ announcements (owners)

  function renderAnnouncements() {
    var a = data.ann;
    $("ann-list").innerHTML = a.length ? a.slice().reverse().map(function (x, r) {
      var i = a.length - 1 - r;
      return '<div class="edit-item no-img"><div class="fields">' + field("ann", i, "title", x.title, "Title") + field("ann", i, "text", x.text, "", "area") +
        '<p class="small">' + esc(x.date || "") + "</p></div>" + sideButtons("ann", i) + "</div>";
    }).join("") : '<p class="none">No announcements yet.</p>';
  }
  $("ann-add").addEventListener("click", function () {
    var title = $("ann-title").value.trim(), text = $("ann-text").value.trim();
    if (!title && !text) { setStatus("Write the announcement first"); return; }
    data.ann.push({ title: title, text: text, date: today() });
    $("ann-title").value = ""; $("ann-text").value = "";
    markDirty("data/announcements.json", "announced: " + (title || text.slice(0, 40)));
    renderAnnouncements();
  });

  // ------------------------------------------------------------------ weekly schedule (owners)

  function normalSchedule(list) {
    return DAYS.map(function (d) {
      var e = list.filter(function (x) { return x && x.day === d; })[0] || {};
      return { day: d, title: e.title || "", time: e.time || "", details: e.details || "" };
    });
  }
  function renderSchedule() {
    $("schedule-edit").innerHTML = data.sched.map(function (d, i) {
      return '<div class="edit-item day-edit"><div class="day-name">' + d.day + '</div><div class="fields">' +
        field("sched", i, "title", d.title, "What's on (for example: DJ night, Dancer showcase)") +
        field("sched", i, "time", d.time, "Time (for example: 9 PM - 1 AM CST)") +
        field("sched", i, "details", d.details, "What to expect (optional)", "area") + "</div></div>";
    }).join("");
  }

  // ------------------------------------------------------------------ website content (owners)

  function renderSite() {
    $("staff-edit").innerHTML = data.staff.map(function (s, i) {
      return '<div class="edit-item"><img src="' + esc(imgSrc(s.photo)) + '" alt=""><div class="fields">' +
        field("staff", i, "name", s.name, "Name") + field("staff", i, "role", s.role, "Role (for example Security · Bartender)") +
        field("staff", i, "intro", s.intro, "A short introduction", "area") + "</div>" + sideButtons("staff", i, { photo: true, move: true }) + "</div>";
    }).join("") || '<p class="none">No introductions yet.</p>';
    $("photos-edit").innerHTML = data.photos.length ? data.photos.map(function (it, i) {
      return '<div class="edit-item"><img src="' + esc(imgSrc(it.image)) + '" alt=""><div class="fields">' +
        field("photos", i, "caption", it.caption, "Caption") + field("photos", i, "date", it.date, "Date (optional)") + "</div>" + sideButtons("photos", i) + "</div>";
    }).join("") : '<p class="none">Nothing yet.</p>';
    $("links-edit").innerHTML = data.links.length ? data.links.map(function (l, i) {
      return '<div class="edit-item no-img"><div class="fields">' + field("links", i, "name", l.name, "Platform name (for example Patreon, Ko-fi, TikTok)") +
        field("links", i, "url", l.url, "Link, starting with https://") + field("links", i, "note", l.note, "Small text under the name (optional)") + "</div>" +
        sideButtons("links", i, { move: true }) + "</div>";
    }).join("") : '<p class="none">No support buttons yet.</p>';
    renderFaq();
  }

  function renderFaq() {
    $("faq-edit").innerHTML = data.faq.length ? data.faq.slice().reverse().map(function (f, r) {
      var i = data.faq.length - 1 - r;
      return '<div class="edit-item no-img"><div class="fields"><select data-list="faq" data-i="' + i + '" data-field="type">' +
        INQUIRY_TYPES.map(function (t) { return "<option" + (t === f.type ? " selected" : "") + ">" + t + "</option>"; }).join("") + "</select>" +
        field("faq", i, "question", f.question, "Question", "area") + field("faq", i, "answer", f.answer, "Answer", "area") +
        '<p class="small">' + esc(f.date || "") + "</p></div>" + sideButtons("faq", i) + "</div>";
    }).join("") : '<p class="none">No answered questions yet.</p>';
  }

  $("staff-add").addEventListener("click", function () { data.staff.push({ name: "", role: "", intro: "", photo: "" }); markDirty("data/staff.json", "added a staff introduction"); renderSite(); });
  $("link-add").addEventListener("click", function () { data.links.push({ name: "", url: "", note: "" }); markDirty("data/links.json", "added a support button"); renderSite(); });

  $("photo-add").addEventListener("click", function () {
    var fl = Array.prototype.slice.call($("photo-file").files), cap = $("photo-caption").value.trim();
    if (!fl.length) { setStatus("Choose one or more pictures first"); return; }
    Promise.all(fl.map(function (f) { return queuePicture(f, "photo", 1600); })).then(function (paths) {
      paths.forEach(function (p) { data.photos.push({ image: p, caption: cap, date: today() }); });
      $("photo-file").value = ""; $("photo-caption").value = "";
      markDirty("data/photos.json", "added " + paths.length + " photo" + (paths.length > 1 ? "s" : ""));
      renderSite();
    });
  });

  // ------------------------------------------------------------------ partners (owners)

  function renderPartners() {
    $("partners-edit").innerHTML = data.partners.length ? data.partners.map(function (p, i) {
      return '<div class="edit-item"><img src="' + esc(imgSrc(p.photo)) + '" alt=""><div class="fields">' +
        field("partners", i, "name", p.name, "Partner name") + field("partners", i, "logins", p.logins, "Who can edit: VRChat names, separated by commas") +
        field("partners", i, "link", p.link, "Link (optional, starts with https://)") + field("partners", i, "description", p.description, "Description", "area") + "</div>" +
        sideButtons("partners", i, { photo: true, move: true }) + "</div>";
    }).join("") : '<p class="none">No partners yet.</p>';
  }
  $("partner-add").addEventListener("click", function () {
    data.partners.push({ id: "p-" + Math.random().toString(36).slice(2, 8), name: "", logins: "", description: "", link: "", photo: "" });
    markDirty("data/partners.json", "added a partner");
    renderPartners();
  });

  // ------------------------------------------------------------------ shared editing (every list above)

  function rerender(list) {
    if (list === "ann") renderAnnouncements(); else if (list === "partners") renderPartners(); else if (list === "faq") renderFaq(); else if (list === "sched") renderSchedule(); else renderSite();
  }
  function onEdit(e) {
    var t = e.target, list = t.getAttribute("data-list");
    if (!list || !data[list]) return;
    data[list][+t.getAttribute("data-i")][t.getAttribute("data-field")] = t.value;
    markDirty(LISTS[list].path, LISTS[list].note);
  }
  $("app").addEventListener("input", onEdit);
  $("app").addEventListener("change", function (e) {
    var t = e.target;
    if (t.tagName === "SELECT" && t.hasAttribute("data-list")) return onEdit(e);
    var list = t.getAttribute("data-photo-for");
    if (!list || !t.files[0]) return;
    var i = +t.getAttribute("data-i");
    queuePicture(t.files[0], list === "partners" ? "partner" : "staff", list === "partners" ? 1200 : 900).then(function (path) {
      data[list][i].photo = path;
      markDirty(LISTS[list].path, "new picture for " + (data[list][i].name || "an entry"));
      rerender(list);
    });
  });
  $("app").addEventListener("click", function (e) {
    var t = e.target, list = t.getAttribute("data-del") || t.getAttribute("data-move");
    if (!list || !data[list]) return;
    var arr = data[list], i = +t.getAttribute("data-i");
    if (t.hasAttribute("data-del")) {
      var what = arr[i].name || arr[i].title || arr[i].caption || arr[i].question || "this entry";
      if (!confirm("Remove " + what + "?")) return;
      arr.splice(i, 1);
      markDirty(LISTS[list].path, "removed " + String(what).slice(0, 40));
    } else {
      var j = i + +t.getAttribute("data-dir");
      if (j < 0 || j >= arr.length) return;
      var x = arr[i]; arr[i] = arr[j]; arr[j] = x;
      markDirty(LISTS[list].path, "reordered " + list);
    }
    rerender(list);
  });

  // ------------------------------------------------------------------ accounts (owners)

  function renderAccounts() {
    api("GET", "/api/accounts").then(function (list) {
      $("account-list").innerHTML = list.map(function (a) {
        return '<div class="role"><div class="role-name">' + esc(a.name) + "<small>" + esc(a.roles.join(", ")) + '</small></div><div class="chips">' +
          (a.set ? '<span class="status-set">Password set</span> <button type="button" data-reset-account="' + esc(a.name) + '">Reset (forgotten password)</button>'
                 : '<span class="status-unset">Not set up yet (opens with the starting password)</span>') + "</div></div>";
      }).join("") || '<p class="none">Nobody on the staff or partner lists yet.</p>';
    }, function (e) { $("account-list").innerHTML = '<p class="error">' + esc(e.message) + "</p>"; });
  }
  $("account-list").addEventListener("click", function (e) {
    var b = e.target.closest("[data-reset-account]");
    if (!b) return;
    var n = b.getAttribute("data-reset-account");
    if (!confirm("Reset " + n + "'s account? Their password stops working and they sign in with the starting password next time to choose a new one.")) return;
    api("POST", "/api/accounts/reset", { name: n }).then(function (r) { setStatus(r.message); renderAccounts(); }, function (err) { setStatus(err.message); });
  });

  // ------------------------------------------------------------------ pictures

  /** Shrinks a picture to at most 'max' pixels on its long side, as a JPEG. */
  function shrink(file, max) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        var k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        var url = c.toDataURL("image/jpeg", 0.86);
        URL.revokeObjectURL(img.src);
        resolve({ url: url, data: url.split(",")[1] });
      };
      img.onerror = function () { setStatus("That file isn't a picture"); reject(); };
      img.src = URL.createObjectURL(file);
    });
  }
  function pictureName(kind) { return "photos/" + kind + "-" + new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 7).padEnd(5, "0") + ".jpg"; }
  function queuePicture(file, kind, max) {
    return shrink(file, max).then(function (r) { var path = pictureName(kind); uploads.push({ path: path, data: r.data }); previews[path] = r.url; return path; });
  }

  // ------------------------------------------------------------------ saving (owners)

  function preview(text) { document.querySelector("#preview pre").textContent = text; $("preview").hidden = false; }
  document.querySelector("#preview .lightbox-close").onclick = function () { $("preview").hidden = true; };

  /** Saves one file straight away (publishing an answer). */
  function saveNow(path, content, message) {
    if (DEMO) { preview("Change note: " + message + "\n\n===== " + path + " =====\n" + content); delete dirty[path]; return Promise.resolve(); }
    setStatus("Saving...");
    return api("PUT", "/api/file", { path: path, content: content, sha: files[path] && files[path].sha, message: message }).then(function (r) {
      files[path] = { sha: r.sha }; delete dirty[path];
      setStatus("Published. The Contact page shows it in about a minute.");
    }, function (e) { setStatus("Couldn't publish: " + e.message); throw e; });
  }

  function listContent(list) {
    var arr = data[list];
    if (list === "staff") arr = arr.filter(function (s) { return String(s.name).trim(); });
    if (list === "links") arr = arr.filter(function (l) { return String(l.name).trim() && String(l.url).trim(); });
    if (list === "partners") arr = arr.filter(function (p) { return String(p.name).trim(); });
    return JSON.stringify(arr, null, 2) + "\n";
  }

  $("save").addEventListener("click", function () {
    var bad = data.links.filter(function (l) { return !okLink(String(l.url).trim()); }).concat(data.partners.filter(function (p) { return !okLink(String(p.link || "").trim()); }));
    if (bad.length) { setStatus("Links must start with https:// (" + (bad[0].name || "an entry") + ")"); return; }
    var out = [];
    if (dirty["roles.txt"]) out.push({ path: "roles.txt", content: writeRoles(model) });
    Object.keys(LISTS).forEach(function (k) { if (dirty[LISTS[k].path]) out.push({ path: LISTS[k].path, content: listContent(k) }); });
    var message = changes.filter(Boolean).join("; ") || "updated";
    if (DEMO) {
      preview("Change note: " + message + "\n" + (uploads.length ? uploads.length + " picture(s) would be uploaded\n" : "") + "\n" +
        out.map(function (f) { return "===== " + f.path + " =====\n" + f.content; }).join("\n"));
      return;
    }
    $("save").disabled = true;
    setStatus("Saving...");
    var chain = Promise.resolve();
    uploads.forEach(function (u) { chain = chain.then(function () { return api("POST", "/api/upload", { path: u.path, data: u.data, message: message }); }); });
    out.forEach(function (f) {
      chain = chain.then(function () { return api("PUT", "/api/file", { path: f.path, content: f.content, sha: files[f.path] && files[f.path].sha, message: message }).then(function (r) { files[f.path] = { sha: r.sha }; delete dirty[f.path]; }); });
    });
    chain.then(function () {
      uploads = []; dirty = {}; changes = [];
      setStatus("Saved. The site updates in about a minute; the world reads role and event changes when an instance starts (or an owner presses Reload).");
    }, function (e) { $("save").disabled = false; setStatus("Couldn't save: " + e.message); });
  });

  window.addEventListener("beforeunload", function (e) { if (Object.keys(dirty).length || profilePhoto || Object.keys(partnerPhotos).length) { e.preventDefault(); e.returnValue = ""; } });

  start();
})();
