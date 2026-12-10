// FAKER router: ?host → projector screens (host.js); otherwise → phone screens (player.js).
import { ensureSession, h } from "./api.js";

const root = document.getElementById("screen");
const params = new URLSearchParams(location.search);

function landing() {
  root.replaceChildren(
    h("section.landing",
      {},
      h("h1.logo", {}, "FAKER"),
      h("p.tagline", {}, "One of you doesn't know the word. The AI is watching."),
      h("div.landing-actions", {},
        h("a.btn.btn-primary.btn-xl", { href: "?host" }, "Host a game"),
        h("a.btn.btn-xl", { href: "?pin=" }, "Join with PIN"))));
}

async function boot() {
  try {
    await ensureSession();
  } catch (e) {
    root.replaceChildren(h("section.card.error", {}, "Can't connect: " + e.message));
    return;
  }
  if (params.has("host")) {
    (await import("./host.js")).render(root, { params });
  } else if (params.has("pin")) {
    (await import("./player.js")).render(root, { params, pin: (params.get("pin") || "").toUpperCase() });
  } else {
    landing();
  }
}

boot();
