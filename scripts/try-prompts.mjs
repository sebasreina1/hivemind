// Plays real rounds with 3 players to find prompts that give funny 👑/👽 results, and checks the
// meld (sync ≥ 80 %). Reuses the profiles from e2e-browser.mjs (no new anonymous sign-ups).
// Usage: node scripts/try-prompts.mjs [baseUrl]   — prompts are prefixed "E2E:" for cleanup.
import { chromium } from "playwright-core";

const BASE = process.argv[2] || "https://sebasreina1.github.io/hivemind/";
const PROFILES = process.env.HM_PROFILES || "/tmp/hm-profiles";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ROUNDS = [
  ["What the moon smells like", ["cheese", "old stinky cheese", "burnt gunpowder"]],
  ["What raccoons are secretly planning", ["stealing all the trash", "a huge trash heist", "forming a labor union"]],
  ["The worst possible superpower", ["talking to fish", "talking only to pigeons", "your phone is always at 2% battery"]],
  ["A terrible name for a boat", ["Titanic 2", "Titanic II: the sequel", "Kevin"]],
  ["What's inside a cloud?", ["water", "water vapor", "tiny water droplets"]],   // expected to meld
];

const open = async (n) => {
  const ctx = await chromium.launchPersistentContext(`${PROFILES}/${n}`, { channel: "chrome", headless: true, viewport: { width: 1280, height: 800 } });
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(BASE);
  await page.waitForSelector("#name");
  if (await page.locator("#join").isVisible()) { await page.fill("#name", n); await page.click("#join-form button"); }
  await page.waitForSelector("#app:not([hidden])", { timeout: 15000 });
  await page.evaluate(() => { window.__meld = false; new MutationObserver(() => { if (document.body.classList.contains("meld")) window.__meld = true; }).observe(document.body, { attributes: true }); });
  return { n, ctx, page };
};

const W = [await open("Ana"), await open("Bo"), await open("Cy")];
const out = [];
for (const [prompt, texts] of ROUNDS) {
  await W[0].page.evaluate(() => (window.__meld = false));
  let made = false;
  for (let attempt = 0; attempt < 5 && !made; attempt++) {
    W[0].page.once("dialog", (d) => d.accept("E2E: " + prompt));
    await W[0].page.click("#custom-round");
    made = await W[0].page.waitForFunction((p) => document.querySelector("#prompt").textContent.includes(p), prompt, { timeout: 8000 }).then(() => true, () => false);
    if (!made) { console.log(`  round refused: "${await W[0].page.textContent("#status")}" — retrying in 25 s`); await sleep(25000); }
  }
  if (!made) { console.log(`SKIP ${prompt}`); continue; }
  for (let i = 0; i < 3; i++) {
    await W[i].page.waitForFunction((p) => document.querySelector("#prompt").textContent.includes(p), prompt, { timeout: 10000 });
    await W[i].page.fill("#answer", texts[i]); await W[i].page.press("#answer", "Enter");
  }
  await W[0].page.waitForFunction(() => { const b = [...document.querySelectorAll("#arena .bubble")]; return b.length === 3 && b.every((x) => !x.classList.contains("pending")); }, null, { timeout: 30000 }).catch(() => {});
  await sleep(1500);
  const r = await W[0].page.evaluate(() => ({
    bubbles: [...document.querySelectorAll("#arena .bubble")].map((b) => `${b.querySelector(".tag").textContent || "·"} ${b.querySelector(".txt").textContent} (${b.title})`),
    sync: document.querySelector("#sync-num").textContent, meld: window.__meld,
  }));
  out.push({ prompt, ...r });
  console.log(`\n${prompt}  — sync ${r.sync}${r.meld ? "  MELD ✅" : ""}\n  ` + r.bubbles.join("\n  "));
  await sleep(21000);   // server allows 3 rounds/min per player
}
for (const w of W) await w.ctx.close();
console.log(`\nClean up: npx supabase db query --remote --yes "delete from public.rounds where prompt like 'E2E:%'"`);
