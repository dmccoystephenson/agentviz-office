// Headless smoke test on the demo feed (vendor/agentviz-kit/tests/harness.cjs):
// every fixture agent is in the scene; the "needs you" chip cycles the waiting
// sessions; a tap on a waiting session at the owner's door opens its panel,
// which says why it waits; a stalled subagent has the red monitor; feed
// strings never become HTML; the empty state and the unreachable banner
// show; walk mode moves, collides, names the desk nearby and goes back; the
// frame is not flat; no console errors.
//   npm ci && npx playwright install chromium && npm run smoke
const path = require("path");
const h = require("../vendor/agentviz-kit/tests/harness.cjs");

const REPO = path.resolve(__dirname, "..");
const PORT = Number(process.env.OFFICE_TEST_PORT || 8911);
const CAMERA_YAW = Math.PI / 2;  // walk mode looks north
const READY = "window.__page && window.__page.polls > 0 && window.__office.agents.size > 0";

function check(cond, message) { if (!cond) throw new Error(message); }

async function checkScene(page) {
  const info = await page.evaluate(() => {
    const o = window.__office, doc = window.__page.doc, agents = [...o.agents.values()];
    return {agents: agents.length, leads: agents.filter((a) => a.lead).length, pods: o.pods.size,
      want: {agents: doc.sessions.length + doc.sessions.reduce((n, s) => n + s.followers.length, 0),
        leads: doc.sessions.length, pods: new Set(doc.sessions.map((s) => s.place)).size},
      waiting: doc.sessions.filter((s) => s.state === "waiting").map((s) => s.name)};
  });
  console.log("scene:", JSON.stringify(info));
  check(info.agents === info.want.agents && info.leads === info.want.leads && info.pods === info.want.pods,
    "the scene does not hold every fixture agent");
  check(info.waiting.length === 2, "the fixture should have two sessions waiting");
  return info;
}

const panelTitle = (page) => page.evaluate(() => {
  const panel = document.querySelector(".av-panel");
  return panel.hidden ? null : panel.querySelector("h2").textContent.trim();
});

async function checkWaitingChip(page, names) {
  const chip = page.locator(".av-wait");
  check(await chip.isVisible(), "the needs-you chip is hidden");
  check((await chip.locator("b").textContent()) === "2", "the needs-you chip does not count 2");
  const seen = [];
  for (let i = 0; i < 2; i++) { await chip.click(); seen.push(await panelTitle(page)); }
  console.log("needs-you chip cycles:", seen.join(" -> "));
  check(seen.slice().sort().join() === names.slice().sort().join(), "the chip did not cycle both waiting sessions");
  check(await page.locator(".av-panel .av-needs").isVisible(), "the panel does not say why it waits");
}

async function checkTapAtDoor(page) {
  await page.evaluate(() => { window.__page.select(null); const o = window.__office; for (let i = 0; i < 80; i++) o.step(o.lastT + 0.1); });
  const hit = await page.evaluate(() => {
    const k = window.__page.kit, o = window.__office, a = o.agents.get("demo-waiting");
    const w = o.where(a), q = k.project(w.x, w.y - 0.45, w.z), r = k.canvas.getBoundingClientRect();
    return q && {x: q.x + r.left, y: q.y + r.top, loc: a.loc};
  });
  check(hit && hit.loc === "door", "the waiting session is not at the owner's door");
  await page.mouse.click(hit.x, hit.y);
  await page.waitForTimeout(300);
  const title = await panelTitle(page);
  const reason = await page.evaluate(() => document.querySelector(".av-panel .av-needs").textContent);
  console.log("tap at the door:", title, "/", reason);
  check(title === "Thistle" && reason === "needs permission", "the tap did not open Thistle's panel with its reason");
}

async function checkFollowers(page) {
  const screens = await page.evaluate(() => {
    const o = window.__office, S = window.Office.SCREEN;
    return {stalled: o.agents.get("demo-lead-b/demo-b7").screen === S.stalled,
      fine: o.agents.get("demo-lead-b/demo-b6").screen !== S.stalled};
  });
  check(screens.stalled && screens.fine, "a stalled subagent should have the red monitor, others not");
  await page.evaluate(() => window.__page.select("demo-lead-b/demo-b6", false));
  const branch = await page.evaluate(() => [...document.querySelectorAll(".av-panel dd")].map((d) => d.textContent));
  check(branch.includes("fix/endpoint-hardening"), "the subagent panel does not show its own branch");
}

async function checkTextOnly(page) {
  const result = await page.evaluate(() => {
    const doc = JSON.parse(JSON.stringify(window.__page.doc));
    doc.sessions.find((s) => s.id === "demo-lead-b").followers[0].label = "<img src=x id=pwned>";
    window.__page.feed(doc);
    window.__page.select("demo-lead-b", false);
    return {img: !!document.getElementById("pwned"),
      text: [...document.querySelectorAll(".av-panel .av-lanes button")].some((b) => b.textContent === "<img src=x id=pwned>")};
  });
  check(!result.img && result.text, "a feed label was parsed as HTML");
}

async function checkEmptyState(page) {
  const shown = await page.evaluate(() => {
    const doc = JSON.parse(JSON.stringify(window.__page.doc));
    const sessions = doc.sessions;
    window.__page.feed(Object.assign(doc, {sessions: []}));
    const visible = !document.querySelector(".av-empty").hidden;
    window.__page.feed(Object.assign(doc, {sessions}));
    return visible && document.querySelector(".av-empty").hidden;
  });
  check(shown, "no empty-state hint with zero sessions");
}

// Walk mode: the keys move the avatar, desks and walls stop it, standing by a
// desk names who sits there, and leaving restores the overview camera.
async function checkWalkabout(page) {
  const cam = () => page.evaluate(() => Object.assign({}, window.__page.kit.cam));
  await page.evaluate(() => { window.__page.select(null); window.__page.fit(true); });
  const before = await cam();
  await page.locator(".of-toggle").click();
  const start = await page.evaluate(() => Object.assign({}, window.__page.walkabout.avatar));
  await page.keyboard.down("KeyW");
  await page.waitForFunction((z) => window.__page.walkabout.avatar.z < z - 0.5, start.z, {timeout: 400000});
  await page.keyboard.up("KeyW");
  console.log("W walked north to z", (await page.evaluate(() => window.__page.walkabout.avatar.z)).toFixed(2), "from", start.z.toFixed(2));
  // The arrows walk too, and no longer orbit the camera.
  // From open floor in the corridor, wherever the held W ended up.
  await page.evaluate((p) => Object.assign(window.__page.walkabout.avatar, {x: p.x, z: p.z - 2}), start);
  const was = await page.evaluate(() => ({x: window.__page.walkabout.avatar.x, yaw: window.__page.kit.cam.yaw}));
  await page.keyboard.down("ArrowRight");
  await page.waitForFunction((x) => window.__page.walkabout.avatar.x > x + 0.4, was.x, {timeout: 400000});
  await page.keyboard.up("ArrowRight");
  console.log("ArrowRight walked");
  const yaw = await page.evaluate(() => window.__page.kit.cam.yaw);
  check(Math.abs(yaw - CAMERA_YAW) < Math.abs(was.yaw - CAMERA_YAW) + 0.01, "an arrow key orbited the camera while walking");
  const walls = await page.evaluate(() => {
    const A = window.OfficeAvatar, o = window.__office, f = o.floor, av = A.create(o);
    const walk = (x, z, vx, vz) => {
      Object.assign(av, {x, z});
      for (let i = 0; i < 200; i++) A.move(av, o, vx, vz, 0.1);
      return {x: av.x, z: av.z};
    };
    const desk = o.agents.get("demo-lead-a").desk;
    return {west: walk(f.doorX, f.zS - 1.6, -1, 0).x - f.x0, east: f.x1 - walk(f.doorX, f.zS - 1.6, 1, 0).x,
      glass: walk(f.ox0 + 1, f.oz1 + 1, 0, -1).z - f.oz1, door: walk(f.doorX - 0.2, f.oz1 + 1, 0, -1).z - f.oz1,
      // From just north of a lead desk, walking south into it.
      desk: desk.z - walk(desk.x, desk.z - 0.9, 0, 1).z};
  });
  console.log("walls:", JSON.stringify(walls));
  check(walls.west > 0.2 && walls.east > 0.2, "the avatar left the floor");
  check(walls.glass > 0.2, "the avatar walked through the owner's glass wall");
  check(walls.door < -1, "the avatar could not walk in through the owner's door");
  check(walls.desk > 0.55, "the avatar walked into a desk");
  await page.evaluate(() => {
    const o = window.__office, desk = o.agents.get("demo-lead-a").desk;
    Object.assign(window.__page.walkabout.avatar, {x: desk.x - 1.25, z: desk.z});
  });
  await page.waitForFunction(() => window.__page.walkabout.near === "demo-lead-a", null, {timeout: 400000});
  const card = await page.locator(".of-near").textContent();
  console.log("near card:", card);
  check(card.includes("Wren") && card.includes("busy"), "the card does not describe the desk nearby");
  await page.keyboard.press("Escape");
  check(!(await page.evaluate(() => window.__page.walkabout.active)), "Escape did not leave walk mode");
  check(await page.locator(".of-near").isHidden(), "the card stayed after leaving");
  await page.waitForFunction((c) => ["yaw", "pitch", "dist", "tx", "tz"].every((k) =>
    Math.abs(window.__page.kit.cam[k] - c[k]) < 0.01), before, {timeout: 400000});
}

// By a desk on a phone, the waiting sessions are off the top of the screen:
// their pinned labels, like every other, stay out from under the card.
async function checkCardClear(page) {
  await page.evaluate(() => {
    const o = window.__office, desk = o.agents.get("demo-lead-a").desk;
    for (let i = 0; i < 80; i++) o.step(o.lastT + 0.1);
    Object.assign(window.__page.walkabout.avatar, {x: desk.x - 1.25, z: desk.z});
  });
  await page.waitForFunction(() => window.__page.walkabout.near === "demo-lead-a", null, {timeout: 400000});
  await page.waitForTimeout(6000);  // the camera follows, the labels settle
  const under = await page.evaluate(() => {
    const c = document.querySelector(".of-near").getBoundingClientRect();
    return [...document.querySelectorAll(".av-label")].filter((el) => {
      const r = el.getBoundingClientRect(), s = getComputedStyle(el);
      return r.width && s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0 &&
        r.left < c.right - 1 && r.right > c.left + 1 && r.top < c.bottom - 1 && r.bottom > c.top + 1;
    }).map((el) => el.textContent);
  });
  check(under.length === 0, "labels under the card: " + under.join(", "));
  check((await page.locator(".av-label.waiting:visible").count()) === 2, "a needs-you label is missing while walking");
}

// On a phone the thumb stick walks the avatar, and letting go stops it.
async function checkStick(browser, base) {
  const {ctx, page, errors} = await h.open(browser, base + "/?fixture=1&night=0&quality=0",
    {ready: READY, viewport: {width: 390, height: 844}, mobile: true});
  await page.locator(".of-toggle").tap();
  const box = await page.locator(".of-stick").boundingBox();
  check(box, "no thumb stick on a phone");
  const z = () => page.evaluate(() => window.__page.walkabout.avatar.z);
  const start = await z(), x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 45, {steps: 4});
  await page.waitForFunction((from) => window.__page.walkabout.avatar.z < from - 0.5, start, {timeout: 400000});
  await page.mouse.up();
  await page.waitForTimeout(500);
  const stopped = await z();
  await page.waitForTimeout(700);
  check(Math.abs((await z()) - stopped) < 0.01, "the avatar kept walking after the stick was let go");
  console.log("stick walked:", (start - stopped).toFixed(2));
  await checkCardClear(page);
  h.assertNoErrors(errors);
  await ctx.close();
}

async function checkUnreachable(page) {
  await page.route("**/api/agents*", (route) => route.fulfill({status: 503, body: "down"}));
  await page.evaluate(async () => { await window.__page.pollOnce(); await window.__page.pollOnce(); });
  const banner = await page.evaluate(() => !document.querySelector(".av-banner").hidden && document.querySelector(".av-banner").textContent);
  console.log("banner:", banner);
  check(banner && banner.includes("HTTP 503"), "no unreachable banner after failed polls");
}

h.run("smoke", {repo: REPO, port: PORT}, async ({server, browser}) => {
  const {page, errors} = await h.open(browser, server.base + "/?fixture=1&night=0&quality=1", {ready: READY});
  await h.stillAnimations(page);
  await page.waitForFunction(() => window.__page.kit.stats().frames > 3, null, {timeout: 400000});
  await page.evaluate(() => window.__page.stopPolling());
  const info = await checkScene(page);
  await checkWaitingChip(page, info.waiting);
  await checkTapAtDoor(page);
  await checkFollowers(page);
  await checkTextOnly(page);
  await checkEmptyState(page);
  await checkWalkabout(page);
  await page.evaluate(() => window.__page.select(null));
  await page.mouse.move(2, 400);  // no hover outline in the saved frame
  await page.waitForTimeout(300);
  const png = await h.shot(page, path.join(REPO, "docs/media/screenshot.png"));
  console.log("distinct colours:", await h.assertNotFlat(page, png));
  h.assertNoErrors(errors);
  await checkStick(browser, server.base);
  await checkUnreachable(page);  // last: the failed fetches log console errors of their own
});
