// FAKER in real Chrome: host (projector 1920) + 3 players (2 desktop, 1 phone 390) in separate
// persistent profiles (= separate anonymous users, like incognito). Plays a full round + starts round 2.
// Usage: node scripts/e2e-faker.mjs [baseUrl]   (default http://localhost:3000/)
//        SOLO=1 node scripts/e2e-faker.mjs [baseUrl]   → 1 human + AI players (FAKER v2)
//        SOLO=1 SCREENS=docs/screens …   → also saves every screen at 1920×1080 and 390×844 there (JPEG);
//        then `python3 scripts/screens-index.py` rebuilds docs/screens/index.html
// Needs playwright-core + Google Chrome. Profiles in $HM_PROFILES are reused (no new sign-ups after run 1).
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "http://localhost:3000/";
const PROFILES = process.env.HM_PROFILES || "/tmp/hm-profiles";
const SHOTS = process.env.HM_SHOTS || "/tmp/fk-shots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, info = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info ? "  — " + info : ""}`); };
// innocent clue for every word in the bank (related, but not the word itself)
const CLUES = { camel: "hump", elephant: "trunk", giraffe: "neck", kangaroo: "pouch", octopus: "tentacles", owl: "hoot", penguin: "tuxedo", rabbit: "carrot", shark: "fin", snake: "hiss",
  banana: "peel", cheese: "cheddar", chocolate: "cocoa", donut: "glazed", pancake: "syrup", pizza: "pepperoni", popcorn: "cinema", soup: "spoon", sushi: "wasabi", taco: "tortilla",
  astronaut: "rocket", chef: "kitchen", dentist: "teeth", detective: "clues", farmer: "tractor", firefighter: "hose", lifeguard: "whistle", pilot: "cockpit", plumber: "pipes", teacher: "classroom",
  backpack: "straps", balloon: "helium", candle: "wax", ladder: "rungs", mirror: "reflection", pillow: "feathers", scissors: "cut", telescope: "stars", toothbrush: "bristles", umbrella: "rain",
  airport: "runway", beach: "sand", castle: "moat", desert: "dunes", hospital: "nurse", jungle: "vines", library: "books", museum: "exhibit", supermarket: "checkout", volcano: "lava",
  basketball: "hoop", bowling: "pins", boxing: "gloves", golf: "putt", karate: "dojo", skiing: "slopes", soccer: "goal", surfing: "waves", swimming: "pool", tennis: "racket" };

async function open(name, query, viewport = { width: 1280, height: 800 }) {
  const ctx = await chromium.launchPersistentContext(`${PROFILES}/${name}`, { channel: "chrome", headless: !process.env.HEADED, viewport });
  const page = ctx.pages()[0] || (await ctx.newPage());
  page.errs = [];
  page.on("pageerror", (e) => page.errs.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("favicon") && !(r.status() === 400 && r.url().includes("/rest/v1/clues"))) page.errs.push(`${r.status()} ${r.url().slice(0, 90)}`); });
  await page.goto(BASE + query);
  return { name, ctx, page };
}
const text = (pg, sel) => pg.locator(sel).first().textContent({ timeout: 2000 }).catch(() => null);

const SCREENS = process.env.SCREENS;
const SIZES = [["desktop", { width: 1920, height: 1080 }], ["phone", { width: 390, height: 844 }]];
async function screen(page, name, restore) {
  if (!SCREENS) return;
  for (const [tag, vp] of SIZES) { await page.setViewportSize(vp); await sleep(400); await page.screenshot({ path: `${SCREENS}/${name}-${tag}.jpg`, type: "jpeg", quality: 70 }); }
  await page.setViewportSize(restore);
}

async function solo() {
  const HOSTVP = { width: 1920, height: 1080 }, PHONEVP = { width: 390, height: 844 };
  const land = await open("Ana", "", PHONEVP);
  await land.page.waitForSelector(".landing", { timeout: 15000 }).catch(() => {});
  await screen(land.page, "00-landing", PHONEVP);
  await land.ctx.close();
  const host = await open("Host", "?host", HOSTVP);
  await host.page.waitForSelector(".pin", { timeout: 20000 }).catch(() => {});
  const pin = (await text(host.page, ".pin"))?.trim();
  check("solo: host creates a game", /^[A-Z]{4}$/.test(pin || ""), pin);
  if (!pin) return finish([host]);
  await screen(host.page, "01-host-lobby-empty", HOSTVP);
  const ana = await open("Ana", `?pin=${pin}`, PHONEVP);
  await ana.page.waitForSelector("#p-name", { timeout: 15000 });
  await screen(ana.page, "02-phone-join", PHONEVP);
  await ana.page.fill("#p-name", "Ana");
  await ana.page.click("form.join button[type=submit]");
  check("solo: Ana joins", await ana.page.waitForSelector("section.waiting", { timeout: 15000 }).then(() => true, () => false));
  await screen(ana.page, "03-phone-waiting", PHONEVP);
  // host: start must be enabled with 1 human; add one bot by hand, the rest is auto-filled
  await host.page.waitForFunction(() => document.querySelectorAll(".lobby-panel .chip").length >= 1, null, { timeout: 10000 }).catch(() => {});
  const startBtn = host.page.locator("button", { hasText: /Start/ }).first();
  check("solo: Start is enabled with 1 human", await startBtn.isEnabled().catch(() => false), await startBtn.textContent().catch(() => ""));
  await host.page.click("text=+ AI player");
  await host.page.waitForFunction(() => document.querySelectorAll(".lobby-panel .chip").length >= 2, null, { timeout: 10000 }).catch(() => {});
  const chips = await host.page.$$eval(".lobby-panel .chip", (c) => c.map((x) => x.textContent));
  check("solo: '+ AI player' adds a 🤖 chip", chips.some((c) => c.includes("🤖")), chips.join(", "));
  await screen(host.page, "04-host-lobby-bots", HOSTVP);
  await startBtn.click();
  const got = { innocent: false, faker: false };
  for (let round = 1; round <= 5 && !(got.innocent && got.faker); round++) {
    if (round > 1) await host.page.click("text=Next round");
    const ok = await ana.page.waitForSelector(".role-card", { timeout: 15000 }).then(() => true, () => false);
    if (!ok) { check(`solo r${round}: Ana gets a role`, false); break; }
    await sleep(300);
    const faker = await ana.page.locator(".role-card.faker-card").count() > 0;
    const word = faker ? null : (await text(ana.page, ".role-card .word"))?.trim();
    const hostPlayers = await host.page.$$eval(".phase-clue .chip", (c) => c.length).catch(() => 0);
    if (round === 1) check("solo: round starts with 3 players (bots fill in)", hostPlayers === 3, `${hostPlayers} chips on host`);
    const key = faker ? "faker" : "innocent";
    if (!got[key]) { await screen(ana.page, `05-phone-role-${key}`, PHONEVP); if (round === 1) await screen(host.page, "05-host-clue", HOSTVP); }
    await ana.page.fill("#p-clue", faker ? "spreadsheet" : (CLUES[word?.toLowerCase()] || "thing"));
    await ana.page.click("form.clue-form button[type=submit]");
    if (!got[key]) { await sleep(800); await screen(ana.page, `06-phone-clue-sent-${key}`, PHONEVP); }
    const voteOk = await host.page.waitForSelector(".phase-vote", { timeout: 30000 }).then(() => true, () => false);
    check(`solo r${round}: bots clue → host goes to VOTE by itself`, voteOk);
    const cards = await host.page.$$eval(".clue-card", (c) => c.length).catch(() => 0);
    check(`solo r${round}: 3 clues on the host (Ana + 2 bots)`, cards === 3, `${cards}`);
    await ana.page.waitForSelector(".vote-btn", { timeout: 15000 }).catch(() => {});
    const btns = await ana.page.$$eval(".vote-btn", (b) => b.map((x) => x.textContent));
    check(`solo r${round}: Ana can vote for the bots`, btns.length === 2 && btns.every((b) => b.includes("🤖")), btns.join(" | "));
    if (!got[key]) { await screen(host.page, `07-host-vote${round > 1 ? "-" + key : ""}`, HOSTVP); await screen(ana.page, `07-phone-vote-${key}`, PHONEVP); }
    await ana.page.locator(".vote-btn").first().click();
    const rev = await host.page.waitForSelector(".phase-reveal", { timeout: 15000 }).then(() => true, () => false);
    check(`solo r${round}: Ana's vote → host reveals by itself (bots vote inside reveal)`, rev);
    await sleep(2500);
    const fk = (await text(host.page, ".faker-name"))?.trim();
    check(`solo r${round}: reveal names the faker (${faker ? "Ana" : "a 🤖"})`, faker ? fk === "Ana" : fk?.includes("🤖"), fk);
    if (!got[key]) { await screen(host.page, `08-host-reveal-${key}`, HOSTVP); await screen(ana.page, `08-phone-result-${key}`, PHONEVP); }
    got[key] = true;
  }
  check("solo: saw Ana as innocent and as faker", got.innocent && got.faker, JSON.stringify(got));
  finish([host, ana]);
}

(async () => {
  if (process.env.SOLO) return solo();
  const host = await open("Host", "?host", { width: 1920, height: 1080 });
  await host.page.waitForSelector(".pin", { timeout: 20000 }).catch(() => {});
  const pin = (await text(host.page, ".pin"))?.trim();
  check("Host creates a game and shows the PIN", /^[A-Z]{4}$/.test(pin || ""), pin || (await text(host.page, "#screen")));
  if (!pin) return finish([host]);
  const qr = await host.page.locator(".qr img, .qr canvas, .qr svg").count();
  check("Host lobby shows a QR", qr > 0);
  const pinBox = await host.page.locator(".pin").boundingBox();
  check("#8 lobby PIN fully visible at 1920×1080", pinBox && pinBox.y + pinBox.height <= 1080, pinBox ? `bottom ${Math.round(pinBox.y + pinBox.height)} px` : "");
  await host.page.screenshot({ path: `${SHOTS}/1-host-lobby.png` });

  const P = [await open("Ana", `?pin=${pin}`), await open("Bo", `?pin=${pin}`), await open("Cy", `?pin=${pin}`, { width: 390, height: 844 })];
  for (const p of P) {
    await p.page.waitForSelector("#p-name", { timeout: 15000 });
    await p.page.fill("#p-name", p.name);
    await p.page.click("form.join button[type=submit]");
    const ok = await p.page.waitForSelector("section.waiting", { timeout: 15000 }).then(() => true, () => false);
    check(`${p.name} joins from the QR link (PIN prefilled)`, ok, ok ? "" : await text(p.page, ".error"));
  }
  await host.page.waitForFunction(() => document.querySelectorAll(".lobby-panel .chip").length >= 3, null, { timeout: 10000 }).catch(() => {});
  check("Host lobby lists the 3 players live", (await host.page.locator(".lobby-panel .chip").count()) === 3, await text(host.page, ".count"));
  await P[2].page.screenshot({ path: `${SHOTS}/2-phone-lobby.png` });

  // ---- round 1: clue ----
  await host.page.click("text=Start game");
  const roles = [];
  for (const p of P) {
    await p.page.waitForSelector(".role-card", { timeout: 15000 }).catch(() => {});
    const faker = await p.page.locator(".role-card.faker-card").count() > 0;
    roles.push({ p, faker, word: faker ? null : (await text(p.page, ".role-card .word"))?.trim(), cat: await text(p.page, ".role-card .category") });
  }
  console.log("     roles:", roles.map((r) => `${r.p.name}=${r.faker ? "FAKER" : r.word}`).join(", "), "· category", roles[0].cat);
  check("Every phone gets a role screen", roles.every((r) => r.faker || r.word));
  check("Exactly one FAKER", roles.filter((r) => r.faker).length === 1);
  const word = roles.find((r) => !r.faker)?.word;
  check("Innocents share the word; faker sees only the category", roles.filter((r) => !r.faker).every((r) => r.word === word) && roles.every((r) => r.cat));
  check("Host shows clue phase + timer", (await host.page.locator(".phase-clue .timer").count()) > 0, await text(host.page, ".timer"));
  check("Phone shows the timer", /\d+/.test((await text(P[0].page, ".p-timer")) || ""), await text(P[0].page, ".p-timer"));
  const fakerShot = roles.find((r) => r.faker).p.page;
  await fakerShot.screenshot({ path: `${SHOTS}/3-faker-phone.png` });
  await P[2].page.screenshot({ path: `${SHOTS}/3-phone-clue.png` });
  await host.page.screenshot({ path: `${SHOTS}/3-host-clue.png` });

  // #6: an innocent types the secret word → the phone must show an error and keep the input
  const inn0 = roles.find((r) => !r.faker);
  await inn0.p.page.fill("#p-clue", word);
  await inn0.p.page.click("form.clue-form button[type=submit]");
  await sleep(3000);
  const err6 = await text(inn0.p.page, ".error");
  const stillInput = await inn0.p.page.locator("#p-clue").count();
  check("#6 phone rejects the secret word as a clue and lets you retry", !!err6 && stillInput > 0, err6 || "accepted");
  await inn0.p.page.screenshot({ path: `${SHOTS}/3-phone-secret-word.png` });

  const t0 = Date.now();
  for (const r of roles) {
    if (!(await r.p.page.locator("#p-clue").count())) continue;   // already locked in (#6 not fixed)
    await r.p.page.fill("#p-clue", r.faker ? "spreadsheet" : (CLUES[word?.toLowerCase()] || "thing"));
    await r.p.page.click("form.clue-form button[type=submit]");
  }
  const toVote = await host.page.waitForSelector(".phase-vote", { timeout: 30000 }).then(() => true, () => false);
  check("All clues in → host advances to VOTE by itself", toVote, `${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (!toVote) { await host.page.click("text=Skip to vote").catch(() => {}); await host.page.waitForSelector(".phase-vote", { timeout: 10000 }).catch(() => {}); }
  const cards = await host.page.$$eval(".clue-card .clue-word", (e) => e.map((x) => x.textContent));
  check("Host shows all 3 clues", cards.length === 3, cards.join(", "));
  await host.page.screenshot({ path: `${SHOTS}/4-host-vote.png` });

  // ---- vote ----
  const fakerName = roles.find((r) => r.faker).p.name;
  for (const r of roles) {
    await r.p.page.waitForSelector(".vote-btn", { timeout: 15000 }).catch(() => {});
    const target = r.faker ? roles.find((x) => !x.faker).p.name : fakerName;
    await r.p.page.locator(".vote-btn", { hasText: target }).first().click().catch((e) => console.log("     vote click failed:", e.message));
  }
  await P[2].page.screenshot({ path: `${SHOTS}/5-phone-vote.png` });
  const t1 = Date.now();
  const toReveal = await host.page.waitForSelector(".phase-reveal .faker-name", { timeout: 40000 }).then(() => true, () => false);
  check("All votes in → host reveals by itself", toReveal && Date.now() - t1 < 10000, `${((Date.now() - t1) / 1000).toFixed(1)} s`);

  // ---- reveal ----
  check("Reveal unmasks the right faker", (await text(host.page, ".faker-name"))?.trim() === fakerName, await text(host.page, ".faker-name"));
  check("Stamp says CAUGHT!", (await text(host.page, ".stamp"))?.includes("CAUGHT"), await text(host.page, ".stamp"));
  check("AI detective accuses the faker", (await text(host.page, ".ai-name"))?.trim() === fakerName, await text(host.page, ".ai-name"));
  check("Word shown on reveal", (await text(host.page, ".phase-reveal .word"))?.includes(word), await text(host.page, ".phase-reveal .word"));
  const bars = await host.page.$$eval(".sim-list li", (l) => l.map((x) => `${x.querySelector(".sim-name").textContent} ${x.style.getPropertyValue("--w")}`));
  console.log("     similarity bars:", bars.join(" | "));
  const widths = bars.map((b) => parseInt(b.split(" ").pop()));
  check("#7 similarity bars are visibly different (spread ≥ 20 points)", Math.max(...widths) - Math.min(...widths) >= 20, widths.join("/"));
  const drawn = await host.page.$$eval(".sim-list .sim-bar", (b) => b.map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  check("#7 bars are actually visible (width and height > 0)", drawn.length === 3 && drawn.every(([w, h]) => w > 0 && h >= 4), drawn.map(([w, h]) => `${w}×${h}`).join(" / ") + " px");
  const podY = await host.page.$eval(".podium-box", (e) => e.getBoundingClientRect().top).catch(() => 9999);
  check("#8 podium starts above the fold at 1080p", podY < 1080 - 200, Math.round(podY) + " px");
  check("#7 AI suspect row is highlighted", (await text(host.page, ".sim-list li.suspect .sim-name"))?.startsWith(fakerName), await text(host.page, ".sim-list li.suspect .sim-name"));
  // #8: reveal names are big; lobby fits on 1080p was checked at the start
  const fs = await host.page.$eval(".faker-name", (e) => parseFloat(getComputedStyle(e).fontSize)).catch(() => 0);
  check("#8 faker name is big on the projector (≥ 48 px)", fs >= 48, fs + " px");
  check("Podium/scores shown", (await host.page.locator(".podium-box *").count()) > 0);
  await sleep(1500);
  await host.page.screenshot({ path: `${SHOTS}/6-host-reveal.png` });
  for (const r of roles) {
    const hl = await r.p.page.waitForSelector("section.result .stamp", { timeout: 10000 }).then((e) => e.textContent(), () => null);
    const d = (await text(r.p.page, "section.result .delta"))?.trim();
    check(`${r.p.name} result: ${r.faker ? "Busted, +0" : "Faker caught, +100"}`, r.faker ? /BUSTED/i.test(hl) && d === "+0" : /CAUGHT/i.test(hl) && d === "+100", `${hl} ${d}`);
  }
  await P[2].page.screenshot({ path: `${SHOTS}/6-phone-result.png` });

  // ---- next round ----
  await host.page.click("text=Next round");
  const r2 = await P[0].page.waitForSelector(".role-card", { timeout: 15000 }).then(() => true, () => false);
  check("Next round starts on the phones", r2, await text(host.page, ".round"));

  // ---- phone layout ----
  const overflow = await P[2].page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  check("Phone 390 px: no horizontal scroll", !overflow);
  const hdr = await P[2].page.$$eval(".p-top > *", (e) => e.map((x) => x.getBoundingClientRect()).map((r) => [r.left, r.right]));
  const gaps = hdr.slice(1).map((r, i) => r[0] - hdr[i][1]);
  check("#8 phone header items are spaced", gaps.length && gaps.every((g) => g >= 4), gaps.map(Math.round).join("/") + " px");
  finish([host, ...P]);
})().catch((e) => { console.error(e); process.exit(1); });

async function finish(W) {
  for (const w of W) if (w.page.errs.length) check(`${w.name}: no errors`, false, [...new Set(w.page.errs)].slice(0, 3).join(" | "));
  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed. Screenshots: ${SHOTS}`);
  for (const w of W) await w.ctx.close();
  process.exit(failed ? 1 : 0);
}
