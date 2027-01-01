/* ============================================================
   Danta Taskline — MVP app on top of engine.js
   Four roles, strict visibility, geo-fenced completion, overdue alerts.
   ============================================================ */
(function () {
  'use strict';

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(document.querySelectorAll(s)); };
  var KEY = 'vt.mvp.v1', AUTH = 'vt.mvp.session', USERS = 'vt.mvp.users', FAILS = 'vt.mvp.fails';
  var GOOGLE_CLIENT_ID = '';

  var E = window.Engine;

  /* ---------------- server ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var API = 'https://trevor-phillips-4c6d4c33.base44.app/functions/vtApi';
  function api(action, payload) {
    var body = Object.assign({ action: action }, payload || {});
    var tok = localStorage.getItem('vt.mvp.token');
    if (tok) body.token = tok;
    return fetch(API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; }); });
  }
  function hydrate() {
    return api('state').then(function (res) {
      if (!res.ok) return false;
      state.people = res.body.people || [];
      state.teams = res.body.teams || [];
      state.tasks = res.body.tasks || [];
      state.notes = res.body.notes || [];
      state.radius = res.body.radius || 190;
      return true;
    }).catch(function () { return false; });
  }
  function pushTask(t) { return api('task', { task: t }).catch(function () {}); }
  function pushStatus(id, extra) {
    return api('taskStatus', Object.assign({ id: id }, extra || {})).catch(function () {});
  }
  function pushNote(n) { return api('note', { note: n }).catch(function () {}); }


  /* ---------------- seed ---------------- */
  function seed() {
    var now = Date.now(), day = 864e5;
    return {
      people: [
        { id: 'u_admin', loginId: 'VT-0001', name: 'Vajra Admin', role: 'admin', teamId: '' },
        { id: 'u_owner', loginId: 'VT-1001', name: 'Client Owner', role: 'owner', teamId: '' },
        { id: 'u_h1', loginId: 'VT-2001', name: 'Ravi Mohanty', role: 'head', teamId: 't_field' },
        { id: 'u_h2', loginId: 'VT-2002', name: 'Neha Das', role: 'head', teamId: 't_sales' },
        { id: 'u_e1', loginId: 'VT-3001', name: 'Suman Pradhan', role: 'employee', teamId: 't_field' },
        { id: 'u_e2', loginId: 'VT-3002', name: 'Arjun Behera', role: 'employee', teamId: 't_field' },
        { id: 'u_e3', loginId: 'VT-3003', name: 'Lucky Sethi', role: 'employee', teamId: 't_sales' }
      ],
      teams: [
        { id: 't_field', name: 'Field operations', headId: 'u_h1' },
        { id: 't_sales', name: 'Sales', headId: 'u_h2' }
      ],
      tasks: [],
      notes: [],
      radius: 190,
      me: null
    };
  }

  var state = load();
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return seed();
      var s = JSON.parse(raw);
      return (s && s.people && s.tasks) ? s : seed();
    } catch (e) { return seed(); }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  /* ---------------- crypto ---------------- */
  function b64(buf) { return btoa(String.fromCharCode.apply(null, new Uint8Array(buf))); }
  function sha256(s) { return crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(b64); }
  function deviceKey() {
    var k = localStorage.getItem('vt.mvp.device');
    if (!k) { k = b64(crypto.getRandomValues(new Uint8Array(32))); localStorage.setItem('vt.mvp.device', k); }
    return k;
  }
  function hmac(p) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(deviceKey()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then(function (k) { return crypto.subtle.sign('HMAC', k, new TextEncoder().encode(p)); }).then(b64);
  }
  function getUsers() { try { return JSON.parse(localStorage.getItem(USERS) || '{}'); } catch (e) { return {}; } }
  function setUsers(u) { localStorage.setItem(USERS, JSON.stringify(u)); }

  var WEAK = ['password', '12345678', 'qwertyui', 'admin123', 'letmein1', 'iloveyou', 'welcome1', '11111111'];
  function passwordProblem(pw) {
    if (!pw || pw.length < 8) return 'Password must be at least 8 characters.';
    if (WEAK.indexOf(pw.toLowerCase()) > -1) return 'That password is too common.';
    if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return 'Use at least one letter and one number.';
    if (/^(.)\1+$/.test(pw)) return 'That password repeats one character.';
    if (/^[01]+$/.test(pw)) return 'That password is binary.';
    return '';
  }
  function seedAccounts() {
    var u = getUsers();
    if (u.__seeded) return Promise.resolve();
    var pairs = [['VT-0001', 'Admin#2026'], ['VT-1001', 'Owner#2026'], ['VT-2001', 'Head#2026'],
      ['VT-2002', 'Head#2026'], ['VT-3001', 'Work#2026'], ['VT-3002', 'Work#2026'], ['VT-3003', 'Work#2026']];
    return Promise.all(pairs.map(function (p) {
      var salt = b64(crypto.getRandomValues(new Uint8Array(16)));
      return sha256(salt + p[1]).then(function (h) { u[p[0]] = { salt: salt, hash: h }; });
    })).then(function () { u.__seeded = true; setUsers(u); });
  }
  function fails() { try { return JSON.parse(localStorage.getItem(FAILS) || '[]'); } catch (e) { return []; } }
  function addFail() {
    var f = fails().filter(function (t) { return Date.now() - t < 6e5; });
    f.push(Date.now()); localStorage.setItem(FAILS, JSON.stringify(f)); return f.length;
  }
  function clearFails() { localStorage.removeItem(FAILS); }
  function lockLeft() {
    var f = fails().filter(function (t) { return Date.now() - t < 6e5; });
    if (f.length < 5) return 0;
    return Math.ceil((6e5 - (Date.now() - f[0])) / 6e4);
  }
  function session() {
    try { var s = JSON.parse(localStorage.getItem(AUTH) || 'null'); return (s && s.exp && Date.now() < s.exp) ? s : null; }
    catch (e) { return null; }
  }
  function setSession(p) {
    var exp = Date.now() + 30 * 864e5;
    return hmac(p.id + '|' + exp).then(function (sig) {
      localStorage.setItem(AUTH, JSON.stringify({ id: p.id, exp: exp, sig: sig }));
    });
  }
  function sessionValid() {
    var s = session();
    if (!s) return Promise.resolve(null);
    return hmac(s.id + '|' + s.exp).then(function (want) {
      if (want !== s.sig) { localStorage.removeItem(AUTH); return null; }
      return s;
    }).catch(function () { return null; });
  }

  /* ---------------- helpers ---------------- */
  function toast(msg) {
    var el = $('#toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { el.hidden = true; }, 3400);
  }
  function initials(n) { return (n || '—').split(/\s+/).map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase(); }
  function person(id) { return state.people.filter(function (p) { return p.id === id; })[0] || null; }
  function me() { return person(state.me); }
  function roleLabel(r) { return r === 'admin' ? 'Admin' : r === 'owner' ? 'Owner' : r === 'head' ? 'Team head' : 'Worker'; }
  function teamName(id) { var t = state.teams.filter(function (x) { return x.id === id; })[0]; return t ? t.name : ''; }
  function fmtDue(iso) {
    var d = new Date(iso), now = new Date();
    var opts = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' };
    return d.toLocaleString('en-IN', opts);
  }
  function emptyBlock(title, note) {
    return '<li class="empty"><p class="empty-title">' + title + '</p><p class="empty-note">' + note + '</p></li>';
  }
  function radiusNote(v) {
    v = Number(v);
    if (v < 25) return 'A single doorway, and GPS alone can miss it.';
    if (v < 75) return 'One building and its yard.';
    if (v < 200) return 'Anywhere around the site';
    if (v < 600) return 'A large site or a campus.';
    return 'A wide area, easy to fake from nearby.';
  }

  /* ---------------- overdue sweep ---------------- */
  function sweep() {
    var changed = 0;
    state.tasks.forEach(function (t) {
      if (E.isOverdue(t) && !t.overdueNotifiedAt) {
        t.status = 'overdue';
        t.overdueNotifiedAt = new Date().toISOString();
        pushStatus(t.id, { status: 'overdue', overdueNotifiedAt: t.overdueNotifiedAt });
        state.notes.push({
          id: 'n' + Date.now() + Math.random().toString(16).slice(2, 6),
          userId: t.assigneeId,
          title: 'Overdue: ' + t.title,
          body: 'This was due ' + fmtDue(t.dueAt) + '. It is still open.',
          at: new Date().toISOString(),
          read: false
        });
        changed++;
      }
    });
    if (changed) save();
  }
  function myNotes() {
    var m = me(); if (!m) return [];
    return state.notes.filter(function (n) { return n.userId === m.id; }).sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
  }


  /* ---------------- live map ---------------- */
  var LOC_API = 'https://trevor-phillips-4c6d4c33.base44.app/functions/vtLoc';
  var locState = { last: null, timer: null };

  function locCall(payload) {
    var body = Object.assign({}, payload);
    var tok = localStorage.getItem('vt.mvp.token');
    if (tok) body.token = tok;
    return fetch(LOC_API, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }

  function reportLocation() {
    if (!navigator.geolocation) return;
    if (!localStorage.getItem('vt.mvp.token')) return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      locState.last = { lat: pos.coords.latitude, lng: pos.coords.longitude, at: Date.now() };
      locCall({ action: 'report', lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }).catch(function () {});
    }, function () {}, { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 });
  }

  function startLocationLoop() {
    if (locState.timer) return;
    reportLocation();
    locState.timer = setInterval(reportLocation, 60000);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) reportLocation();
    });
  }

  function ageLabel(iso) {
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (!isFinite(mins)) return 'time unknown';
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + ' min ago';
    var h = Math.round(mins / 60);
    return h + (h === 1 ? ' hour ago' : ' hours ago');
  }

  function ensureLeaflet() {
    if (window.L) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'vendor/leaflet/leaflet.css';
      document.head.appendChild(css);
      var s = document.createElement('script');
      s.src = 'vendor/leaflet/leaflet.js';
      s.onload = function () { resolve(); };
      s.onerror = function () { reject(new Error('map library did not load')); };
      document.head.appendChild(s);
    });
  }

  function renderMap() {
    var box = $('#mapCanvas'), list = $('#mapList'), lede = $('#mapLede');
    if (!box) return;
    locCall({ action: 'read' }).then(function (res) {
      var locs = (res && res.locs) || [];
      locs = locs.slice().sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
      list.innerHTML = locs.length ? locs.map(function (l) {
        return '<li class="row"><span class="row-main"><span class="row-title">' + esc(l.name) + '</span>' +
          '<span class="row-sub">' + esc(l.role) + ' · ' + ageLabel(l.at) + '</span></span>' +
          '<a class="btn ghost small" href="https://www.openstreetmap.org/?mlat=' + l.lat + '&mlon=' + l.lng + '#map=16/' + l.lat + '/' + l.lng + '" target="_blank" rel="noopener">Open</a></li>';
      }).join('') : emptyBlock('No one has reported yet', 'A phone reports its point once it signs in and allows location.');
      if (lede) lede.textContent = locs.length
        ? locs.length + (locs.length === 1 ? ' person reporting' : ' people reporting') + '. Fresh points are green, older than 30 minutes grey.'
        : 'Last known point from each person\'s phone.';
      if (!locs.length) return;
      ensureLeaflet().then(function () {
        if (!box._map) {
          box._map = L.map(box, { zoomControl: true, attributionControl: true }).setView([locs[0].lat, locs[0].lng], 13);
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19, attribution: 'OpenStreetMap'
          }).addTo(box._map);
          box._layer = L.layerGroup().addTo(box._map);
        }
        box._layer.clearLayers();
        var pts = [];
        locs.forEach(function (l) {
          var stale = (Date.now() - new Date(l.at).getTime()) > 18e5;
          var icon = L.divIcon({ className: '', html: '<div class="map-dot' + (stale ? ' old' : '') + '"></div>', iconSize: [14, 14], iconAnchor: [7, 7] });
          L.marker([l.lat, l.lng], { icon: icon }).addTo(box._layer)
            .bindPopup('<strong>' + esc(l.name) + '</strong><br>' + esc(l.role) + '<br>' + ageLabel(l.at));
          pts.push([l.lat, l.lng]);
        });
        if (pts.length === 1) box._map.setView(pts[0], 14);
        else box._map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
        setTimeout(function () { box._map.invalidateSize(); }, 120);
      }).catch(function () {
        if (lede) lede.textContent = 'The map library could not load. The list below still shows every point.';
      });
    }).catch(function () {
      if (lede) lede.textContent = 'Could not reach the location service.';
    });
  }

  function exportBackup() {
    var m = me(); if (!m) return;
    if (!(m.role === 'owner' || m.role === 'admin')) { toast('Only the owner can download a backup.'); return; }
    var payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: m.loginId,
      teams: state.teams, people: state.people.map(function (p) {
        return { id: p.id, loginId: p.loginId, name: p.name, role: p.role, teamId: p.teamId };
      }),
      tasks: state.tasks, notes: myNotes(), radius: state.radius
    };
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'danta-taskline-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    toast('Backup downloaded.');
  }

  /* ---------------- routing ---------------- */
  function route() { var h = (location.hash || '#/').replace('#', ''); return h === '' ? '/' : h; }
  function setView(r) {
    $$('.view').forEach(function (v) { v.classList.toggle('is-on', v.getAttribute('data-view') === r); });
    $$('.nav-item[data-route]').forEach(function (a) { a.classList.toggle('is-active', a.getAttribute('data-route') === r); });
    var titles = { '/': 'Overview', '/tasks': 'Tasks', '/map': 'Where everyone is', '/notifications': 'Notifications', '/teams': 'Teams', '/people': 'People', '/settings': 'Settings' };
    $('#topbarTitle').textContent = titles[r] || 'Overview';
    document.title = 'Danta Taskline — ' + (titles[r] || 'Overview');
    $('#side').classList.remove('is-open');
  }

  /* ---------------- render ---------------- */
  function renderShell() {
    var m = me(); if (!m) return;
    $('#userName').textContent = m.name;
    $('#userRole').textContent = roleLabel(m.role);
    $('#userInitials').textContent = initials(m.name);
    $('#roleChip').textContent = roleLabel(m.role);
    $('#firstName').textContent = m.name.split(' ')[0];
    var ledes = {
      admin: 'Every task in the company, every team, and who is on site.',
      owner: 'Every team, every deadline, and who is verified on site right now.',
      head: 'The work in your team, and only your team.',
      employee: 'Everything assigned to you, with the deadlines that matter today.'
    };
    $('#overviewLede').textContent = ledes[m.role];
    var unread = myNotes().filter(function (n) { return !n.read; }).length;
    var badge = $('#noteBadge');
    if (badge) { badge.textContent = unread; badge.hidden = unread === 0; }
    var canAssign = m.role !== 'employee';
    var ab = $('#assignBtn');
    if (ab) ab.hidden = !canAssign;
  }

  function taskRow(t, opts) {
    var m = me();
    var a = person(t.assigneeId);
    var late = E.isOverdue(t);
    var done = t.status === 'completed';
    var pill = done ? '<span class="pill done">Completed</span>'
      : late ? '<span class="pill late">Overdue</span>'
        : t.status === 'progress' ? '<span class="pill">In progress</span>' : '<span class="pill">Open</span>';
    var canDo = E.canComplete(m, t);
    var actions = '';
    if (canDo) {
      if (t.status !== 'progress') actions += '<button class="btn ghost sm" data-start="' + t.id + '">Start</button>';
      actions += '<button class="btn primary sm" data-done="' + t.id + '">' + (t.onSite ? 'Check in and complete' : 'Complete') + '</button>';
    }
    return '<li class="task' + (done ? ' is-done' : '') + '">' +
      '<div class="task-main">' +
        '<p class="task-title">' + esc(t.title) + '</p>' +
        (t.details ? '<p class="task-details">' + esc(t.details) + '</p>' : '') +
        '<div class="task-meta">' + pill +
          '<span class="pill">' + (a ? a.name : 'Unassigned') + '</span>' +
          (t.teamId ? '<span class="pill">' + teamName(t.teamId) + '</span>' : '') +
          (t.onSite ? '<span class="pill geo">' + t.radius + ' m on site</span>' : '') +
          '<span class="pill' + (late ? ' late' : '') + '">Due ' + fmtDue(t.dueAt) + '</span>' +
          (t.showToHead === false && t.assignerRole === 'owner' ? '<span class="pill">Head not shown</span>' : '') +
        '</div>' +
      '</div>' +
      (actions ? '<div class="task-actions">' + actions + '</div>' : '') +
    '</li>';
  }

  function renderOverview() {
    var m = me(); if (!m) return;
    var mine = E.visibleTasks(m, state.tasks);
    var open = mine.filter(function (t) { return t.status !== 'completed'; });
    var late = mine.filter(function (t) { return E.isOverdue(t); });
    var done = mine.filter(function (t) { return t.status === 'completed'; });

    $('#statVisible').textContent = open.length;
    $('#statOverdue').textContent = late.length;
    $('#statOverdueNote').textContent = late.length ? 'Past the deadline' : 'Nothing late';
    $('#statDone').textContent = done.length;
    var inScope = (m.role === 'admin' || m.role === 'owner') ? state.people.length
      : m.role === 'head' ? state.people.filter(function (p) { return p.teamId === m.teamId; }).length : 1;
    $('#statPeople').textContent = inScope;
    $('#statPeopleNote').textContent = m.role === 'head' ? 'In your team' : m.role === 'employee' ? 'You' : 'In the company';

    var scopeText = {
      admin: 'You see every task in the company, in every team.',
      owner: 'You see every task you assigned, and every task in your teams.',
      head: 'You see tasks assigned to you, tasks you assigned, and work in your own team.',
      employee: 'You see only the tasks assigned to you. Nothing else exists for you here.'
    };
    $('#scopeNote').textContent = scopeText[m.role];

    var list = $('#scopeList');
    var soon = open.slice().sort(function (a, b) { return new Date(a.dueAt) - new Date(b.dueAt); }).slice(0, 5);
    list.innerHTML = soon.length ? soon.map(function (t) { return taskRow(t); }).join('')
      : emptyBlock('Nothing open', m.role === 'employee' ? 'When work is assigned to you it appears here with its deadline.' : 'Assign work and it appears here with its deadline.');
  }

  function renderTasks() {
    var m = me(); if (!m) return;
    var mine = E.visibleTasks(m, state.tasks).slice().sort(function (a, b) {
      if ((a.status === 'completed') !== (b.status === 'completed')) return a.status === 'completed' ? 1 : -1;
      return new Date(a.dueAt) - new Date(b.dueAt);
    });
    $('#taskList').innerHTML = mine.length ? mine.map(function (t) { return taskRow(t); }).join('')
      : emptyBlock('No tasks in your scope', 'Nothing has been assigned to you yet.');
  }

  function renderNotes() {
    var notes = myNotes();
    $('#noteList').innerHTML = notes.length ? notes.map(function (n) {
      return '<li class="row"><span class="row-main"><span class="row-title">' + esc(n.title) + '</span>' +
        '<span class="row-sub">' + esc(n.body) + '</span></span></li>';
    }).join('') : emptyBlock('Nothing waiting', 'Overdue alerts land here.');
  }

  function renderTeams() {
    var m = me(); if (!m) return;
    var teams = (m.role === 'admin' || m.role === 'owner') ? state.teams
      : state.teams.filter(function (t) { return t.id === m.teamId; });
    $('#teamList').innerHTML = teams.length ? teams.map(function (t) {
      var head = person(t.headId);
      var count = state.people.filter(function (p) { return p.teamId === t.id && p.role === 'employee'; }).length;
      return '<li class="row"><span class="row-main"><span class="row-title">' + esc(t.name) + '</span>' +
        '<span class="row-sub">Head ' + esc(head ? head.name : 'not set') + ' · ' + count + ' worker' + (count === 1 ? '' : 's') + '</span></span></li>';
    }).join('') : emptyBlock('No teams in your scope', 'Teams are created by the owner or the admin.');
  }

  function renderPeople() {
    var m = me(); if (!m) return;
    var people = (m.role === 'admin' || m.role === 'owner') ? state.people
      : m.role === 'head' ? state.people.filter(function (p) { return p.teamId === m.teamId || p.id === m.id; }) : [m];
    $('#peopleList').innerHTML = people.map(function (p) {
      return '<li class="row"><span class="avatar sm">' + initials(p.name) + '</span>' +
        '<span class="row-main"><span class="row-title">' + esc(p.name) + '</span>' +
        '<span class="row-sub">' + esc(p.loginId) + ' · ' + roleLabel(p.role) + (p.teamId ? ' · ' + teamName(p.teamId) : '') + '</span></span></li>';
    }).join('');
  }

  function renderSettings() {
    var m = me(); if (!m) return;
    var canEdit = m.role === 'owner' || m.role === 'admin';
    $('#radius').value = state.radius;
    $('#radiusValue').textContent = state.radius;
    $('#radiusNote').textContent = radiusNote(state.radius);
    $('#radius').disabled = !canEdit;
    $('#radiusOwnerNote').hidden = canEdit;
  }

  function renderAll() { renderShell(); renderOverview(); renderTasks(); renderNotes(); renderTeams(); renderPeople(); renderSettings(); }

  /* ---------------- assign ---------------- */
  function openAssign() {
    var m = me();
    if (!m || m.role === 'employee') { toast('You cannot assign work.'); return; }
    var targets = E.assignableTargets(m, state.people);
    var sel = $('#aAssignee');
    sel.innerHTML = '<option value="">Choose a person</option>' + targets.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + ' · ' + roleLabel(p.role) + (p.teamId ? ' · ' + teamName(p.teamId) : '') + '</option>';
    }).join('');
    $('#assignForm').reset();
    $('#aAssignee').innerHTML = sel.innerHTML;
    $('#aDue').value = new Date(Date.now() + 864e5).toISOString().slice(0, 16);
    $('#aRadius').value = state.radius;
    $('#aRadiusValue').textContent = state.radius;
    $('#aHeadRow').hidden = true;
    $('#aGeoRow').hidden = true;
    $('#aPinState').textContent = '';
    $('#sheetAssign').hidden = false;
    $('#aTitle').focus();
  }
  function closeAssign() { $('#sheetAssign').hidden = true; }

  function createTask(e) {
    e.preventDefault();
    var m = me();
    var title = ($('#aTitle').value || '').trim();
    var details = ($('#aDetails').value || '').trim();
    var assigneeId = $('#aAssignee').value;
    var due = $('#aDue').value;
    if (!title) return toast('Give the work a name.');
    if (!assigneeId) return toast('Choose who the work goes to.');
    if (!due) return toast('Set a deadline.');

    var target = person(assigneeId);
    if (!E.canAssign(m, target)) return toast('You cannot assign work to that person.');

    var onSite = $('#aOnSite').checked;
    var pin = $('#sheetAssign').dataset.lat ? {
      lat: Number($('#sheetAssign').dataset.lat),
      lng: Number($('#sheetAssign').dataset.lng),
      label: ($('#aPlace').value || '').trim() || 'Pinned site'
    } : null;
    if (onSite && !pin) return toast('Pin the place, or switch off on-site checking.');

    var headId = target.role === 'head' ? target.id : (target.teamId ? (state.teams.filter(function (t) { return t.id === target.teamId; })[0] || {}).headId : null);

    var task = {
      id: 'k' + Date.now().toString(36),
      title: title,
      details: details,
      assignerId: m.id,
      assignerRole: m.role,
      assigneeId: target.id,
      assigneeRole: target.role,
      ownerId: (state.people.filter(function (p) { return p.role === 'owner'; })[0] || {}).id,
      headId: headId || null,
      teamId: target.teamId || '',
      showToHead: m.role === 'owner' && target.role === 'employee' ? $('#aShowHead').checked : true,
      dueAt: new Date(due).toISOString(),
      onSite: onSite,
      site: onSite ? pin : null,
      radius: onSite ? Number($('#aRadius').value) : state.radius,
      status: 'pending',
      createdAt: new Date().toISOString(),
      completedAt: null,
      overdueNotifiedAt: null
    };
    task.audience = E.audienceFor(task, { admins: state.people.filter(function (p) { return p.role === 'admin'; }) });
    state.tasks.push(task);
    pushTask(task);
    var newNote = {
      id: 'n' + Date.now().toString(36),
      userId: target.id,
      title: 'New work: ' + title,
      body: 'Assigned by ' + m.name + '. Due ' + fmtDue(task.dueAt) + '.',
      at: new Date().toISOString(),
      read: false
    };
    state.notes.push(newNote); pushNote(newNote);
    save(); closeAssign(); renderAll();
    toast('Assigned to ' + target.name + '.');
  }

  /* ---------------- completion ---------------- */
  function startTask(id) {
    var m = me();
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t || !E.canComplete(m, t)) return toast('You cannot change this work.');
    t.status = 'progress'; save(); pushStatus(id, { status: 'progress' }); renderAll();
  }

  function completeTask(id) {
    var m = me();
    var t = state.tasks.filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    if (!E.canComplete(m, t)) return toast('You cannot change this work.');

    if (!t.onSite) return finishTask(t);

    if (!navigator.geolocation) return toast('This device cannot report a location.');
    toast('Checking your location.');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      var res = E.checkOnSite(t, here);
      if (!res.ok) {
        return toast('You are ' + res.distance + ' m from the site. Move within ' + t.radius + ' m to complete this.');
      }
      t.lastDistance = res.distance;
      finishTask(t, here, res.distance);
    }, function () {
      toast('Location was refused. Allow location to complete on-site work.');
    }, { enableHighAccuracy: true, timeout: 9000 });
  }

  function finishTask(t, here, distance) {
    var m = me();
    t.status = 'completed';
    t.completedAt = new Date().toISOString();
    if (here) { t.completionLat = here.lat; t.completionLng = here.lng; t.completionDistance = distance; }
    pushStatus(t.id, {
      status: 'completed', completedAt: t.completedAt,
      completionLat: here ? here.lat : null, completionLng: here ? here.lng : null,
      completionDistance: distance == null ? null : distance
    });
    if (t.assignerId && t.assignerId !== m.id) {
      var doneNote = {
        id: 'n' + Date.now().toString(36),
        userId: t.assignerId,
        title: 'Completed: ' + t.title,
        body: m.name + ' marked it complete' + (distance != null ? ' from ' + distance + ' m' : '') + '.',
        at: new Date().toISOString(),
        read: false
      };
      state.notes.push(doneNote); pushNote(doneNote);
    }
    save(); renderAll();
    toast('Marked complete.');
  }

  /* ---------------- auth ---------------- */
  function authError(msg) { var el = $('#authError'); el.textContent = msg || ''; el.hidden = !msg; }
  function showGate() { $('#gate').hidden = false; $('#appFrame').hidden = true; $('#authId').focus(); }
  function startApp() { $('#gate').hidden = true; $('#appFrame').hidden = false; setView(route()); renderAll(); startLocationLoop(); if (route() === '/map') renderMap(); }

  function signIn(id, pw) {
    var key = String(id || '').trim().toUpperCase();
    if (!key || !pw) return Promise.reject('Enter your user ID and password.');
    return api('login', { loginId: key, password: pw }).then(function (res) {
      if (!res.ok) return Promise.reject(res.body.error || 'Sign in failed.');
      localStorage.setItem('vt.mvp.token', res.body.token);
      state.me = res.body.person.id;
      return hydrate().then(function () { startApp(); });
    }).catch(function (e) {
      return Promise.reject(typeof e === 'string' ? e : 'Cannot reach the server. Check the connection.');
    });
  }

  /* ---------------- wiring ---------------- */
  function init() {
    window.addEventListener('hashchange', function () {
      var r = route(); setView(r); renderAll();
      if (r === '/map') renderMap();
    });

    $('#exportBtn').addEventListener('click', exportBackup);
    $('#authForm').addEventListener('submit', function (e) {
      e.preventDefault(); authError('');
      var btn = $('#authSubmit'); btn.disabled = true;
      signIn($('#authId').value, $('#authPass').value)
        .catch(function (m) { authError(m); })
        .then(function () { btn.disabled = false; });
    });
    $('#googleBtn').addEventListener('click', function () {
      var n = $('#googleNote'); n.hidden = false;
      n.textContent = 'Google sign-in is not enabled on this deployment yet. Use your user ID below.';
    });
    $('#signOut').addEventListener('click', function () {
      localStorage.removeItem(AUTH); localStorage.removeItem('vt.mvp.token'); state.me = null; save(); showGate(); toast('Signed out.');
    });
    $('#drawer').addEventListener('click', function () { $('#side').classList.add('is-open'); });
    $('#side').addEventListener('click', function (e) { if (e.target.closest('.nav-item')) $('#side').classList.remove('is-open'); });

    $('#assignBtn').addEventListener('click', openAssign);
    $('#assignForm').addEventListener('submit', createTask);
    $$('[data-close]').forEach(function (b) { b.addEventListener('click', closeAssign); });

    $('#aOnSite').addEventListener('change', function () {
      $('#aGeoRow').hidden = !this.checked;
    });
    $('#aPin').addEventListener('click', function () {
      if (!navigator.geolocation) return toast('This device cannot report a location.');
      $('#aPinState').textContent = 'Getting your location.';
      navigator.geolocation.getCurrentPosition(function (pos) {
        $('#sheetAssign').dataset.lat = pos.coords.latitude;
        $('#sheetAssign').dataset.lng = pos.coords.longitude;
        $('#aPinState').textContent = 'Pinned at ' + pos.coords.latitude.toFixed(4) + ', ' + pos.coords.longitude.toFixed(4) + '.';
      }, function () {
        $('#aPinState').textContent = 'Location was refused. Allow location, or switch off on-site checking.';
      }, { enableHighAccuracy: true, timeout: 9000 });
    });
    $('#aRadius').addEventListener('input', function () { $('#aRadiusValue').textContent = this.value; });

    $('#aAssignee').addEventListener('change', function () {
      var m = me(), t = person(this.value);
      var isOwnerToEmployee = m && m.role === 'owner' && t && t.role === 'employee';
      $('#aHeadRow').hidden = !isOwnerToEmployee;
      if (!isOwnerToEmployee) $('#aShowHead').checked = true;
    });

    document.addEventListener('click', function (e) {
      var s = e.target.closest('[data-start]');
      if (s) return startTask(s.getAttribute('data-start'));
      var d = e.target.closest('[data-done]');
      if (d) return completeTask(d.getAttribute('data-done'));
      var n = e.target.closest('[data-note-open]');
      if (n) { location.hash = '#/notifications'; }
    });

    $('#radius').addEventListener('input', function () {
      var m = me();
      if (!m || (m.role !== 'owner' && m.role !== 'admin')) return;
      state.radius = Number(this.value); save(); api('settings', { radius: state.radius }); renderSettings();
    });

    var tok = localStorage.getItem('vt.mvp.token');
    if (tok) {
      hydrate().then(function (ok) {
        if (ok) {
          var cached = state.me || (session() && session().id);
          if (cached && person(cached)) { state.me = cached; startApp(); return; }
          localStorage.removeItem('vt.mvp.token');
          showGate();
        } else {
          localStorage.removeItem('vt.mvp.token');
          showGate();
        }
      });
    } else {
      showGate();
    }

    sweep();
    setInterval(function () { sweep(); renderAll(); }, 60000);
    setInterval(function () {
      if (!state.me) return;
      hydrate().then(function (ok) { if (ok) renderAll(); });
    }, 15000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
