#!/usr/bin/env python3
"""Rebuild docs/screens/index.html: a gallery of every screen (desktop 1920×1080 and phone 390×844)."""
import os
d = os.path.join(os.path.dirname(__file__), "..", "docs", "screens")
fs = sorted(f for f in os.listdir(d) if f.endswith(".jpg"))
def grid(tag):
    items = "".join(f'<figure><img src="{f}" loading="lazy"><figcaption>{f[:-4]}</figcaption></figure>' for f in fs if f.endswith(f"-{tag}.jpg"))
    return f'<h2>{tag}</h2><div class="g {tag}">{items}</div>'
html = ('<!doctype html><meta charset="utf-8"><title>FAKER screens</title><style>body{font:14px system-ui;background:#222;color:#eee;margin:16px}'
        '.g{display:grid;gap:12px}.desktop{grid-template-columns:repeat(3,1fr)}.phone{grid-template-columns:repeat(9,1fr)}img{width:100%;border:1px solid #555}'
        'figure{margin:0}figcaption{font-size:12px;opacity:.8}</style><h1>FAKER: every screen at 1920×1080 and 390×844</h1>'
        '<p>Regenerate: <code>SOLO=1 SCREENS=docs/screens node scripts/e2e-faker.mjs [url]</code> then <code>python3 scripts/screens-index.py</code>. '
        'host-* = projector, phone-* = player; "desktop"/"phone" = window size.</p>' + grid("desktop") + grid("phone"))
open(os.path.join(d, "index.html"), "w").write(html)
print(f"{len(fs)} screens → docs/screens/index.html")
