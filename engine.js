/* ============================================================
   Danta Taskline — permission engine
   Pure logic, no DOM. Every visibility decision comes from here.
   Roles: admin | owner | head | employee
   ============================================================ */
(function (root) {
  'use strict';

  var ROLES = ['admin', 'owner', 'head', 'employee'];

  /* ---------- identity ---------- */
  function isAdmin(u) { return !!u && u.role === 'admin'; }
  function isOwner(u) { return !!u && u.role === 'owner'; }
  function isHead(u) { return !!u && u.role === 'head'; }
  function isEmployee(u) { return !!u && u.role === 'employee'; }
  function sameTeam(a, b) { return !!a && !!b && !!a.teamId && a.teamId === b.teamId; }

  /* ---------- who may assign to whom ---------- */
  /* admin: anyone. owner: any head or employee. head: own team's employees only.
     employee: nobody. */
  function canAssign(actor, target) {
    if (!actor || !target) return false;
    if (actor.id === target.id) return false;
    if (isAdmin(actor)) return target.role !== 'admin' || target.id !== actor.id;
    if (isOwner(actor)) return isHead(target) || isEmployee(target);
    if (isHead(actor)) return isEmployee(target) && sameTeam(actor, target);
    return false;
  }

  /* what a given actor is allowed to hand work to, for the picker */
  function assignableTargets(actor, people) {
    return (people || []).filter(function (p) { return canAssign(actor, p); });
  }

  /* ---------- visibility, decided when the task is created ---------- */
  /* Owner -> head: owner, admins, that head. Nobody else.
     Owner -> employee: owner, admins, that employee; plus that employee's head
       only when the owner turned the toggle on.
     Head -> employee: that head, that employee, owner, admins.
     Admin -> anyone: always owner + admins + the assignee (+ head if it is a
       head's own team task). */
  function audienceFor(task, ctx) {
    var admins = (ctx.admins || []).map(function (p) { return p.id; });
    var set = {};
    function add(id) { if (id) set[id] = true; }

    add(task.ownerId);
    admins.forEach(add);
    add(task.assignerId);
    add(task.assigneeId);

    if (task.assignerRole === 'owner' && task.assigneeRole === 'head') {
      /* only the head it was given to */
    } else if (task.assignerRole === 'owner' && task.assigneeRole === 'employee') {
      if (task.showToHead === true) add(task.headId);
    } else if (task.assignerRole === 'head') {
      add(task.headId);
      add(task.ownerId);
    } else if (task.assignerRole === 'admin') {
      if (task.showToHead !== false) add(task.headId);
    }
    return Object.keys(set);
  }

  function canSee(user, task) {
    if (!user || !task) return false;
    if (isAdmin(user) || isOwner(user)) return true;
    var aud = task.audience || [];
    return aud.indexOf(user.id) > -1;
  }

  function visibleTasks(user, tasks) {
    return (tasks || []).filter(function (t) { return canSee(user, t); });
  }

  /* ---------- completion ---------- */
  function canComplete(user, task) {
    if (!user || !task) return false;
    if (task.status === 'completed') return false;
    if (isAdmin(user)) return true;
    if (!canSee(user, task)) return false;
    return task.assigneeId === user.id || (isOwner(user) && task.assigneeId === user.id);
  }

  /* ---------- geo fence ---------- */
  var EARTH_R = 6371000;
  function haversine(a, b) {
    if (!a || !b) return null;
    var toRad = Math.PI / 180;
    var dLat = (b.lat - a.lat) * toRad;
    var dLng = (b.lng - a.lng) * toRad;
    var la1 = a.lat * toRad, la2 = b.lat * toRad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* inside the fence? returns {ok, distance, reason} */
  function checkOnSite(task, here) {
    if (!task || task.onSite !== true) return { ok: true, distance: null, reason: 'not_required' };
    if (!task.site || typeof task.site.lat !== 'number') return { ok: false, distance: null, reason: 'no_site' };
    if (!here || typeof here.lat !== 'number') return { ok: false, distance: null, reason: 'no_location' };
    var d = haversine(here, task.site);
    var radius = Number(task.radius) || 100;
    return { ok: d <= radius, distance: Math.round(d), reason: d <= radius ? 'inside' : 'outside' };
  }

  function canCompleteHere(user, task, here) {
    if (!canComplete(user, task)) return { ok: false, reason: 'not_allowed' };
    return checkOnSite(task, here);
  }

  /* ---------- deadlines ---------- */
  function isOverdue(task, now) {
    if (!task || task.status === 'completed') return false;
    var t = now ? new Date(now).getTime() : Date.now();
    return new Date(task.dueAt).getTime() < t;
  }

  /* one alert per task per deadline, never repeated */
  function overdueAlerts(tasks, now) {
    var out = [];
    (tasks || []).forEach(function (t) {
      if (isOverdue(t, now) && !t.overdueNotifiedAt) out.push(t);
    });
    return out;
  }

  var API = {
    ROLES: ROLES,
    isAdmin: isAdmin, isOwner: isOwner, isHead: isHead, isEmployee: isEmployee,
    canAssign: canAssign, assignableTargets: assignableTargets,
    audienceFor: audienceFor, canSee: canSee, visibleTasks: visibleTasks,
    canComplete: canComplete, haversine: haversine, checkOnSite: checkOnSite,
    canCompleteHere: canCompleteHere, isOverdue: isOverdue, overdueAlerts: overdueAlerts
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  root.Engine = API;
})(typeof window !== 'undefined' ? window : globalThis);
