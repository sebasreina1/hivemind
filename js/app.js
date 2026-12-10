// FAKER router.
//   ?solo  → one person, one device, vs AI suspects (solo.js)
//   ?host  → party mode: big screen with QR + PIN (host.js)
//   ?pin=  → party mode: phone controller (player.js)
//   (none) → home page with a looping demo table that teaches the game without reading
import { ensureSession, h } from "./api.js";

const root = document.getElementById("screen");
const params = new URLSearchParams(location.search);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// demo rounds: three innocents give clues for the word, the faker only knows the category
const DEMOS = [
  { word: "penguin", cat: "animals", clues: [["Ana", "tuxedo"], ["Bo", "ice"], ["Max", "fluffy"], ["Kai", "waddle"]], faker: 2 },
  { word: "pizza", cat: "food", clues: [["Lu", "slice"], ["Max", "spicy"], ["Zoe", "cheese"], ["Ana", "oven"]], faker: 1 },
  { word: "dentist", cat: "jobs", clues: [["Kai", "drill"], ["Zoe", "smile"], ["Bo", "office"], ["Lu", "floss"]], faker: 2 },
];
const DEMO_COLORS = ["#59c3ff", "#4fe0a5", "#ff7ad9", "#ffa24c"];

function home() {
  document.body.classList.add("is-menu");
  const pin = h("input.input.pin-input", { maxlength: 4, placeholder: "PIN", autocomplete: "off", autocapitalize: "characters", "aria-label": "Game PIN" });
  const join = (e) => { e.preventDefault(); const v = pin.value.trim().toUpperCase(); location.href = "?pin=" + v; };
  const demo = h("div.demo", { "aria-hidden": "true" });

  root.replaceChildren(
    h("section.home", {},
      h("div.home-copy", {},
        h("h1.logo.home-logo", {}, "FAKER"),
        h("p.home-pitch", {}, "Everyone gets the same secret word, except one ", h("em", {}, "faker"), ". Give a one-word clue. Find the one who's bluffing."),
        h("div.home-actions", {},
          h("a.btn.btn-primary.btn-big.home-solo", { href: "?solo" },
            h("span.home-btn-title", {}, "Play solo"), h("span.home-btn-sub", {}, "You vs AI suspects · this device")),
          h("a.btn.btn-big.home-party", { href: "?host" },
            h("span.home-btn-title", {}, "Party mode"), h("span.home-btn-sub", {}, "Big screen + friends' phones")),
          h("form.home-join", { onsubmit: join },
            h("span.home-join-label", {}, "Got a PIN?"), pin, h("button.btn", { type: "submit" }, "Join"))),
        h("p.home-ai", {}, "🔎 An AI detective plays every round: it knows the word, measures each clue, and accuses too.")),
      demo));
  runDemo(demo);
}

async function runDemo(el) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  for (let k = 0; el.isConnected; k = (k + 1) % DEMOS.length) {
    const d = DEMOS[k];
    const caption = h("p.demo-caption", {}, "");
    const word = h("div.demo-word", {}, h("span", {}, "secret word"), h("b", {}, d.word));
    const cards = d.clues.map(([name, clue], i) => h("div.demo-card", { "--c": DEMO_COLORS[i], "--i": i },
      h("span.demo-name", {}, name), h("span.demo-clue", {}, clue),
      h("span.demo-role", {}, i === d.faker ? `only knew “${d.cat}”` : `knew “${d.word}”`)));
    const lens = h("div.demo-lens", {}, "🔎");
    el.replaceChildren(word, h("div.demo-table", {}, cards, lens), caption);
    const say = (t) => { caption.textContent = t; caption.classList.remove("in"); void caption.offsetWidth; caption.classList.add("in"); };
    const pause = (ms) => wait(reduced ? Math.min(ms, 400) : ms);

    say("Everyone sees the secret word…"); word.classList.add("in");
    await pause(1600); if (!el.isConnected) return;
    say(`…except the faker, who only knows “${d.cat}”.`);
    await pause(1700);
    say("Each player gives ONE word.");
    for (const c of cards) { c.classList.add("dealt"); await pause(380); }
    await pause(1100);
    say("Which clue doesn't fit?");
    el.classList.add("scan");
    lens.style.left = (d.faker % 2 ? 75 : 25) + "%";
    lens.style.top = (d.faker < 2 ? 25 : 75) + "%";
    await pause(1900);
    el.classList.remove("scan");
    cards[d.faker].classList.add("busted");
    say(`${d.clues[d.faker][0]} was the FAKER!`);
    await pause(2600);
  }
}

async function boot() {
  try {
    await ensureSession();
  } catch (e) {
    root.replaceChildren(h("section.card.error-card", {}, h("h2", {}, "Can't connect"), h("p", {}, e.message)));
    return;
  }
  if (params.has("solo")) (await import("./solo.js")).render(root, { params });
  else if (params.has("host")) (await import("./host.js")).render(root, { params });
  else if (params.has("pin")) (await import("./player.js")).render(root, { params, pin: (params.get("pin") || "").toUpperCase() });
  else home();
}

boot();
