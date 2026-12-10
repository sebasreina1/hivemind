// UX layer: feedback toasts, mobile hive drawer, presenter mode.
// Owned by UX. Works by observing the DOM that main.js renders, so it needs no hooks to run.
// Optional hooks main.js can add (see NOTES.md): document.body.dataset.me = me.id and
// el.dataset.uid = a.user_id on each bubble, which make "which bubble is mine" exact instead of by name.
const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
export const PRESENT = params.get("present") === "1";

// ---------- toast ----------
const toastEl = $("#ux-toast");
let toastTimer = 0;
export function toast(text, { kind = "", ms = 2600 } = {}) {
  toastEl.textContent = text;
  toastEl.className = "show " + kind;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => toastEl.classList.remove("show"), ms);
}

// ---------- app visible ----------
const app = $("#app");
const syncInApp = () => document.body.classList.toggle("in-app", !app.hidden);
new MutationObserver(syncInApp).observe(app, { attributes: true, attributeFilter: ["hidden"] });
syncInApp();

// ---------- mobile hive drawer ----------
const toggle = $("#hive-toggle");
function setDrawer(open) {
  document.body.classList.toggle("hive-open", open);
  toggle.setAttribute("aria-expanded", String(open));
}
toggle.addEventListener("click", (e) => { e.stopPropagation(); setDrawer(!document.body.classList.contains("hive-open")); });
document.addEventListener("click", (e) => {
  if (document.body.classList.contains("hive-open") && !e.target.closest("#hive-panel")) setDrawer(false);
});
new MutationObserver(() => { $("#ux-sync-mini-label").textContent = $("#sync-num").textContent; })
  .observe($("#sync-num"), { childList: true, characterData: true, subtree: true });

// ---------- answer feedback ----------
let submitted = false;   // I buzzed in the current round
let lastVerdict = "";
let roundLabel = "";

$("#composer").addEventListener("submit", () => {
  if (!$("#answer").value.trim() || !roundLabel) return;   // main.js already disabled #answer by now
  submitted = true; lastVerdict = "";
  toast("🧠 reading your mind…", { ms: 15000 });   // the verdict toast replaces it; the timeout is a safety net
  $("#answer").blur();   // drop the phone keyboard so the arena is visible
});

function myBubble() {
  const uid = document.body.dataset.me;
  if (uid) return $(`#arena .bubble[data-uid="${CSS.escape(uid)}"]`);
  const name = localStorage.getItem("hm_name");
  const mine = [...document.querySelectorAll("#arena .bubble")].filter((b) => b.querySelector(".who")?.textContent === name);
  return mine.at(-1) || null;
}

function checkVerdict() {
  const b = myBubble();
  if (!b) return;
  const m = /(\d+)% like the hive/.exec(b.title || "");
  if (!m) return;
  let verdict, kind = "";
  if (b.classList.contains("king")) { verdict = `👑 you ARE the hivemind (${m[1]}%)`; kind = "king"; }
  else if (b.classList.contains("weird")) { verdict = `👽 you're the weirdo! only ${m[1]}% like the hive`; kind = "weird"; }
  else verdict = `🐝 you landed ${m[1]}% like the hive`;
  if (verdict === lastVerdict) return;
  const first = !lastVerdict;
  lastVerdict = verdict;
  if (submitted || !first) {
    toast(verdict, { kind, ms: 3500 });
    dispatchEvent(new CustomEvent("ux:verdict", { detail: { kind, pct: +m[1] } }));
  }
}
new MutationObserver(checkVerdict).observe($("#arena"),
  { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "title"] });

// errors from main.js status line deserve the big toast too
new MutationObserver(() => {
  const t = $("#status").textContent;
  if (/failed|already|error|denied/i.test(t)) toast("😬 " + t, { ms: 4000 });
}).observe($("#status"), { childList: true, characterData: true, subtree: true });

// new round → reset feedback
new MutationObserver(() => {
  const label = $("#prompt small")?.textContent || "";
  if (!/\d/.test(label) || label === roundLabel) return;   // skip the "Round —" placeholder
  const wasSet = !!roundLabel;
  roundLabel = label;
  submitted = false; lastVerdict = "";
  if (wasSet) toast("🎲 new question!", { ms: 1800 });
  dispatchEvent(new CustomEvent("ux:round", { detail: { label, initial: !wasSet } }));
}).observe($("#prompt"), { childList: true, subtree: true, characterData: true });

// ---------- presenter mode (?present=1) ----------
/** The URL players should open: this page without presenter params. */
export function joinUrl() {
  const u = new URL(location.href);
  u.searchParams.delete("present");
  u.hash = "";
  return u.toString();
}

if (PRESENT) {
  document.body.classList.add("present");
  const url = joinUrl();
  const box = document.createElement("div");
  box.id = "ux-bigqr";
  const img = new Image();
  img.alt = "Scan to join";
  img.src = "https://api.qrserver.com/v1/create-qr-code/?size=480x480&margin=0&data=" + encodeURIComponent(url);
  const cap = document.createElement("div");
  cap.innerHTML = "<b>Scan to play</b>";
  const link = document.createElement("small");
  link.textContent = url.replace(/^https?:\/\//, "").replace(/\/$/, "");
  cap.append(link);
  box.append(img, cap);
  document.body.append(box);

  // the screen joins by itself so nobody has to type on the projector laptop
  const name = $("#name");
  if (!name.value) name.value = "🖥️ Big Screen";
  setTimeout(() => $("#join-form").requestSubmit(), 50);
  // Q toggles the big QR (hide it once everybody is in)
  addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() === "q" && document.activeElement?.tagName !== "INPUT") box.hidden = !box.hidden;
  });
}

addEventListener("ux:timesup", () => toast("⏰ time's up! answers locked", { ms: 3000 }));
