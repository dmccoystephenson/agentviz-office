/* office-avatar.js: your avatar's model, with no DOM: what it can bump into,
   how it moves and slides, and whose desk it is near. Obstacle sizes follow
   scene/room.h and scene/desk.h. People are not obstacles: they walk through
   each other already.

   Classic script: window.OfficeAvatar. Needs AgentvizFeed. */
(function () {
  "use strict";
  const RADIUS = 0.22;
  const SPEED = 3.2;      // units per second
  const STEP = 0.08;      // the longest move between collision checks, under any wall's depth with RADIUS
  const NEAR = 0.85;      // how close a desk or person is "near"
  const KEEP = 1.15;      // the one already shown stays until this far
  const SWITCH = 0.2;     // ... unless another is this much closer

  const rect = (x0, z0, x1, z1) => ({x0, z0, x1, z1});
  const around = (x, z, w, d) => rect(x - w / 2, z - d / 2, x + w / 2, z + d / 2);

  // The owner's glass office: two sides, the front either side of the door,
  // the open door leaf, and the owner's desk and chair.
  function ownerOffice(f) {
    const cx = (f.ox0 + f.ox1) / 2, d0 = f.doorX - 0.7, d1 = f.doorX + 0.7;
    return [
      rect(f.ox0 - 0.06, f.zN, f.ox0 + 0.06, f.oz1), rect(f.ox1 - 0.06, f.zN, f.ox1 + 0.06, f.oz1),
      rect(f.ox0, f.oz1 - 0.06, d0 + 0.06, f.oz1 + 0.06), rect(d1 - 0.06, f.oz1 - 0.06, f.ox1, f.oz1 + 0.06),
      around(d1 - 0.05, f.oz1 - 0.65, 0.08, 1.2),
      around(cx, f.zN + 1.3, 2.4, 1.0), around(cx, f.zN + 0.55, 0.7, 0.6),
    ];
  }

  function plants(f) {
    return [[f.x0 + 0.7, f.zN + 0.7], [f.x1 - 0.7, f.zN + 0.7], [f.x0 + 0.7, f.zS - 0.7], [f.x1 - 0.7, f.zS - 0.7],
      [f.cx0 - 0.45, f.zS - 0.6], [f.cx1 + 0.45, f.zS - 0.6]].map(([x, z]) => around(x, z, 0.5, 0.5));
  }

  const chairZ = (a) => a.desk.z + 0.72 + 0.5 * a.push;
  // A desk and its chair, as drawn.
  function deskRects(a) {
    return [around(a.desk.x, a.desk.z, a.lead ? 1.9 : 1.4, 0.8), around(a.desk.x, chairZ(a) + 0.02, 0.54, 0.6)];
  }

  function obstacles(office) {
    const f = office.floor, out = ownerOffice(f).concat(plants(f));
    for (const p of office.pods.values()) {  // the partition along each pod's north edge
      if (p.appear >= 0.5) out.push(rect(p.cur.x0, p.cur.z0 - 0.06, p.cur.x1, p.cur.z0 + 0.06));
    }
    for (const a of office.agents.values()) if (a.desk && a.appear >= 0.5) out.push(...deskRects(a));
    return out;
  }

  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  // Inside the outer walls (north, west, east) and on the slab at the open south side.
  function keepInside(p, f) {
    p.x = clamp(p.x, f.x0 + 0.09 + RADIUS, f.x1 - 0.09 - RADIUS);
    p.z = clamp(p.z, f.zN + 0.09 + RADIUS, f.zS - RADIUS);
  }

  // Pushes the circle at p out of one rectangle, the shortest way.
  function pushOut(p, r) {
    const nx = clamp(p.x, r.x0, r.x1), nz = clamp(p.z, r.z0, r.z1), dx = p.x - nx, dz = p.z - nz;
    const d = Math.hypot(dx, dz);
    if (d >= RADIUS) return false;
    if (d > 1e-6) {
      p.x = nx + dx / d * RADIUS;
      p.z = nz + dz / d * RADIUS;
      return true;
    }
    // The centre is inside (a desk slid onto us): leave by the nearest side.
    const sides = [[p.x - r.x0, "x", r.x0 - RADIUS], [r.x1 - p.x, "x", r.x1 + RADIUS],
      [p.z - r.z0, "z", r.z0 - RADIUS], [r.z1 - p.z, "z", r.z1 + RADIUS]].sort((a, b) => a[0] - b[0]);
    p[sides[0][1]] = sides[0][2];
    return true;
  }

  function resolve(p, rects, floor) {
    for (let pass = 0; pass < 4; pass++) {
      let hit = false;
      for (const r of rects) hit = pushOut(p, r) || hit;
      keepInside(p, floor);
      if (!hit) return;
    }
  }

  // Starts in the corridor at the open end, facing the owner's office.
  function create(office) {
    const f = office.floor;
    return {x: f.doorX, z: f.zS - 1.6, facing: -Math.PI / 2, walk: 0, moving: false};
  }

  // Moves for dt seconds along (vx, vz), a vector of length 0..1 in the world.
  function move(av, office, vx, vz, dt) {
    const rects = obstacles(office), len = Math.hypot(vx, vz), k = len > 1 ? 1 / len : 1;
    const from = {x: av.x, z: av.z}, dist = SPEED * Math.min(len, 1) * dt, n = Math.max(1, Math.ceil(dist / STEP));
    for (let i = 0; i < n; i++) {
      av.x += vx * k * SPEED * dt / n;
      av.z += vz * k * SPEED * dt / n;
      resolve(av, rects, office.floor);
    }
    const went = Math.hypot(av.x - from.x, av.z - from.z);
    av.moving = len > 0.01 && went > 1e-4;
    if (len > 0.01) av.facing = Math.atan2(vz, vx);
    if (av.moving) av.walk += went;
  }

  const distTo = (p, r) => Math.hypot(p.x - clamp(p.x, r.x0, r.x1), p.z - clamp(p.z, r.z0, r.z1));
  // To the nearer of the agent's desk (even if empty) and the person.
  function distance(av, office, a) {
    let d = Math.min(...deskRects(a).map((r) => distTo(av, r)));
    const w = a.personAppear >= 0.5 && office.where(a);
    if (w) d = Math.min(d, Math.max(0, Math.hypot(av.x - w.x, av.z - w.z) - 0.25));
    return d;
  }

  // The id of the agent to describe, or null. `current` is the one shown now.
  function nearby(av, office, current) {
    let best = null, bestD = NEAR, currentD = Infinity;
    for (const a of office.agents.values()) {
      if (!a.desk || a.gone || a.appear < 0.5) continue;
      const d = distance(av, office, a);
      if (a.id === current) currentD = d;
      if (d < bestD) { best = a.id; bestD = d; }
    }
    if (currentD < KEEP && !(best && bestD < currentD - SWITCH)) return current;
    return best;
  }

  // What the card says about an agent: the same feed fields as the HUD panel.
  const REASON = {question: "has a question", permission: "needs permission"};
  function describeSession(s) {
    const state = s.state === "waiting" ? REASON[s.waitingReason] || "needs you" : s.state;
    const tool = s.activity && s.activity.tool, label = s.activity && s.activity.label;
    return {name: s.name || s.id.slice(0, 6), kind: "session · " + (s.placeLabel || s.place || ""),
      dot: s.stalled && s.state !== "waiting" ? "stalled" : s.state,
      state: state + (s.stalled ? " · stalled" : ""),
      action: s.state === "busy" ? s.action : null, doing: [tool, label].filter(Boolean).join(" · ")};
  }
  function describeFollower(s, f) {
    const active = f.state === "active";
    return {name: f.label || f.id, kind: "subagent of " + (s.name || s.id.slice(0, 6)),
      dot: f.stalled ? "stalled" : active ? "busy" : "idle",
      state: f.state + (f.stalled ? " · stalled" : "") + (f.finished ? " · finished" : ""),
      action: active ? f.action : null, doing: [f.tool, f.toolLabel].filter(Boolean).join(" · ")};
  }
  const describe = (a) => (a.follower ? describeFollower(a.session, a.follower) : describeSession(a.session));

  window.OfficeAvatar = {create, move, nearby, obstacles, describe, RADIUS};
})();
