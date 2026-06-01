# Stashed: 3D acrylic render feature

This folder snapshots the panel **with the full 3D acrylic rendering feature**
(Render Artboard, Export PNG, View controls — mode/angle/tilt, the 3D-on/off
toggle, and the shape-detection readout), captured just before it was pulled
out of the live panel on 2026-06-01.

The current panel keeps only **Scan** (stack data: colors, substrate, thickness,
sizes) and **Preflight**. The render/export/view UI was removed from
`index.html` and `js/main.js`. `jsx/host.jsx` was left untouched, so all the
render host functions (`asp_renderStack`, `asp_drawStackPreview`,
`asp_exportPreviewPNG`, …) are still present — they're just no longer called
from this panel.

## What's in here
- `index.html` — panel markup WITH the View/Render/Export/Shape sections.
- `main.js`    — controller WITH render/export/view wiring (goes to `js/main.js`).
- `host.jsx`   — full ExtendScript host at stash time (goes to `jsx/host.jsx`).

## To bring the render feature back
From the project root (`/Users/kylefleming/JPlak/acrylic-stack-cep`):

```bash
cp _stashed-render/index.html index.html
cp _stashed-render/main.js     js/main.js
cp _stashed-render/host.jsx    jsx/host.jsx   # only needed if host.jsx was later pruned
bash install-macos.sh
```

Then fully quit Illustrator (Cmd+Q) and reopen it.

> Note: because `host.jsx` was left intact during removal, you usually only need
> to restore `index.html` and `js/main.js` — the host already has the render code.
