/* office-walkabout.js: being in the office. Turns walk mode on and off, reads
   the keys and the touch stick, moves the avatar (office-avatar.js), keeps the
   camera behind it, and shows the card for the desk you are near. While walk
   mode is off it draws nothing and leaves the camera alone.

   Classic script: window.OfficeWalkabout. Needs OfficeAvatar, AgentvizScreen
   and AgentvizFeed.

     const walkabout = OfficeWalkabout.create({office, canvas, hud, kit: () => kit,
       view(), flyTo(camera), overview(saved),
       open(agent)});
     walkabout.step(dt) once a frame, before the frame is written.  */
(function () {
  "use strict";
  const {icon, dot, text} = window.AgentvizScreen;
  const {ease} = window.AgentvizFeed;
  // By physical key, so WASD stays a diamond on any layout: [right, forward].
  const KEYS = {KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0],
    ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0]};
  const TOGGLE = "KeyV";
  const CAMERA = {yaw: Math.PI / 2, pitch: 0.72, dist: 9, portraitDist: 12, ty: 0.9};

  function el(tag, className, parent) {
    const node = document.createElement(tag);
    node.className = className;
    if (parent) parent.appendChild(node);
    return node;
  }
  const plain = (e) => !e.ctrlKey && !e.metaKey && !e.altKey;

  // A thumb stick: drag from the middle; value is {x: right, y: forward}, length 0..1.
  function stick(parent) {
    const base = el("div", "of-stick", parent), knob = el("div", "of-knob", base);
    base.setAttribute("aria-label", "Walk: drag in the direction to go");
    base.setAttribute("role", "application");
    const value = {x: 0, y: 0};
    let pointer = null;
    function set(dx, dy) {
      const max = base.clientWidth / 2 - knob.clientWidth / 4, len = Math.hypot(dx, dy), k = len > max ? max / len : 1;
      knob.style.transform = "translate(" + dx * k + "px, " + dy * k + "px)";
      value.x = len < 6 ? 0 : dx * k / max;
      value.y = len < 6 ? 0 : -dy * k / max;
    }
    function drag(e) {
      const r = base.getBoundingClientRect();
      set(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
    }
    function release() { pointer = null; set(0, 0); }
    base.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      pointer = e.pointerId;
      try { base.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
      drag(e);
    });
    base.addEventListener("pointermove", (e) => { if (e.pointerId === pointer) drag(e); });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      base.addEventListener(type, (e) => { if (e.pointerId === pointer) release(); });
    }
    return {value, release};
  }

  function create(opts) {
    const {office, canvas, hud} = opts;
    const held = new Set();
    let active = false, avatar = null, saved = null, near = null, cardKey = "";

    const toggle = el("button", "of-toggle", document.body);
    toggle.type = "button";
    const ui = el("div", "of-walk-ui", document.body);
    ui.hidden = true;
    const card = el("button", "of-near", ui);
    card.type = "button";
    card.setAttribute("aria-live", "polite");
    card.hidden = true;
    const hint = el("div", "of-hint", ui);
    hint.textContent = matchMedia("(pointer: coarse)").matches ? "Stick to walk · drag the view to look around"
      : "WASD or arrows to walk · drag to look · Esc or V for the overview";
    const pad = stick(ui);

    function label() {
      toggle.textContent = active ? "Overview" : "Walk";
      toggle.setAttribute("aria-label", active ? "Back to the overview (V)" : "Walk around the office (V)");
      toggle.setAttribute("aria-pressed", String(active));
    }
    label();

    function releaseAll() { held.clear(); pad.release(); }

    function enter() {
      const kit = opts.kit();
      if (active || !kit || !office.floor) return;
      if (!avatar) avatar = window.OfficeAvatar.create(office);
      saved = opts.view();
      active = true;
      ui.hidden = false;
      hud.select(null);
      label();
      // Turn the short way round to look north, over the avatar's shoulder.
      const turn = Math.PI * 2 * Math.round((kit.cam.yaw - CAMERA.yaw) / (Math.PI * 2));
      const portrait = canvas.clientWidth < canvas.clientHeight;
      opts.flyTo({yaw: CAMERA.yaw + turn, pitch: CAMERA.pitch, dist: portrait ? CAMERA.portraitDist : CAMERA.dist});
      canvas.focus({preventScroll: true});
    }

    // `stay`: leave the camera to the caller, which is about to move it.
    function leave(stay) {
      if (!active) return;
      active = false;
      releaseAll();
      ui.hidden = true;
      card.hidden = true;
      near = null;
      cardKey = "";
      label();
      if (stay) opts.kit().cam.ty = saved.ty;   // the overview looks at the floor, not at shoulder height
      else opts.overview(saved);
      canvas.focus({preventScroll: true});
    }

    const flip = () => (active ? leave() : enter());
    toggle.addEventListener("click", flip);
    card.addEventListener("click", () => { const a = near && office.agents.get(near); if (a) opts.open(a); });

    // Escape closes an open panel or legend first (the HUD does); with neither
    // open it goes back to the overview. Capture, to look before the HUD acts.
    addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !active) return;
      const legend = document.querySelector(".av-legend");
      if (hud.panel.hidden && (!legend || legend.hidden)) leave();
    }, true);
    addEventListener("keydown", (e) => {
      if (!plain(e)) return;
      if (e.code === TOGGLE && !e.repeat) flip();
      else if (active && KEYS[e.code]) { held.add(e.code); e.preventDefault(); }
    });
    addEventListener("keyup", (e) => held.delete(e.code));
    addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", releaseAll);

    // The way to go in the world, from the keys and the stick, relative to the camera.
    function heading(yaw) {
      let right = pad.value.x, forward = pad.value.y;
      for (const code of held) { right += KEYS[code][0]; forward += KEYS[code][1]; }
      // The camera looks along (-cos yaw, -sin yaw); screen right is (sin yaw, -cos yaw).
      return {x: Math.sin(yaw) * right - Math.cos(yaw) * forward, z: -Math.cos(yaw) * right - Math.sin(yaw) * forward};
    }

    function renderCard() {
      const a = near && office.agents.get(near);
      card.hidden = !a;
      if (!a) { cardKey = ""; return; }
      const d = window.OfficeAvatar.describe(a), key = JSON.stringify(d);
      if (key === cardKey) return;
      cardKey = key;
      const head = el("span", "of-near-name");
      head.append(dot(d.dot), text(d.name));
      const kind = el("span", "of-near-kind");
      kind.textContent = d.kind;
      const state = el("span", "of-near-state");
      state.textContent = d.state;
      if (d.action && d.action !== "none") state.append(text(" · "), icon(d.action), text(d.action));
      const doing = el("span", "of-near-doing");
      doing.textContent = d.doing;
      card.replaceChildren(head, kind, state, ...(d.doing ? [doing] : []));
    }

    function step(dt) {
      const kit = opts.kit();
      if (!active || !kit || !office.floor) return;
      const way = heading(kit.cam.yaw);
      window.OfficeAvatar.move(avatar, office, way.x, way.z, dt);
      near = window.OfficeAvatar.nearby(avatar, office, near);
      renderCard();
      const c = kit.cam, snap = kit.driven;
      c.tx = snap ? avatar.x : ease(c.tx, avatar.x, dt, 6);
      c.ty = snap ? CAMERA.ty : ease(c.ty, CAMERA.ty, dt, 6);
      c.tz = snap ? avatar.z : ease(c.tz, avatar.z, dt, 6);
    }

    return {
      step, enter, leave,
      // For the kit's own key handler: while walking, the arrows are not for orbiting.
      consumes: (e) => active && plain(e) && !!KEYS[e.code],
      get active() { return active; },
      get avatar() { return active ? avatar : null; },
      get near() { return near; },
    };
  }

  window.OfficeWalkabout = {create};
})();
