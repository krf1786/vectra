# JPlak

A panel for Adobe Illustrator that preps acrylic print-and-cut files for
RasterLink: it scans a multi-layer/multi-artboard job, preflights it for the
errors that bite at the RIP, and gives one-click fixes — plus swatch setup,
registration marks, per-sheet export, material usage/nesting estimates, and a
hole-alignment overlay.

It's a CEP extension (HTML/JS panel ↔ Illustrator's ExtendScript engine). Works
on Illustrator 2026 (Windows and macOS).

---

## Install

### Windows (recommended: the bundle)
1. Get **`jplak-windows.zip`** and unzip it (keep the 3 files together).
2. Double-click **`install-windows.bat`** (if SmartScreen warns: *More info →
   Run anyway*). No admin rights needed.
3. Fully quit and reopen Illustrator → **Window → Extensions → JPlak**.

### Mac or Windows: via a ZXP installer
Install **Anastasiy's Extension Manager** (<https://install.anastasiy.com/>) and
drag **`jplak.zxp`** onto it. (Avoid the Elements "ZXP Installer" — it rejects
valid packages.) If it warns the publisher is self-signed, install anyway.

### macOS (developer install from source)
From the project folder: `bash install-macos.sh`, then fully restart
Illustrator. This enables CEP debug mode and copies the extension into
`~/Library/Application Support/Adobe/CEP/extensions/`.

There's also a second panel, **JPlak Preflight** (Window → Extensions), a
standalone preflight-only view.

---

## The panel at a glance

Click **Scan** at the top. The panel is organized into collapsible cards:

- **Stack** – the scanned sheets and each one's colors.
- **Preflight** – issues found, each with a fix button where applicable.
- **Fix & prep** – install swatches, release masks, add registration marks.
- **Output** – build print separations, export actual pass PDFs, generate the
  Mimaki operator report, export per-sheet PDFs, usage report, nesting estimate.
- **Alignment check** – overlay artboards to verify hole alignment.

The panel matches Illustrator's UI brightness automatically.

---

## Capabilities

### Scan
**Scan** reads the document (auto-detects whether your sheets are separate
**artboards** or **layers**) and lists each sheet. Under each sheet it shows the
**colors** used — spot and process — with swatches, sizes, and cut length.
Preflight runs automatically right after a scan.

### Preflight (with one-click fixes)
Findings are grouped by **Document** and by **Sheet**. Levels are ERROR / WARN /
INFO. Many findings have a **Fix** and/or **Select** button:

- **Material spot names** – every spot is checked against the material list.
  Wrong case/spacing → **ERROR** with **Rename**; a misspelling or even a
  differently-named spot whose CMYK matches a material (e.g. "glossy gold" →
  *Mirror gold gloss*) → **WARN** with **Rename**.
- **Spot CMYK build** – an exact-named material whose CMYK is off from the
  reference → **WARN** with **Fix CMYK**.
- **Overprint** – White/Clear fills and cut strokes that don't overprint (they'd
  knock out the layers beneath) → **WARN** with **Set overprint**.
- **Open cut paths** – cut contours that aren't closed → **ERROR** with **Close
  cut paths** (auto-closes small end-gaps; flags large gaps to fix by hand).
- **Duplicate paths** – the same line stacked on itself (double-cut risk) →
  **WARN** with **Remove duplicates** (matches identical geometry + appearance,
  direction-insensitive).
- **Cut path per sheet** – warns if a sheet has no named cut path, or the cut is
  a process color instead of a spot, or the cut spot isn't `CutContour`.
- **Artboard sizes** – warns if artboards aren't all the same size (sheets won't
  register).
- **Document color mode** – warns if the document is RGB.
- **Print quality** – flags missing/broken links, RGB objects in a CMYK doc,
  live (un-outlined) text, and raster/placed images (verify resolution).
- **Ink order** – an INFO line per sheet showing the bottom→top order of inks
  found (Color → White → Clear → Cut). Reported, not enforced.
- **Material spots present** – an INFO line listing the recognized materials.
- **Select** – on spot findings, selects the offending objects on the artboard.

### Fix & prep
- **Install / fix material swatches** – adds every canonical spot to the
  document's Swatches with the correct name + CMYK (or corrects existing ones):
  all materials, plus **CutContour**, **White**, and **Clear**. White/Clear are
  name-driven for RasterLink — set their 100% ink densities in the RIP; the
  swatch CMYK is only an on-screen preview.
- **Release all clipping masks** – releases every clipping mask in the document
  (unlocks/shows layers first). Undo with Cmd/Ctrl+Z.
- **Create cut + white layers** – creates top-level **CutContour** and **White**
  layers when missing, places CutContour in front and White behind the artwork,
  and leaves CutContour active.
- **Create white underbase** – duplicates the current selection onto a **White**
  layer (sent to back), fills it **#c7eafb** (the white-plate indicator), and
  insets it **0.1 mm** (Offset Path, expanded) so the white doesn't bleed past
  the ink. Select the artwork first.
- **Add registration marks** – adds 0.25″ **Register** (100% black) dots around
  the active artboard's production art, using the **CutContour** footprint when
  available. Mark centers sit 0.5″ outside the art and are distributed evenly
  around all four sides so no gap exceeds 12″. Choose **White rings + black
  dots**, **White rings only**, or **Black dots only**. Each White mark is a
  concentric 0.5″ ring with a 0.25″ center knockout matching the black dot.
  The artboard expands to contain the marks, and generated separation passes
  receive aligned copies automatically. Re-running replaces the marks.

### Output
- **Separate into print layers** – builds only the passes the job needs, in the
  default substrate-up order **White → Clear base → Color → Clear top**.
  Generated artboards and layers are named `Sep: White`, `Sep: Clear base`,
  `Sep: Color`, and `Sep: Clear top`.
- **Export L1-L4 pass files** – exports each actual `Sep:` artboard as an
  isolated print-ready PDF beside the Illustrator file. Existing passes are
  renumbered consecutively, so a three-pass job produces L1-L3 and a four-pass
  job produces L1-L4.
- **Generate Mimaki job report** – creates a two-page operator PDF using two
  distinct concepts. **P1/P2/P3** are real physical components in back-to-front
  assembly order; **L1-L4** are Mimaki print passes assigned inside the physical
  component they print on. One printed component is created automatically.
  **Add physical component** adds another real piece; leave its L checkboxes
  empty for cut-only, or select the exact print recipe that belongs on it.
  Every component has one material, thickness, acrylic color, quantity,
  optional PDF/JPG/PNG/TIFF/PSD/AI visual, and assembly notes. Page 1 shows an
  exploded P-component assembly beside the finished render. Page 2 lists the
  real physical stack and nests each printed component's L recipe inside its
  card, preventing ink passes from being mistaken for separate acrylic sheets.
  Material-aware thumbnails distinguish black, white, clear, smoke, mirror, and
  common colors. L-pass tabs collect RasterLink preset, quality, density, finish
  notes, and operator notes. Color keys remain labeled MGG, MGM, AG, etc. The
  file is saved as `<job number> - Mimaki Job Report.pdf` beside the artwork.
- **Export per-sheet PDFs** – saves each artboard as its own print-ready PDF
  (cropped to that sheet) into a `<filename> - sheets` folder next to your
  document, for RasterLink handoff. Your working file is left untouched (save it
  first).
- **Export Cut File** – saves a copy containing only the **CutContour** paths and
  the **Register** dots (no art, no white backing), via a Save As dialog,
  defaulting to `<filename>_CUT`. Artboards are preserved so cut positions match.
  Format follows the extension you choose (.ai / .pdf / .eps). Your original is
  never overwritten.
- **Create laser document** – builds a new unsaved Illustrator document from
  the active document with matching artboards and only the **CutContour**
  vectors plus black **Register** dots. Cut vectors are recognized by either
  the CutContour spot swatch or a layer named `CutContour`. White registration
  rings and print art are not copied. The black registration dots are hidden
  in the source print document, leaving its White rings visible.
- **Usage report** – a per-sheet table of size, area, cut length, and material,
  with totals by material. **Copy CSV** puts it on the clipboard for quoting.
- **Nesting** – estimates how many stock sheets a run needs. Set **stock size**
  (defaults to 36×48), **gap**, **quantity**, and **rotation**; it bin-packs the
  parts and reports sheets needed + a visual layout per sheet.

### Alignment check
**Stack artboards into overlay** flattens every artboard's vector paths onto one
new artboard at a common origin, color-coded per layer (artboard 1 = bottom), so
you can confirm holes line up across the stack and hardware will fit. Tick **Cut
paths only** to overlay just the cut geometry.

---

## Material spot list

The canonical materials (name + reference CMYK) live at the top of
`jsx/host.jsx` in `ASP_MATERIAL_SPOTS`. RasterLink matches spots by **exact
name**, so these must match your swatch library precisely. Defaults:

| Spot | CMYK |
|---|---|
| Black Gloss | C100 M100 Y79 K58 |
| Black Matt | C100 M100 Y100 K0 |
| Mirror gold gloss | C0 M13 Y60 K20 |
| Mirror gold Matt | C0 M13 Y60 K5 |
| Mirror Silver Gloss | C0 M0 Y0 K35 |
| Mirror Silver Matt | C0 M0 Y0 K20 |
| SC White | C10 M0 Y0 K0 |
| White Gloss | C0 M10 Y0 K0 |
| Acrylic Gold | C0 M20 Y80 K30 |
| Gloss | *(name only)* |

Plus special spots: **CutContour** (C0 M100 Y0 K0), **White**, **Clear**, and
**Register** (100% black). To change names/values, edit those constants and
rebuild (see below).

---

## Building / packaging (for the maintainer)

- **Push a code change to the live Mac panel:** `bash install-macos.sh`, restart
  Illustrator.
- **Make a distributable package:** `bash build-zxp.sh` → `dist/jplak.zxp`
  (signed). The signing tool + self-signed cert live in `tools/` (gitignored);
  cert password is in `build-zxp.sh`.
- **Windows bundle:** zip `dist/jplak.zxp` + `install-windows.bat` +
  `WINDOWS-INSTALL.md` together (that's `dist/jplak-windows.zip`).

---

## Troubleshooting

- **Not in the Extensions menu** – fully quit Illustrator (not just the panel)
  and reopen. On a manual/dev install, debug mode must be enabled (the installers
  handle this).
- **Panel loads, "Ping/Scan" errors** – the panel prints specific causes/paths
  in the status bar; read that message. Remote-debug console is at
  <http://localhost:8088> (the `.debug` ports).
- **Newly installed font still shows missing** – Illustrator only loads fonts at
  startup; quit and reopen.
- **Export says "save the document first"** – per-sheet export requires a saved
  file so your working copy stays intact.

---

## Folder layout

```
jplak/  (repo: acrylic-stack-cep)
├── CSXS/manifest.xml      # extension manifest (panel + preflight)
├── index.html             # main panel
├── preflight.html         # standalone preflight panel
├── styles.css             # theme + layout
├── js/
│   ├── main.js            # panel controller
│   ├── bridge.js          # CEP↔ExtendScript bridge (shared)
│   ├── theme.js           # match Illustrator UI brightness
│   ├── preflight-view.js  # preflight results renderer (shared)
│   ├── preflight.js       # standalone preflight controller
│   └── CSInterface.js     # Adobe bridge library (vendored)
├── jsx/
│   ├── host.jsx           # all ExtendScript host functions
│   └── json2.js           # JSON polyfill
├── install-macos.sh       # dev install (Mac)
├── install-windows.bat    # double-click install (Windows)
├── build-zxp.sh           # package + sign the .zxp
├── WINDOWS-INSTALL.md     # recipient instructions
└── WORKLOG.md             # detailed change history
```
