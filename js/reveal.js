// Shared, step-by-step reveal used by solo.js and host.js.
// Everything is anchored to the suspect cards so it reads at a glance:
//   1. votes land on each card  2. the faker's card flips + stamp  3. the AI detective scans and accuses
//   4. the scores count up. Each beat has a one-line caption telling you what you're looking at.
import { h } from "./api.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const beat = (ms) => wait(reduced ? 80 : ms);

/**
 * @param root     element to render into
 * @param r        last_result from the reveal RPC
 * @param opts     { me: user_id of the viewer (or null on the projector), fx, onNext, nextLabel, big }
 */
export async function playReveal(root, r, { me = null, fx = {}, onNext, nextLabel = "Next round ▶", big = false } = {}) {
  const sims = r.clues.map((c) => c.similarity ?? 0);
  const lo = Math.min(...sims), hi = Math.max(...sims);
  const meter = (s) => (hi - lo < 1e-6 ? 100 : Math.round(15 + 85 * (((s ?? 0) - lo) / (hi - lo))));
  const fakerId = r.faker.user_id, aiId = r.ai_suspect?.user_id;

  const caption = h("p.rv-caption", {}, "The votes are in…");
  const cards = r.clues.map((c, i) => {
    const votes = h("span.rv-votes", {}, "0");
    const bar = h("span.rv-bar-fill", { style: { width: "0%" } });
    const isMe = c.user_id === me;
    const card = h("article.rv-card", { "--c": c.color, "--i": i, "data-uid": c.user_id },
      h("div.rv-card-inner", {},
        h("div.rv-front", {},
          h("div.rv-head", {}, h("span.rv-avatar", {}, initials(c.name)), h("span.rv-name", {}, c.name + (isMe ? " (you)" : ""))),
          h("div.rv-clue", {}, c.clue),
          h("div.rv-row", {}, h("span.rv-label", {}, "votes"), votes),
          h("div.rv-meter", {}, h("span.rv-label", {}, "AI match"), h("span.rv-bar", {}, bar))),
        h("div.rv-back", {},
          h("span.rv-back-kicker", {}, "FAKER"),
          h("span.rv-back-name", {}, c.name),
          h("span.rv-back-clue", {}, `said “${c.clue}”`))));
    return { c, card, votes, bar };
  });
  // a faker who never gave a clue still gets unmasked in the caption
  const fakerHasCard = cards.some((x) => x.c.user_id === fakerId);

  const word = h("div.rv-word", {}, h("span.rv-word-label", {}, "The secret word was"), h("span.rv-word-value", {}, "?"));
  const scores = h("ol.rv-scores", {});
  const next = h("button.btn.btn-primary.btn-big.rv-next", { onclick: onNext, hidden: true }, nextLabel);

  root.replaceChildren(h("section.rv" + (big ? ".rv-big" : ""), {},
    h("header.rv-top", {}, h("span.rv-round", {}, `Round ${r.round} · ${r.category}`), word),
    caption,
    h("div.rv-cards", {}, cards.map((x) => x.card)),
    h("div.rv-bottom", {}, scores, next)));

  // beat 1: votes land
  await beat(700);
  for (const x of cards) {
    x.card.classList.add("dealt");
    countUp(x.votes, x.c.votes || 0, 500);
    if (x.c.votes) fx.sfx?.pop?.();
    await beat(260);
  }
  await beat(900);

  // beat 2: the faker
  caption.textContent = "…and the FAKER was";
  root.querySelector(".rv").classList.add("drumroll");
  await beat(1400);
  root.querySelector(".rv").classList.remove("drumroll");
  const fk = cards.find((x) => x.c.user_id === fakerId);
  if (fk) fk.card.classList.add("flipped", "is-faker");
  word.querySelector(".rv-word-value").textContent = r.word;
  word.classList.add("shown");
  const stamp = h("div.rv-stamp" + (r.caught ? ".caught" : ".escaped"), {}, r.caught ? "CAUGHT" : "ESCAPED");
  (fk ? fk.card : root.querySelector(".rv-cards")).append(stamp);
  caption.textContent = `${r.faker.name} was the faker${fakerHasCard ? "" : " (no clue given)"}: ` +
    (r.caught ? "the table caught them!" : "they fooled the table!");
  if (r.caught && !r.stolen) fx.confetti?.(); else if (!r.caught) fx.sfx?.horn?.();
  await beat(2200);

  // beat 2b: the caught faker's last chance
  const g = r.guess;
  if (r.caught && g && !g.pending) {
    if (g.timeout) {
      caption.textContent = `${r.faker.name} had one last chance to guess the word… and ran out of time.`;
      await beat(1800);
    } else {
      caption.textContent = `…but ${r.faker.name} gets one last guess at the word: “${g.word}”`;
      root.querySelector(".rv").classList.add("drumroll");
      await beat(1600);
      root.querySelector(".rv").classList.remove("drumroll");
      if (g.correct) {
        stamp.textContent = "STOLEN!"; stamp.className = "rv-stamp stolen";
        caption.textContent = `RIGHT! ${r.faker.name} guessed the word and STOLE the round!`;
        fx.sfx?.horn?.();
      } else {
        caption.textContent = `Wrong guess! The word was “${r.word}”. The table wins.`;
        fx.confetti?.();
      }
      await beat(2200);
    }
  }

  // beat 3: the AI detective
  caption.textContent = "🔎 The AI detective knows the word and measures how close each clue is…";
  root.querySelector(".rv").classList.add("scanning");
  for (const x of cards) { x.bar.style.width = meter(x.c.similarity) + "%"; await beat(350); }
  await beat(900);
  root.querySelector(".rv").classList.remove("scanning");
  const ai = cards.find((x) => x.c.user_id === aiId);
  if (ai) ai.card.classList.add("ai-pick");
  caption.textContent = ai
    ? `The AI accuses ${ai.c.name} (furthest clue from “${r.word}”): it was ${r.ai_correct ? "RIGHT ✅" : "WRONG ❌"}`
    : "The AI couldn't decide.";
  await beat(1800);

  // beat 4: scores
  const fate = r.stolen ? "got caught but STOLE the round" : r.caught ? (r.guess?.word ? "got CAUGHT and guessed wrong" : "got CAUGHT") : "ESCAPED";
  caption.textContent = `${r.faker.name} was the faker and ${fate} · the AI was ${r.ai_correct ? "right" : "wrong"}`;
  scores.replaceChildren(...r.scores.map((s, i) => {
    const pts = h("b.rv-pts", {}, "0");
    const li = h("li.rv-score" + (s.user_id === me ? ".me" : ""), { "--c": s.color, "--i": i },
      h("span.rv-rank", {}, i + 1), h("span.rv-score-name", {}, s.name), pts,
      s.delta ? h("span.rv-delta", {}, `+${s.delta}`) : null);
    countUp(pts, s.score, 900);
    return li;
  }));
  scores.classList.add("shown");
  await beat(1000);   // let the counters finish before offering the next round
  if (onNext) next.hidden = false;
}

function initials(name) {
  const clean = name.replace(/[^\p{L}\p{N} ]/gu, "").trim();
  return (clean.split(/\s+/).map((w) => w[0]).join("").slice(0, 2) || "?").toUpperCase();
}

function countUp(el, to, ms) {
  if (reduced || !to) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
