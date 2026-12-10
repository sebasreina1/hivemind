// E2E in real Chrome: 3 players (separate persistent profiles = separate users, like incognito)
// + optional presenter window. Checks join, presence, round, buzz, embed, arena, awards,
// sync/meld, cursors, emoji keys, countdown, mute, presenter, phone width.
//
// Usage:  node scripts/e2e-browser.mjs [baseUrl]   (default http://localhost:3000/)
// Needs:  npm i playwright-core (anywhere on NODE_PATH) and Google Chrome installed.
// Profiles live in $HM_PROFILES (default /tmp/hm-profiles) and are REUSED between runs, so the
// anonymous session survives and we don't burn Supabase's 30 sign-ups/hour/IP.
// Creates rounds with prompt prefix "E2E:" — clean up as printed at the end.
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://localhost:3000/";
const PROFILES = process.env.HM_PROFILES || "/tmp/hm-profiles";
const SHOTS = process.env.HM_SHOTS || "/tmp/hm-shots";
const HEADLESS = process.env.HEADED ? false : true;
const results = [];
const check = (name, ok, info = "") => { results.push({ name, ok: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  — " + info : ""}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function player(name, { viewport = { width: 1280, height: 800 }, query = "" } = {}) {
  const ctx = await chromium.launchPersistentContext(`${PROFILES}/${name}`, {
    channel: "chrome", headless: HEADLESS, viewport,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().endsWith("/favicon.ico") && !(r.status() === 429 && r.url().includes("/auth/v1/signup"))) page.errors.push(`${r.status()} ${r.url()}`); });
  await page.goto(BASE + query, { waitUntil: "domcontentloaded" });
  return { name, ctx, page };
}

async function join(p, name) {
  const { page } = p;
  await page.waitForSelector("#name");
  // Supabase refills ~1 anonymous sign-up per 2 min per IP: on a rate limit, wait and retry.
  for (let attempt = 0; attempt < 6; attempt++) {
    if (!(await page.locator("#join").isVisible())) break;
    await page.fill("#name", name);
    await page.click("#join-form button, #join-form [type=submit]");
    await page.waitForSelector("#app:not([hidden])", { timeout: 15000 }).catch(() => {});
    const st = (await page.textContent("#join-status")) || "";
    if (!/rate limit/i.test(st)) break;
    console.log(`  ${name}: sign-up rate limited, retrying in 130 s…`);
    await sleep(130000);
  }
  const ok = await page.locator("#app").isVisible();
  check(`${name}: joins the hive`, ok, ok ? "" : await page.textContent("#join-status"));
  return ok;
}

const bubbles = (page) => page.$$eval("#arena .bubble", (els) => els.map((b) => ({
  who: b.querySelector(".who")?.textContent, txt: b.querySelector(".txt")?.textContent,
  pending: b.classList.contains("pending"), king: b.classList.contains("king"), weird: b.classList.contains("weird"),
  left: parseFloat(b.style.left), top: parseFloat(b.style.top), title: b.title,
})));

(async () => {
  const P = [await player("Ana"), await player("Bo"), await player("Cy", { viewport: { width: 390, height: 844 } })];
  const names = ["Ana", "Bo", "Cy"];
  for (let i = 0; i < 3; i++) if (!(await join(P[i], names[i]))) { console.log("Join failed — stopping."); return finish(P); }

  // presence
  // presence (other real players may be online too, so look for our 3 names)
  const seesAll = async (pg) => { const t = await pg.$$eval("#players li", (l) => l.map((x) => x.textContent)); return names.every((n) => t.some((x) => x.startsWith(n))); };
  let pres = [];
  for (let k = 0; k < 20; k++) { pres = await Promise.all(P.map((p) => seesAll(p.page))); if (pres.every(Boolean)) break; await sleep(500); }
  check("Presence: every window lists Ana, Bo and Cy", pres.every(Boolean), pres.join("/"));

  // new round, custom prompt so we can tag/clean it
  const prompt = "E2E: What do dogs dream about?";
  P[0].page.once("dialog", (d) => d.accept(prompt));
  await P[0].page.click("#custom-round");
  const roundStart = Date.now();
  await sleep(2500);
  const prompts = await Promise.all(P.map((p) => p.page.textContent("#prompt")));
  check("New round reaches every window (Realtime INSERT)", prompts.every((t) => t.includes("dogs dream")), prompts.map((t) => t.slice(0, 40)).join(" | "));

  // countdown visible in all windows
  const cd = await Promise.all(P.map((p) => p.page.textContent("#countdown").catch(() => "")));
  check("30 s countdown shows in every window", cd.every((t) => /\d/.test(t)), cd.join(" | "));

  // buzz three answers (two similar, one weird)
  const texts = ["chasing squirrels in the park", "chasing cats and squirrels", "quantum tax returns"];
  const t0 = Date.now();
  for (let i = 0; i < 3; i++) { await P[i].page.fill("#answer", texts[i]); await P[i].page.press("#answer", "Enter"); }
  // wait until no pending bubbles in all windows
  let settled = false;
  for (let k = 0; k < 40 && !settled; k++) {
    await sleep(500);
    const all = await Promise.all(P.map((p) => bubbles(p.page)));
    settled = all.every((bs) => bs.length === 3 && bs.every((b) => !b.pending));
  }
  check("3 answers embedded and placed in every window", settled, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const bs = await bubbles(P[0].page);
  const dist = (b) => Math.hypot(b.left - 50, b.top - 50);
  const king = bs.find((b) => b.king), weird = bs.find((b) => b.weird);
  check("👑 and 👽 assigned with 3 answers", king && weird, `👑 ${king?.who}: ${king?.title} · 👽 ${weird?.who}: ${weird?.title}`);
  check("Weird answer is the 👽 (quantum tax returns)", weird?.txt === texts[2]);
  check("👑 sits closer to the center than 👽", king && weird && dist(king) < dist(weird), `${dist(king || {}).toFixed(1)} vs ${dist(weird || {}).toFixed(1)}`);
  const awards = await P[1].page.textContent("#awards");
  check("Awards panel shows both awards", awards.includes("👑") && awards.includes("👽"), awards.replace(/\s+/g, " ").slice(0, 120));
  const sync = await P[0].page.textContent("#sync-num");
  check("Sync % shown", /\d+%/.test(sync), sync);
  const status = await P[0].page.textContent("#status");
  check("Buzz status message", /Buzzed|Reading/.test(status), status);
  const dup = await P[0].page.locator("#answer").isDisabled();
  check("Composer locked after buzzing (one answer per round)", dup);
  await P[0].page.screenshot({ path: `${SHOTS}/desktop-results.png` });
  await P[2].page.screenshot({ path: `${SHOTS}/phone-results.png` });

  // cursors: Ana moves, Bo sees cur-<id>
  for (let i = 0; i < 6; i++) { await P[0].page.mouse.move(200 + i * 40, 300 + i * 10); await sleep(120); }
  await sleep(800);
  check("Live cursor of another player appears", await P[1].page.$$eval(".cursor", (c) => c.length) > 0);

  // emoji key 1 from Ana → flying emoji in Bo
  await P[0].page.click("#arena-wrap", { position: { x: 5, y: 5 } }).catch(() => {});
  await P[0].page.keyboard.press("1");
  await sleep(500);
  check("Emoji key 1 bursts emoji in another window", await P[1].page.$$eval(".fly", (f) => f.length) > 0);

  // mute toggle
  const m0 = await P[0].page.textContent("#mute");
  await P[0].page.keyboard.press("m");
  const m1 = await P[0].page.textContent("#mute");
  check("M toggles mute button", m0 !== m1, `${m0} → ${m1}`);

  // phone: no horizontal overflow, composer visible, drawer
  const ph = P[2].page;
  const overflow = await ph.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  check("Phone 390px: no horizontal scroll", !overflow);
  check("Phone: composer visible", await ph.locator("#composer").isVisible());
  await ph.click("#hive-toggle").catch(() => {});
  await sleep(400);
  check("Phone: hive drawer opens", await ph.evaluate(() => document.body.classList.contains("hive-open")));
  await ph.screenshot({ path: `${SHOTS}/phone-drawer.png` });

  // countdown end: wait for times-up (30 s from round start)
  await sleep(Math.max(0, 32000 - (Date.now() - roundStart)));
  const stillOurs = (await P[1].page.textContent("#prompt")).includes("dogs dream");
  if (!stillOurs) check("Countdown reaches time's up", true, "SKIPPED: someone else started a new round meanwhile");
  else check("Countdown reaches time's up (synced, in another window)", await P[1].page.evaluate(() => document.body.classList.contains("times-up")));

  // presenter (needs one more anonymous sign-up the first time)
  if (!process.env.NO_PRESENTER) {
    const pr = await player("Presenter", { viewport: { width: 1920, height: 1080 }, query: "?present=1" });
    await sleep(6000);
    const inApp = await pr.page.locator("#app").isVisible();
    check("Presenter auto-joins and shows the app", inApp, inApp ? "" : await pr.page.textContent("#join-status"));
    check("Presenter mode class", await pr.page.evaluate(() => document.body.classList.contains("present")));
    const qrImg = await pr.page.$$eval("img", (im) => im.filter((i) => i.src.includes("qr")).map((i) => decodeURIComponent(i.src)));
    check("Presenter QR points to the page without ?present", qrImg.length && !qrImg[0].includes("present=1"), qrImg[0]?.split("data=")[1]);
    const list = await P[0].page.$$eval("#players li", (l) => l.map((x) => x.textContent));
    check("Presenter is not listed as a player", !list.some((t) => t.includes("Big Screen")), list.join(", "));
    await pr.page.screenshot({ path: `${SHOTS}/presenter.png` });
    P.push(pr);
  }
  finish(P);
})().catch((e) => { console.error(e); process.exit(1); });

async function finish(P) {
  for (const p of P) if (p.page.errors.length) check(`${p.name}: no console errors`, false, p.page.errors.slice(0, 3).join(" | "));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${SHOTS}`);
  console.log(`Clean up: npx supabase db query --remote --yes "delete from public.rounds where prompt like 'E2E:%'"`);
  for (const p of P) await p.ctx.close();
  process.exit(failed ? 1 : 0);
}
