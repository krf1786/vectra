# WORKLOG — Acrylic Stack Preview

Reverse chronological. Append at milestones. Do not prune.

---

## 2026-06-27 - registration and laser-file workflow

- Changed registration-mark spacing from a 6-inch to a 12-inch maximum gap.
- Replaced solid White backing circles with 0.5-inch compound-path rings whose
  0.25-inch center knockouts match the black Register dots.
- Added registration modes for White rings only, black dots only, or both.
- Added one-click CutContour and White layer setup.
- Added active-document laser-file generation. The new open document preserves
  the source artboards and contains only CutContour vectors and black Register
  dots; the source document's black marks are hidden afterward.
- Fixed a self-referential Illustrator layer traversal that could make laser
  generation appear to hang, and recognize cut vectors by CutContour layer name
  as well as by CutContour spot color.

## 2026-06-15 - v0.42.0 expanded report recipe pages

- The Mimaki report is no longer forced into two pages. It now creates stack
  summary pages plus dedicated print-recipe pages when printed components need
  more room.
- Removed the tiny **PRINT FILE** thumbnails from printed-component recipe
  rows. Recipe pages now show larger swatch lists and larger numbered object
  maps, two L passes per page.
- Printed components no longer show a small physical mockup on the stack
  summary page; they point to their expanded recipe pages instead.

## 2026-06-15 - v0.41.1 P4 report clipping fix

- Increased the page-2 bottom margin and tightened inter-component spacing so a
  fourth physical component remains fully visible in the two-page Mimaki report.
- Kept normal cut-only card height for readability and moved cut-only assembly
  notes up inside the card so the note text no longer rides the lower border.

## 2026-06-15 - v0.41.0 used-swatch object maps

- The Mimaki report now lists only colors found on visible, printable source
  objects. Hidden layers, hidden objects, registration/cut artwork, paper-white
  knockouts, and unused document swatches are excluded.
- Ordinary process artwork is consolidated into one **4C CMYK artwork** entry
  instead of listing every individual CMYK build.
- Every L print row now shows the actual generated pass thumbnail, compact
  visuals for the swatches used by that pass, and a numbered object map. Map
  boxes use the same numbers as the swatch list to show which printed objects
  belong to White, Clear, CMYK, or named material/finish swatches.
- Pass thumbnails temporarily reveal their generated separation layer during
  export and then restore the document state. Swatches and object locations are
  read from the generated L pass layers, matching the files that will print and
  avoiding a second full analysis of the original artwork.

## 2026-06-15 - v0.40.0 JPlak rename

- Renamed the user-facing extension, Illustrator menu entries, preflight panel,
  report branding, preview artwork, installers, documentation, and package
  filenames from **Vectra** to **JPlak**.
- Kept the existing CEP extension IDs so this installs as an upgrade instead of
  creating a duplicate panel.
- Existing `Vectra Preview` layers and artboards remain recognized and are
  renamed to `JPlak Preview` when the preview is regenerated.

## 2026-06-14 - v0.39.2 visible report-section buttons

- Shortened the report section tabs to compact direct buttons: **Job**,
  **P1/P2/etc.**, and **L1/L2/etc.** This keeps every normal job section visible
  across the top instead of collapsing the long names behind ScriptUI's tiny
  overflow arrow.
- Full physical-component names and print-pass names remain available as tab
  tooltips, while dynamically added or removed P components still renumber.

## 2026-06-14 - v0.39.1 report-dialog footer sizing

- Removed the conflicting fixed dialog height from the Mimaki report prompt,
  reduced the tab viewport slightly, and reserved footer height so **Cancel**
  and **Generate Report** remain fully visible.

## 2026-06-14 - v0.39.0 physical components and exploded assembly

- Replaced the mixed C/L physical-stack model with explicit **P physical
  components**. Each P tab represents one real piece and owns material,
  thickness, color, quantity, visual, assembly notes, and stack order.
- Every component has L1-L4 recipe checkboxes. No checked passes means cut-only;
  checked passes are nested inside that component as its Mimaki print recipe.
  One printed component containing all generated passes is created by default.
- Page 1 now shows an exploded back-to-front component assembly beside the
  finished piece. Page 2 lists only real P components and nests each component's
  RasterLink recipe and detected ink keys inside it.
- Legacy v0.38 job data remains report-compatible: old cut-only layers are
  converted to P components and the old L passes are grouped into one printed
  component.
- Narrowed the CEP host range to Illustrator 2026 (`30.x`) only.

## 2026-06-14 - v0.38.0 material-aware cut-layer previews

- Cut-only report thumbnails now use the selected acrylic color as a material
  treatment. Black, white, clear/frosted, smoke, mirror/silver, and common
  colors each receive a distinct fill, outline, and thumbnail background.
- Vector PDF artwork is recolored directly where possible. Raster JPG/PNG
  visuals are multiplied over the selected material field so white backgrounds
  inherit the acrylic color while black cut details remain visible.
- Clear acrylic uses a checker/translucent cue, white uses a contrasting outline,
  and mirror uses a silver highlight so these materials remain distinguishable
  in the printed operator report.

## 2026-06-14 - v0.37.1 persistent add-cut-layer control

- Fixed the workflow where the original **Add cut-only acrylic layer** button
  appeared to vanish after C1 opened.
- Every C tab now has **Add another cut-only layer** beside its remove button.
  Clicking it creates and opens the next C tab, allowing C1/C2/C3/etc. to be
  entered continuously.

## 2026-06-14 - v0.37.0 interleaved physical production stack

- Added a **Stack position** dropdown to every cut-only acrylic tab. Choices are
  generated from the actual L passes: behind L1, between each adjacent pair, or
  in front of the final print layer.
- Rebuilt Page 2 as one combined back-to-front stack. Cut-only pieces now appear
  before, between, or after print rows exactly where selected instead of being
  grouped separately above all print passes.
- Multiple cut-only pieces may share a stack position; their C1/C2/etc. order is
  preserved within that position. Older report data without a position remains
  compatible and defaults behind L1.

## 2026-06-14 - v0.36.0 cut-only visuals and controlled stock choices

- Added an optional PDF/JPG/PNG/TIFF/PSD/AI visual picker to every cut-only
  physical layer. Page 2 now places that visual in the corresponding C1/C2/etc.
  production-stack card, with a clear fallback when no visual is supplied.
- Replaced free-form thickness and acrylic-color fields in both cut-only and
  printed-pass tabs with controlled dropdowns. Common shop values are included,
  plus **Other / custom** for unusual stock.
- Kept cut-only visuals independent of Illustrator layer naming. The actual
  vector cut paths may still live in the Illustrator job, while the report can
  use the clearest operator-facing reference file available.

## 2026-06-12 — v0.35.0 cut-only physical acrylic layers

- Added **Add cut-only acrylic layer** to the report Job tab. Each added piece
  gets its own removable C1/C2/etc. tab with back-to-front stack order, part
  name, material, thickness, acrylic color, quantity, and cut/assembly notes.
- Page 2 is now a production stack: compact cut-only cards appear first and are
  explicitly marked **CUT ONLY / NO PRINT**, followed by the existing generated
  White/Clear/Color print passes.
- The print-pass rows resize automatically to preserve the two-page report when
  physical cut-only layers are present. Engraved/Romark processing is not
  included yet.

## 2026-06-12 — v0.34.0 two-page report with per-pass setup and supplied render

- Rebuilt the Mimaki input dialog as a Job tab plus one tab per generated pass.
  Each pass captures its own acrylic/material, thickness, acrylic color,
  RasterLink preset, quality/passes, density, finish notes, and operator notes.
- Added an optional supplied-render picker for PDF, JPG, PNG, TIFF, PSD, or AI.
  Page 1 now presents the Vectra face simulation and supplied render side by
  side, with compact job details below.
- Collapsed the report to exactly two pages. Page 2 uses one horizontal row per
  actual L1-L4 pass with the plate thumbnail, that pass's entered setup, and
  source tags detected from the original artwork.
- Added labeled swatch keys for visually similar finishes, including MGG
  (Mirror gold gloss), MGM (Mirror gold Matt), and AG (Acrylic Gold).

## 2026-06-12 — v0.33.0 Mimaki pass files, report, and distributed reg marks

- Removed the redundant **Add L1/L2/L3** control. Separation now owns pass
  creation and generates only the required White, Clear base, Color, and Clear
  top artboards.
- Replaced the fixed five-mark layout with 0.25" Register dots centered 0.5"
  outside the CutContour/production-art bounds. Marks are distributed evenly on
  all four sides so no gap exceeds 6"; the source and generated pass artboards
  expand as needed. White spot backings are 0.5", and aligned marks are synced
  to every generated pass.
- Reworked layer-file export to isolate each actual generated pass into
  `<base>~_L1.pdf` through `~_L4.pdf` as needed, in the default substrate-up
  order White -> Clear base -> Color -> Clear top. Obsolete higher-numbered
  output from a previous longer stack is removed on rerun.
- Added a standalone **Generate Mimaki job report** workflow. A ScriptUI prompt
  collects operator settings, then Illustrator writes a multi-page PDF beside
  the source artwork with the simulated finished view, actual plate thumbnails,
  material tags, print order, RIP details, and one checklist page per pass.
- Generated `Sep:` content is excluded from normal scan, usage, nesting, and
  generic per-sheet export paths.

## 2026-06-01 — v0.18.0 overprint check + artboard-size check

- Overprint: asp_checkOverprints flags White/Clear fills and cut strokes that
  don't overprint (would knock out layers beneath). Each finding carries a
  "Set overprint" fix -> asp_fixOverprint(target, which) sets fillOverprint/
  strokeOverprint on matching paths. target "@cut" matches any cut-named spot.
  Helpers: asp_pathTargets, asp_countMissingOverprint.
- Artboard sizes: asp_checkArtboardSizes warns (per artboard) when any artboard
  differs from artboard 1's size (artboard-sourced stacks, tol 0.5pt).
- Ink/render-order validator (#3) deferred pending the shop's order convention.

## 2026-06-02 — v0.25.0 registration marks + full README

- Registration marks: asp_addRegistrationMarks() adds 0.25" circles filled with
  a "Register" spot (created as C0/0/0/100) to the ACTIVE artboard — one inset
  0.5" into each corner + a 2nd mark 2" right of the top-left for orientation.
  On a "Register" layer; re-run replaces only the active artboard's marks (by
  center-in-rect). Button in Fix & prep. Uses doc.artboards.getActiveArtboardIndex,
  pathItems.ellipse, reuses asp_findSpotByName/asp_makeCmyk/asp_centerInRect.
- Rewrote README.md from the stale v0.2.0 scaffold to a full capabilities guide
  (install Win/Mac, every feature + how to use, material table, build/packaging,
  troubleshooting, folder layout).

## 2026-06-02 — v0.27.0 Export Cut File

asp_exportCutFile(): saves a cut-only copy (CutContour paths via asp_itemIsCut +
Register dots via asp_itemUsesSpot(_,"Register")) — no art/white. Save As dialog
(File.saveDlg) defaulting to <name>_CUT.ai; format by extension (.ai/.pdf/.eps).
Strips in memory (move keepers to a "CUT" layer, delete the rest), saves to the
chosen path, then reopens the pristine original — the source is never
overwritten. Requires a saved doc. Button in Output card. (v0.26.1: white-plate
indicator changed cyan -> #c7eafb via asp_whitePlateColor.)

## 2026-06-02 — v0.26.0 white underbase + white backing on reg marks

- White underbase: asp_createWhiteUnderbase() duplicates the selection onto a
  "White" layer (sent to back), fills 100% cyan deep (asp_setFillDeep), and insets
  0.1mm via Offset Path live effect (applyEffect XML, ofst -0.283pt, jntp round)
  then expandStyle. Button in Fix & prep. Helper asp_getOrCreateLayer.
- Reg marks: each 0.25" black dot now gets a concentric 0.625" white backing
  circle (100% cyan) on the "White" layer behind it (so cameras read dots on
  clear acrylic). White layer sent to back, Register to front. Re-run clears
  "Reg white *" backings on the artboard too.
- scanLayers now also skips the "White" layer as a sheet (layer-source mode).

## 2026-06-02 — v0.25.3 exclude generated artboards/layers from sheet ops

The alignment-overlay artboard ("Alignment Check") and old preview artboard are
no longer counted as production sheets: asp_scanArtboards skips artboards whose
name starts with ASP_OVERLAY_ARTBOARD_NAME / ASP_PREVIEW_ARTBOARD_NAME (so scan,
preflight, colors, usage, nesting all ignore them), and asp_exportPerSheet skips
them too. asp_scanLayers also skips the "Alignment Overlay" and "Register" layers
in layer-source mode. Answer to "should we scan the stacked overlay?": no — it's
a QA artifact; the fix is to keep everything else from treating it as a sheet.

## 2026-06-02 — v0.24.0 close open cut paths (fix)

Added a "Close cut paths" fix on the existing open-cut-path preflight finding.
asp_closeOpenCutPaths() closes open paths/compound sub-paths on a cut-type spot
whose end gap <= 3pt (sets .closed=true); larger gaps are left open and counted
as flagged (reported, not auto-closed). Scoped to cut paths only — won't touch
print/decorative open strokes. Helpers asp_pathEndGap, asp_closeOnePath; reuses
asp_itemIsCut. handleFix surfaces closed/flagged counts.

## 2026-06-02 — v0.23.0 duplicate-path check; remove fonts + ping

- Duplicate paths: asp_pathFingerprint (geometry sorted + fill/stroke sig),
  asp_duplicatePathGroups, asp_countDuplicatePaths, asp_removeDuplicatePaths.
  Preflight warns "N duplicate path(s) — same line stacked" with a "Remove
  duplicates" fix (action removeDuplicates). Direction-insensitive; only exact
  geometry+appearance matches dedup; skips compound sub-paths and guides. Logic
  unit-tested.
- Removed the missing-fonts feature: UI sub-block, handlers, asp_getMissingFonts,
  js/fonts-data.js (68KB), fonts-data script tag, fonts CSS.
- Removed the Ping button + handlePing (dev-only bridge test; bridge already
  auto-loads + reports on open). Scan is now the sole toolbar button.

## 2026-06-02 — v0.22.0 UI: collapsible cards

Reorganized 11 stacked sections into 5 collapsible <details> cards: Stack +
Preflight (open by default), Fix & prep (swatches / release masks / fonts),
Output (export per-sheet / usage report / nesting), Alignment check (collapsed).
Fixed Scan/Ping toolbar at top, full-width buttons in cards, chevron indicators,
sub-groups with sub-titles. All element IDs preserved (JS untouched). styles.css
gained .toolbar/.card/.card-head/.card-body/.sub rules.

## 2026-06-02 — v0.21.0 export per-sheet PDFs

New Output section + asp_exportPerSheet(): saves each artboard as its own
print-ready PDF (PDFSaveOptions.artboardRange, cropped to the sheet) into a
"<docname> - sheets" folder beside the document, for RasterLink handoff.
Non-destructive: re-saves the working .ai afterward (no close/reopen). Requires
a saved doc (guards on doc.saved + fullName.exists). Helpers asp_sanitizeFilename,
asp_pad2.

## 2026-06-02 — v0.20.0 match Illustrator UI theme

New js/theme.js reads appSkinInfo.panelBackgroundColor via CSInterface and sets
the CSS custom properties (--bg/--panel/--field/--border/--text/--muted, and
--accent from systemHighlightColor) derived for light vs dark, so the panel
matches whatever IL brightness is set. Re-applies on ThemeColorChanged. Loaded
in both index.html and preflight.html. Verified derived palettes for all four IL
brightness presets. (Everything was already CSS-var-driven, so no other changes.)

## 2026-06-02 — v0.19.1 Windows path hardening (verified)

Hardened the json2.js Node read in bridge.js for Windows: decode %-escapes,
normalize backslashes to forward slashes, and try decoded + raw path candidates.
Verified the transform against forward-slash+space, backslash, %20-encoded, and
backslash+%20 inputs against a real file — all resolve. Confirmed manifest has
--enable-nodejs/--mixed-context (require available), only cross-platform APIs
(executeMenuCommand, openURLInDefaultBrowser), no hardcoded mac paths in shipping
code. Rebuilt dist/vectra.zxp.

## 2026-06-01 — v0.19.0 ink-order report (informational)

Per request (order varies per job → report, don't enforce): asp_checkInkOrder
walks the document stacking order (front→back, reversed to bottom→top) and emits
a per-sheet INFO line "Inks (bottom→top): Color → White → Clear → Cut" of the
ink categories found on that sheet (Color = CMYK/raster/text/placed; White/Clear
= special spots; Cut = cut-named spot stroke/fill). Material/other spots ignored.
No enforcement; universal "cut has a fill" error remains in the per-sheet checks.
Helpers: asp_inkCategory, asp_specialSpotLabel, asp_walkInkItems, asp_recordInkCat.

## 2026-06-01 — v0.17.0 missing font finder + smart browser routing

New "Missing fonts" section + "Check for missing fonts" button.
asp_getMissingFonts() iterates doc.textFrames, checks each character's
textFont via app.textFonts.getByName, and returns a list of missing fonts
with usage counts. js/fonts-data.js contains all 1934 Google Fonts family
names (fetched from fonts.google.com/metadata/fonts, no API key) as a
name->canonical-name lookup. For each missing font: if it's a Google Font
(ASPFontsData.isGoogleFont), shows a blue "Google Fonts" button to
fonts.google.com/specimen/FontName; always shows a grey "Find font" button
to fonts.adobe.com/search?query=. Opens in default browser via
CSInterface.openURLInDefaultBrowser. Reversible with Undo where applicable.

## 2026-06-01 — v0.16.0 release-all-clipping-masks tool

New Tools section + "Release all clipping masks" button → asp_releaseAllClipMasks():
unlocks/shows all layers, then loops selectall + executeMenuCommand("releaseMask")
until asp_countClippedGroups()==0 (handles nesting, guard 100). Reports released
vs remaining (locked/hidden items may persist). Reversible via Undo.

## 2026-06-01 — v0.15.0 White + Clear special-ink spots

Added ASP_SPECIAL_SPOTS (White C20/0/0/0, Clear C0/0/0/20 — preview only). The
swatch installer now also adds/corrects White and Clear. RasterLink routes them
by name to the white/clear ink units (printer has 2 white + 2 clear units, 100%
each set in the RIP) — the swatch CMYK is just on-screen preview. Excluded from
material validation/inference via asp_isSpecialSpotName so preflight won't flag
"White" as a near-match to "SC White".

## 2026-06-01 — v0.14.1 install CutContour spot too

Added ASP_CUT_SPOT = CutContour C0 M100 Y0 K0 (magenta, per user). The swatch
installer now also adds/corrects CutContour alongside the materials. Kept
separate from ASP_MATERIAL_SPOTS so name validation/inference never treats it as
a material (cut spots stay name-recognized via asp_isCutSpotName).

## 2026-06-01 — v0.14.0 preflight infers intended material name

For spots that don't match/near-match any canonical name, asp_inferMaterial now
suggests the intended material via (1) CMYK build match (strong) then (2) shared
word tokens (asp_tokenMatch: equal / edit-distance<=1 / substring for len>=4,
score = matched / max(tokens), threshold 0.5). So "glossy gold" -> "Mirror gold
gloss" (by CMYK and by name), "mirrorgold gloss" -> Mirror gold gloss. Emits a
warn with a Rename fix. Unrelated spots (Pantone, random) get no suggestion.

## 2026-06-01 — v0.13.1 alignment overlay: cut-paths-only option

Added a "Cut paths only (CutContour)" checkbox. asp_renderAlignmentOverlay now
takes cutOnly; asp_collectVectorItemsOnRect filters via asp_itemIsCut /
asp_colorIsCutSpot (stroke/fill is a cut-named spot). Artboard named "Alignment
Check (all)" or "(cut)"; re-run clears either by name prefix. Status warns if 0
cut paths found.

## 2026-06-01 — v0.13.0 alignment-check overlay (stack artboards)

New "Alignment check" → asp_renderAlignmentOverlay(): clears any prior overlay,
gathers each source artboard's standalone vector paths/compound paths (by
center-in-artboard), creates a new same-size "Alignment Check" artboard right of
the rightmost, and duplicates each artboard's paths onto a new "Alignment
Overlay" layer translated to the common origin — no fill, stroked a distinct
per-layer color (artboard 1 bottom/first → last on top). Lets you verify holes
line up across the stack. Helpers: asp_centerInRect, asp_collectVectorItemsOnRect,
asp_overlayColor.

## 2026-06-01 — v0.11–0.12 nesting: quantity, single-material, visual

- v0.11.0: Quantity field (repeats each part N times). Rewrote packBin to a
  single-pass largest-first MaxRects (O(n*free)) so big qtys stay fast.
- v0.11.1: single-material total (dropped per-material grouping per request).
- v0.12.0: visual layout. packBin keeps placement coords; nestParts returns
  layouts[] (capped 24 sheets); renderNesting draws each sheet as a scaled SVG
  (viewBox in inches) with parts as rects inset by the gap. Bridge/host load
  fixes from earlier today (v0.10.2–0.10.5) also in this range.

## 2026-06-01 — v0.10.0 nesting / stock-sheet estimate

New Nesting section: stock W/H, gap, and allow-rotation inputs + "Calculate
nesting". Pulls per-part bounding boxes from asp_usageReport, groups by material
(can't mix materials on one sheet), and rectangle-packs each group via a
MaxRects BSSF heuristic (packBin/nestParts in main.js — pure JS, no host change)
with optional 90° rotation and a gap inflation per part. Reports sheets needed,
utilization %, and oversized-part count per material + a grand total. Packer
unit-tested (corner-placement leftovers, rotation rescue, oversized detection
all verified). One global stock size for now; per-material stock sizes TODO.

## 2026-06-01 — v0.9.0 fix actions, swatch installer, select, usage report

Four additions, all building on the preflight/material work:

- Preflight FIX actions: findings now carry optional {fix, fixLabel, locate}
  metadata (asp_pfPush extended). Misnamed/miscased spot -> "Rename" button
  (asp_renameSpot); wrong CMYK build -> "Fix CMYK" button (asp_setSpotCmyk);
  non-CutContour cut spot -> "Rename to 'CutContour'". Fix re-runs preflight.
- SELECT: each spot finding gets a "Select" button -> asp_selectSpotUsers(name)
  selects every object using that spot on the artboard (asp_itemUsesSpot +
  recursive collector). preflight-view.render() now takes an optional handlers
  arg {onFix, onLocate}; standalone preflight panel passes none (backward compat).
- MATERIALS: "Install / fix material swatches" button -> asp_installMaterialSwatches()
  adds/updates the canonical material spots (name + CMYK) in doc.spots.
- USAGE REPORT: "Build report" -> asp_usageReport() returns per-sheet size, bbox
  area (in²), cut length, and recognized material(s), plus totals by material.
  Rendered as tables; "Copy CSV" copies via a hidden textarea + execCommand.

## 2026-06-01 — v0.8.4 preflight also validates spot CMYK builds

Extended ASP_MATERIAL_SPOTS from names to {name,c,m,y,k} with the reference
builds: Black Gloss C100/100/79/58, Black Matt C100/100/100/0, Mirror gold
gloss C0/13/60/20, Mirror gold Matt C0/13/60/5, Mirror Silver Gloss C0/0/0/35,
Mirror Silver Matt C0/0/0/20, SC White C10/0/0/0, White Gloss C0/10/0/0,
Acrylic Gold C0/20/80/30. (Gloss left name-only — no reference build given.)
On an exact name match, preflight now reads the swatch's CMYK build via
asp_spotCmyk() and warns if any channel is off by more than ASP_CMYK_TOL (=1):
"Spot 'X' build is C.. but expected C..". Note: the sample data shows the CUT
LINE spot is named "White Gloss copy" (not CutContour) — cut-name expectation
unchanged pending confirmation.

## 2026-06-01 — v0.8.3 preflight validates material spot-color names

RasterLink matches spot colors by exact name, so added a doc-level preflight
check (`asp_checkMaterialSpots`) that compares every spot in the swatch palette
against a canonical list (`ASP_MATERIAL_SPOTS`, near top of host.jsx — edit to
match the swatch library): Black Gloss, Black Matt, Mirror gold gloss, Mirror
gold Matt, Mirror Silver Gloss, Mirror Silver Matt, SC White, White Gloss,
Gloss, Acrylic Gold. Wrong casing/spacing -> ERROR ("must be named exactly
'X'"); close misspelling (Levenshtein <= 2) -> WARN ("looks like a misspelling
of 'X'"); exact matches reported as an INFO "Material spots present: …" line.
Cut spots and [Registration] are skipped (cut naming is already checked per
sheet). Helpers added: asp_normName, asp_levenshtein. Runs automatically with
preflight after each Scan.

## 2026-06-01 — v0.8.2 removed source/thickness/substrate dropdowns

Those controls were inputs for the (now-removed) render, so they no longer
affected anything. Removed the Source dropdown (scan/preflight/colors now always
use "auto" detection) and the per-sheet Thickness/Substrate dropdowns. Each
sheet row is now just its title/meta + the color swatches. Dropped the dead
helpers (makeSelect/makeNumber/hasOption/handleStackChange/refreshLayerControls/
closest) and the stackList change listener.

## 2026-06-01 — v0.8.1 per-sheet color swatches back in the panel (HTML)

The color swatches that the old render drew via the info box (`asp_drawInfoBox`)
disappeared when the render was pulled. Restored as native panel UI: new host fn
`asp_sheetColorData(sourceMode)` returns per-sheet size, cut length, and a
colors[] list (spot/process, CMYK + isCut flag) with NO drawing — reusing the
same data helpers the info box used (`asp_collectSheetColors`,
`asp_silhouetteCutColor`, `asp_collectCutLengthPt`). main.js fetches it after
scan and injects swatch chips into each sheet row (CMYK→hex for the chip color,
cut-line color flagged). Styles added in styles.css (`.sheet-colors`,
`.swatch-chip`, etc.).

## 2026-06-01 — v0.8.0 pulled 3D render out of the panel

Panel scope narrowed to Scan (stack data: colors, substrate, thickness, sizes)
+ Preflight. Preflight now auto-runs after a successful scan via the standalone
`asp_preflightDocument` host fn (no artboard drawing). Removed from the panel
UI: Render Artboard, Export PNG, View controls (mode/angle/tilt + the 3D-on/off
toggle added earlier the same day), and the Shape-detection readout.

`jsx/host.jsx` left intact — all render functions (`asp_renderStack`,
`asp_drawStackPreview`, `asp_exportPreviewPNG`, …) remain present but unused, so
restoring is just `index.html` + `js/main.js`. Full snapshot (incl. host.jsx)
stashed in `/_stashed-render` with `RESTORE.md`. To revisit: copy the stashed
files back, run `install-macos.sh`, restart Illustrator.

## 2026-05-28 - v0.5.9 clear down-right stacking step (min step, recentred)

**Problem:** Top/front layer wasn't clearly down-right of the back layer. The
between-sheet offset used only the thin sheet's depth (~10-20px) and partly
cancelled against the per-sheet up-left thickness recede, so the step was tiny.

**Fix (jsx/host.jsx, asp_drawStackPreview):**
- Added minStep = max(18, faceH*0.06). Each higher sheet's FRONT is offset
  down+right (+depthDir; depthDirX>0 right, depthDirY<0 down) by stepAccum,
  which increments by max(minStep, depthPx)(+gap) per sheet -> every layer is
  clearly offset toward the viewer.
- Recomputed totalStep from the same per-sheet steps and recentred the stack
  span (spanX/spanY) on it; baseLeft/baseTop now just the back sheet's origin.
- Removed old depthAccum/totalDepthPx-based offset.

**Files:** jsx/host.jsx, index.html (v0.5.9), CSXS/manifest.xml (0.5.9).
**Checks:** node --check pass; no stray depthAccum; single minStep decl.

---

## 2026-05-28 - v0.5.8 grey front outline only on the TOP sheet

**Request:** stroke only the top rendered layer's front face, not every sheet.

**Fix (jsx/host.jsx):** loop passes isTop = (i === layers.length - 1) to
asp_drawLayerBlock (new param). The grey full-opacity outline copy is drawn only
when isTop. Lower sheets keep their thickness edge + translucent fill but no
front perimeter stroke.

**Files:** jsx/host.jsx, index.html (v0.5.8), CSXS/manifest.xml (0.5.8).
**Checks:** node --check pass; call/def arg counts match (13).

---

## 2026-05-28 - v0.5.7 flip extrude so stroked face reads as the FRONT

**Problem:** The grey outline appeared on the "back" panel. The stroked panel
(sheetFace) sat up-left while the thickness extruded DOWN+RIGHT, so the
viewer-facing/closest panel was the unstroked back -- the stroked one read as
behind.

**Fix (jsx/host.jsx, asp_drawLayerBlock):** negated the depth vector
(dvx=-depthDirX*depthPx, dvy=-depthDirY*depthPx) so the thickness now recedes
UP+LEFT behind sheetFace. sheetFace (solid fill + grey outline) is now the
closest/lowest viewer-facing FRONT face; back panel + slices sit up-left behind
it. Between-sheet stacking (loop) unchanged: higher sheets still step down+right
toward the viewer, consistent with the front-most face being down-right.

**Files:** jsx/host.jsx, index.html (v0.5.7), CSXS/manifest.xml (0.5.7).
**Checks:** node --check pass.

---

## 2026-05-28 - v0.5.6 crisp grey face outline (separate stroke-only copy)

**Problem:** v0.5.5 lost the grey face outline. The front face stroke shared the
item opacity (clear = 38%), so even a stroke was faint, and its colour was a
darkened-blue not grey.

**Fix (jsx/host.jsx):** front face now drawn as TWO stacked copies -- a
translucent fill copy (no stroke) + a full-opacity outline-only copy with a
solid grey stroke asp_rgb(90,90,90) @0.75. Fill and stroke can't have
independent opacity on one path, so splitting them gives a crisp grey perimeter
over translucent acrylic. asp_styleItem and asp_poly updated to accept a NULL
fill (filled=false) for the outline-only copy.

**Files:** jsx/host.jsx, index.html (v0.5.6), CSXS/manifest.xml (0.5.6).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.5.5 stepped-copy thickness (bulletproof, no interior line)

**Problem:** v0.5.4 still showed a faint straight diagonal across the circle.
Two contributors: the back panel's new perimeter STROKE stroked the circle
path's closing chord (a straight line across the shape), and the point-based
asp_extrudeWall could still emit a chord quad on curved paths.

**Fix (jsx/host.jsx, asp_drawLayerBlock):** abandoned point-based walls entirely
for a STEPPED-COPY extrusion -- every piece is a full duplicated silhouette, so
no point-math and no interior line/box can exist:
- BACK panel (full depth offset), NO stroke.
- `slices` = max(2, min(24, round(depthPx/3))) intermediate full-silhouette
  copies stepped from back toward front (via new `asp_offsetFace`), edge shade,
  NO stroke -> together they fill the thickness as a solid edge.
- FRONT panel on top, solid color, WITH the thin 0.75 perimeter stroke (only the
  front face is stroked, so no back-chord line shows).
- asp_extrudeWall / asp_silhouettePointsOnFace / asp_readAnchorPoints now unused.

**Files:** jsx/host.jsx, index.html (v0.5.5), CSXS/manifest.xml (0.5.5).
**Checks:** node --check pass; ES3 scan clean; no wall calls remain.

---

## 2026-05-28 - v0.5.4 wall facing-filter (kill box artifact) + half depth + face strokes

**User feedback (3):** (1) a "box-looking" artifact formed on the circle;
(2) halve depth for both 1/4" and 1/8"; (3) add a thin perimeter stroke around
the face renderings.

**Fix (jsx/host.jsx):**
- (1) asp_extrudeWall now draws ONLY viewer-facing rim segments. Computes
  polygon winding via signed area, derives the correct OUTWARD normal per edge
  (CCW: (ey,-ex); CW: (-ey,ex)), and skips any segment whose outward normal does
  not point along the depth vector (dot <= 0). This removes the far-rim quad /
  closing-segment quad that spanned the circle as a "box".
- (2) asp_layerDepthPx: 160 -> 80 px/inch (min 3). 1/4" ~= 20, 1/8" ~= 10.
- (3) Faces now carry a thin perimeter stroke: stroke = darkenColor(color,0.6),
  width 0.75, on both back and front panels (was front-only @0.5, back none).

**Files:** jsx/host.jsx, index.html (v0.5.4), CSXS/manifest.xml (0.5.4).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.5.3 parallel equal-size panels + own-bounds + real sidewalls

**User feedback (4 items):** (1) circle rendered too tall (disproportionate);
(2) sidewalls are important -- bring them back; (3) default views 7/7; (4) each
layer's front panel is offset down+right (good) but ALSO shrinks toward the
bottom-right -- it should be IDENTICAL in size, pure parallel offset, not a
perspective taper.

**Fix (jsx/host.jsx, asp_drawStackPreview + asp_drawLayerBlock):**
- (1) PROPORTIONS: each silhouette is now mapped through ITS OWN bounds
  (asp_itemBoundsRect) instead of the artboard rect, so a circle maps square->
  square and stays round. Panel size fw/fh come from the frame's real dims x a
  single sharedScale (from the largest shape) -> true relative sizes preserved.
- (4) PARALLEL EXTRUSION: all front panels use the SAME sharedScale (no per-layer
  falloff). Higher sheets are offset by +depthDir * depthAccum (down+right) only
  -- size is constant. Recentred the whole stack (panel span + offset span) in
  the available area via spanX/spanY/baseLeft/baseTop.
- (2) SIDEWALLS restored: asp_extrudeWall draws one quad per outline segment
  (front edge -> offset back edge) for ALL segments. Each quad is a simple 4-gon
  (can't self-intersect); the full set is the extrusion tube; front panel on top
  hides the upper wall, leaving thickness on the bottom/right. Replaces the
  v0.5.1 normal-filtered asp_extrudeBand that produced interior diagonals.
- (3) defaults already 7/7 (host + index.html).

**Files:** jsx/host.jsx, index.html (v0.5.3), CSXS/manifest.xml (0.5.3).
**Checks:** node --check pass; ES3 scan clean; no stale asp_extrudeBand refs.

---

## 2026-05-28 - v0.5.2 offset-band edge (no artifacts) + per-sheet groups

**Problem:** v0.5.1 quad-sweep wall STILL produced stray interior diagonals and
triangular slivers on the scalloped/concave cutlines (normal-direction test +
sharp-corner overlaps). User also wants each sheet grouped.

**Fix (jsx/host.jsx, asp_drawLayerBlock):**
- EDGE: dropped the per-segment quad sweep (asp_extrudeBand) entirely. Edge is
  now just the silhouette duplicated and shifted by the depth vector (backFace),
  drawn behind the front face -> only a thin crescent shows along the bottom/
  right. An offset copy can't self-intersect, so no diagonals/slivers.
- GROUPING: each sheet's pieces (back/edge + front + 2 labels) are added to a
  per-sheet GroupItem named `Sheet N — <thickness> <substrate>` (e.g.
  "Sheet 1 — 1/4" clear"). GroupItem exposes .pathItems/.textFrames, and
  duplicate(group) places into it, so asp_poly/asp_addText/asp_drawSilhouetteOnFace
  all work unchanged with the group as container.
- asp_extrudeBand / asp_silhouettePointsOnFace / asp_readAnchorPoints left
  defined but now unused.

**Files:** jsx/host.jsx, index.html (v0.5.2), CSXS/manifest.xml (0.5.2).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.5.1 extrude wall = per-segment quads (no more X crossing)

**Problem:** v0.5.0's side wall (one polygon = front points + reversed back
points) self-intersected into a big X across the interior on the concave/looping
cutlines (dome scallops, circle nubs). Render showed crossing diagonals, not a
clean edge.

**Fix (jsx/host.jsx, asp_extrudeBand):** rebuilt the wall as ONE quad PER
outline segment: for edge p[i]->p[i+1], quad = [front_i, front_i+1, back_i+1,
back_i] (back = front + depth vector). Only segments whose normal faces the
extrude direction are drawn (dot(normal, depthVec) >= 0), so the wall appears on
the viewer-facing bottom/right edge and individual quads can never cross into an
X. Robust for arbitrary cutlines.

**Files:** jsx/host.jsx, index.html (v0.5.1), CSXS/manifest.xml (0.5.1).
**Checks:** node --check pass; ES3 scan clean.

NOTE: if the re-render still shows outlines-only (no translucent fill), that is
Illustrator's Outline view mode (Cmd+Y) -- toggle back to Preview. Fill logic
(clear = light blue @ 38%) is unchanged and worked in v0.4.9.

---

## 2026-05-28 - v0.5.0 SOLID slabs: connecting side walls (real extruded sheets)

**Problem:** v0.4.9 drew each sheet as two FLAT faces (front + offset back) with
empty space between -- they read as 4 flat cards, not solid sheets. User wants
4 faces BUT with the edges connecting them so each sheet looks like a real
extruded acrylic slab.

**Fix (jsx/host.jsx):**
- Each sheet now = BACK face + connecting SIDE WALL + FRONT face (one slab).
- New `asp_silhouettePointsOnFace`: duplicates the silhouette, maps it onto the
  front face, reads its anchor points (`asp_readAnchorPoints`, handles path /
  compoundPath / group), removes the temp copy.
- New `asp_extrudeBand`: builds ONE filled polygon = front outline points
  followed by the back outline points (front shifted by the depth vector) in
  reverse -> fills the volume between front and back as the slab's thickness.
  Drawn in the darker edge shade, between back and front faces. nonzero fill so
  any concave self-overlap (dome scallops) still fills solid; the front face on
  top hides the upper overlap, leaving a clean bottom/right edge.
- Extrude direction changed to DOWN + slightly RIGHT: depthDirX = +sin(angle),
  depthDirY = -sin(tilt) (Y up in AI). Stacking offset sign flipped so each
  higher sheet is pulled toward the viewer (up-left) over the lower one.

**Files:** jsx/host.jsx, index.html (v0.5.0), CSXS/manifest.xml (0.5.0).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.4.9 drop artwork overlay (extra shapes / red cutline) + edge no-stroke

**Problem:** Render showed ~4-5 overlapping translucent shapes plus a red
outline, instead of 2 clean sheets. Cause: '1st surface' art was checked, so
`asp_duplicateArtworkToFace` pasted a copy of the WHOLE artboard's artwork
(including the red cutline path) on top of each slab -- on top of the slab's
own back+front faces. That multiplied the shapes and re-introduced the cutline.

**Fix (jsx/host.jsx, asp_drawLayerBlock):**
- Removed BOTH art-overlay passes (`asp_duplicateArtworkToFace`) and the
  `asp_artStripe` calls. Each sheet now draws EXACTLY two paths: a darker
  back/edge face (thickness band) + the solid front face. The silhouette is the
  acrylic piece; no raw artboard art is pasted over it. (`asp_duplicateArtworkToFace`
  / `asp_artStripe` left defined but uncalled.)
- Back/edge face stroke set to null (no outline on the thickness band).

Depth scale (160 px/inch) and 7/7 rotation unchanged -- the apparent "spread"
was the duplicated art, not the offset; with 2 paths/sheet the stack reads tight.

**Files:** jsx/host.jsx, index.html (v0.4.9), CSXS/manifest.xml (0.4.9).
**Checks:** node --check pass; no remaining art-fn calls.

---

## 2026-05-28 - v0.4.8 artboard-relative position + thickness extrusion (3D Classic match)

**Goal (user):** Match the manual Illustrator 3D-Classic render. Shapes must
keep their real position within their (identical, registered) artboards after
rendering -- NOT be re-centered. Depth auto from thickness (~40 for 1/4",
~20 for 1/8"). Rotation default 7deg/7deg, controls kept. Solid extruded edge,
darker shade. Stack order: cutline-1 = back/bottom, higher = toward viewer.

**Changes (jsx/host.jsx, asp_drawStackPreview + asp_drawLayerBlock):**
- POSITION: every sheet now maps its silhouette through its ARTBOARD rect
  (`layers[i].bounds`) onto ONE shared face rectangle. Because the artboards
  are identical and registered, each shape lands at its true in-artboard offset
  -- the circle keeps its real spot on the dome instead of floating centered.
  Removed the per-shape own-bounds fit + concentric centering from v0.4.5.
- DEPTH: new `asp_layerDepthPx(thickness)` = max(6, thickness * 160 px/inch),
  so 1/4"->40, 1/8"->20, matching the manual render. `asp_totalDepthPx` sums it
  for vertical centering.
- EXTRUSION: each sheet draws a SOLID back/edge face (silhouette mapped onto the
  face pushed back by depthPx along the rotation direction, darker shade
  asp_darkenColor 0.78) THEN the front face on top -- the overlap reveals the
  slab thickness. New helper `asp_drawSilhouetteOnFace`.
- STACK ORDER: draw loop goes index 0 (cutline-1) = back/bottom forward; each
  sheet offset toward viewer by the depth accumulated under it (depthAccum).
- ROTATION: host defaults angle/tilt to 7/7 (was 18/12); depthDirX/Y from
  sin(angle)/sin(tilt) set the extrusion offset direction.
- Removed now-dead vars (projection/thicknessScale/maxStackDepthPx/stackRevealPx)
  from the draw routine. `asp_projection` left defined but unused.

**index.html:** viewAngle/viewTilt defaults 7/7 (step 1). **main.js:** unchanged
defaults read straight from the inputs.

**Files:** jsx/host.jsx, index.html (v0.4.8), CSXS/manifest.xml (0.4.8).
**Checks:** node --check pass (host via stdin, main.js); ES3 scan clean;
call-site/def arg counts match (12).

---

## 2026-05-28 - v0.4.7 scale-then-reposition placement (matrix anchor abandoned)

**Problem:** v0.4.6 (DOCUMENTORIGIN) STILL placed slabs outside artboard #3 --
tower above it, circle far to the upper-right. The matrix TX/TY were not being
honored regardless of anchor (CENTER or DOCUMENTORIGIN), so pieces stayed near
their source cutlines.

**Fix (jsx/host.jsx):** abandoned the affine-matrix placement entirely.
`asp_transformItemToFace` now (1) resizes the duplicated item non-uniformly to
the face's width/height via `item.resize(sx, sy, ... TOPLEFT)`, then (2) reads
the item's real `geometricBounds` and `translate()`s its top-left corner onto
the face's top-left corner. This is deterministic and anchor-independent.
`asp_transformGroupToFace` now delegates to the same function. (`asp_faceMatrix`
left in place, now unused.)

**Files:** jsx/host.jsx, index.html (v0.4.7), CSXS/manifest.xml (0.4.7).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.4.6 silhouettes render INSIDE the preview artboard

**Problem:** The rendered slabs landed OUTSIDE preview artboard #3 (up/right,
between the source artboards) even though the title/source text drew correctly
inside #3.

**Root cause:** `asp_transformItemToFace` / `asp_transformGroupToFace` applied
the placement matrix with `Transformation.CENTER`. The matrix encodes an
ABSOLUTE placement (TX/TY map the source-bounds origin onto the face origin in
document coords), but CENTER re-anchors the transform on the item's own
bounding-box center and discards TX/TY -- so each piece stayed wherever the
original cutline sat (near its source artboard), outside the preview artboard.
Text labels used absolute coordinates directly, so only the slabs drifted.

**Fix (jsx/host.jsx):** apply both transforms about
`Transformation.DOCUMENTORIGIN` so the absolute matrix lands the pieces in the
preview artboard as intended.

**Files:** jsx/host.jsx, index.html (v0.4.6), CSXS/manifest.xml (0.4.6).
**Checks:** node --check pass; no functional Transformation.CENTER refs remain.

---

## 2026-05-28 - v0.4.5 shared scale + concentric registration (true rel. size)

**Problem:** v0.4.4 stacked correctly but each sheet was fit to the box
INDEPENDENTLY, so the smaller circle (802x716) was blown up and the larger
tower (924x1071) shrunk until they looked the same size. Real relative sizes
were lost (circle should be smaller than the tower).

**Fix (jsx/host.jsx, asp_drawStackPreview):**
- Two-pass loop. PASS 1 resolves every sheet's silhouette + real dimensions and
  finds the largest (maxRealW/maxRealH), then computes ONE `sharedScale` =
  fit-largest-to-box. PASS 2 draws every sheet at that same scale, so each
  keeps its TRUE relative size.
- Vertical registration: each sheet is now centered on a common centerline
  (`boxCenterY`), so a smaller shape sits concentric inside a larger one instead
  of hanging from a shared top edge. Matches how sheets physically stack.

**Files:** jsx/host.jsx, index.html (v0.4.5), CSXS/manifest.xml (0.4.5).
**Checks:** node --check pass; ES3 scan clean.

---

## 2026-05-28 - v0.4.4 shared footprint, one piece per sheet, aspect-correct

**Problem (v0.4.3 still wrong, three symptoms):** (1) circle rendered with wrong
proportions; (2) sheets still did not stack on top of each other; (3) two
artboards produced FOUR pieces instead of two.

**Root causes:**
1. FOUR pieces: `asp_drawSilhouetteSlab` drew TWO copies of each silhouette
   (an edge sliver + the face). On a shape with no flat top (circle) the sliver
   ringed the whole curve, reading as a second full outline. 2 copies x 2
   sheets = 4 pieces.
2. Wrong proportions: each sheet's front rect was sized from its ARTBOARD
   dimensions (widthPt/heightPt), so the silhouette was stretched to the
   artboard aspect (a circle on a tall artboard became an oval).
3. No stacking: because each sheet's footprint came from its own artboard size,
   the two faces had different shapes/positions and never registered over one
   another.

**Fix (jsx/host.jsx):**
- `asp_drawStackPreview` loop: now resolves each sheet's silhouette FIRST,
  derives the shape's own aspect ratio, and fits it inside ONE shared footprint
  box (boxW x boxH) centered at a single boxCenterX. Every sheet uses the same
  centered box, so the pieces register and stack on top of each other. Vertical
  offset between sheets (stack offset) supplies the sense of thickness.
- `asp_drawLayerBlock`: signature now takes the pre-resolved `found` and
  `silRect` (no longer re-resolves the silhouette internally); draws ONE piece.
- `asp_drawSilhouetteSlab`: rewritten to draw exactly ONE path -- the silhouette
  mapped (through its own bounds) onto the front face, solid fill + hairline
  edge stroke. Removed the second edge-sliver copy entirely. Two sheets now =
  two pieces.

**Files:** jsx/host.jsx, index.html (v0.4.4), CSXS/manifest.xml (0.4.4).
**Checks:** node --check pass; ES3 scan clean.

**CONFIRMED FIXED by user (screenshot):** two sheets now render as exactly two
pieces, correctly proportioned, registered and stacked on top of each other
(dome behind, circle centered on top) -- the intended production stack.
Remaining = polish only: both sheets are "Clear" substrate but render near-black
(substrate color/opacity appearance), and a per-sheet thickness edge is still
desired. Geometry/stacking goal is DONE.

---

## 2026-05-28 - v0.4.3 silhouettes map through own bounds (real stacking)

**Problem:** Even after v0.4.2, the two sheets did not stack on top of each
other. Each rendered shape landed next to its OWN artboard (dome above Artboard
1, circle right of Artboard 2) instead of converging on one shared stacked
spot.

**Root cause:** `asp_drawSilhouetteSlab` mapped each silhouette through the
sheet's ARTBOARD rect as the source coordinate frame. The face matrix maps
sourceBounds -> face, so the silhouette landed offset by exactly how far the
cutline sat from its artboard's origin. Two cutlines positioned differently
relative to their artboards never converged.

**Fix (jsx/host.jsx):**
- New helper `asp_itemBoundsRect(item)`: returns the item's own
  geometricBounds (falls back to visibleBounds) as [left, top, right, bottom].
- `asp_drawLayerBlock`: when a silhouette is found, compute `silBounds =
  asp_itemBoundsRect(silhouette)` and pass THAT to the slab instead of the
  artboard `sourceBounds`. Each silhouette now maps from its own bounds onto
  the shared, centered, vertically-stacked face — so all sheets stack on top of
  each other regardless of where their cutline sits in the document.

**Note:** Art overlays (`asp_duplicateArtworkToFace`) still use the artboard
frame so art registers to the artboard. If a future file has BOTH a cutline
and surface art, that art/outline registration may need reconciling — deferred
(current files are cutline-only).

**Files:** jsx/host.jsx, index.html (v0.4.3), CSXS/manifest.xml (0.4.3).
**Checks:** node --check pass; ES3 scan clean; xmllint OK.

---

## 2026-05-28 - v0.4.2 straight stacking + single-piece sheets

**Problem (user-reported, two bugs):**
1. Shapes rendered up-and-to-the-right OUTSIDE their own artboards instead of
   stacking. (v0.4.0 introduced a diagonal `depthSlantX` offset that overshot.)
2. Each sheet rendered as TWO copies of the same shape — one solid color, one
   identical shape with a heavy gray stroke — so two artboards looked like 4
   pieces.

**Fix:**
- `asp_drawStackPreview`: reverted the v0.4.0 `depthSlantX` diagonal slant.
  Sheets now stack straight up by thickness only (no sideways shift), so each
  sheet sits directly on top of the one below with its lower edge peeking out.
- `asp_drawSilhouetteSlab`: no longer draws the silhouette as two full
  gray-stroked outlines. Now draws a thin EDGE SLIVER (capped at 2–8px, darker
  edge color, no stroke) first, then ONE solid front face on top with only a
  hairline edge-colored stroke. Each sheet reads as a single piece with a
  subtle thickness edge.
- Fallback path (no silhouette found) updated to match: thin edge band + single
  solid front face.
- `asp_styleItem` and `asp_poly`: now skip the stroke entirely when strokeColor
  is null / strokeWidth is 0 (previously forced `stroked = true`), enabling the
  no-outline edge sliver.

**Files:** jsx/host.jsx, index.html (v0.4.2), CSXS/manifest.xml (0.4.2).
**Checks:** node --check (host.jsx via stdin, main.js) pass; ES3 scan clean;
xmllint manifest OK.

---

## 2026-05-28 - v0.3.9 per-sheet numbered cutlines (shared cutline layer)

**Problem:** With both sheets sharing one document and the cutlines living on a
single dedicated `cutline` layer, every sheet rendered with the SAME outline
(sheet 2 drew sheet 1's cutline). The per-layer search only looked at the
sheet's own layer, so a dedicated cutline layer was either invisible to it or
shared indiscriminately.

**Fix (jsx/host.jsx):**
- `asp_scanLayers`/`asp_scanArtboards`/`asp_makeLayer`: each scanned sheet now
  carries a 1-based `stackNumber` (bottom sheet = 1, counting only kept sheets).
- `asp_findSilhouetteItem` (layers mode): now ALSO searches any cutline/outline-
  named layer document-wide (`asp_collectCutlineLayerPaths`), not just the
  sheet's own layer. Each candidate is matched to its sheet by a trailing number
  in the path's or its layer's name.
- New helpers: `asp_collectCutlineLayerPaths`, `asp_silhouetteNumber`,
  `asp_trailingNumber`.
- Detection priority is now: numbered cutline matching this sheet's stackNumber
  -> unnumbered (shared) cutline -> largest closed path -> rectangle. Diagnostics
  report which, and show the matched number.

**Convention:** Put each sheet's outline on the dedicated `cutline` layer and
name the PATH (or a sublayer) with a trailing number = stack position, e.g.
`cutline-1` for the bottom sheet, `cutline-2` for the next, etc. An unnumbered
cutline applies as a shared outline to any sheet without its own numbered match.

**Verification:** `node --check` on host.jsx and main.js OK; ES3 scan CLEAN.

---

## 2026-05-28 - v0.3.8 straight-on projection + robust cutline detection + diagnostics

**State:** Reworked the renderer to a true front/top product view and made
layer-named cutline detection reliable, with per-layer shape diagnostics in the
panel.

**Files changed:**
- `jsx/host.jsx`
  - Rewrote `asp_projection(...)`: front face is now an axis-aligned rectangle;
    only the shallow top-face reveal is sheared. `tilt` drives reveal depth,
    `angle` drives a small horizontal shear. Removed the old `depthX/depthY`
    side-stacking that produced the side view. Both iso and perspective are
    shallow; perspective slightly deeper per spec.
  - Rewrote `asp_drawStackPreview(...)`: centers the plaque, stacks layers with a
    modest vertical offset (summed-thickness reveal capped to a fraction of the
    face), exploded gap sized off a single edge.
  - Rewrote `asp_drawLayerBlock(...)` / `asp_drawSilhouetteSlab(...)`: front face
    (substrate + art) is dominant; thickness shows as a short top-edge reveal,
    clamped to the layer thickness. Silhouette path maps onto the front face and
    onto the reveal copy.
  - `asp_artStripe(...)`: subtle sheen band on the front face, only when a
    metallic tint is set.
  - Rewrote `asp_findSilhouetteItem(...)` to return `{item, shape, via, reason}`.
    Detection priority: cutline-named layer/sublayer/path -> largest closed path
    -> rectangle. Now recurses sublayers via `asp_collectClosedPaths(...)`.
  - `asp_scanLayers(...)` now skips the preview layer and any top-level layer
    named with a cutline keyword, so guide layers are not scanned as sheets.
  - `asp_renderStack(...)` collects per-layer diagnostics and returns them as
    `shapes` in the reply; legend prints the shape source per layer.
- `js/main.js` - renders a per-layer shape-detection list and a one-line summary
  after render; clears it on each scan. View is synced from controls immediately
  before render and export (unchanged, verified).
- `index.html` - clamped Angle (-60..60) and Tilt (0..45) ranges, added a view
  hint, added a Shape-detection diagnostics section; version bumped to v0.3.8.
- `styles.css` - styling for the diagnostics list and hints.
- `CSXS/manifest.xml` - ExtensionBundleVersion bumped to 0.3.8.
- `install-macos.sh` - hardened the destructive step: basename must equal the
  extension id, explicit symlink-vs-dir-vs-file handling, re-checked guards
  immediately before remove/copy.

**Convention chosen for cutline/outline:**
- Layers model: each sheet = one top-level Illustrator layer; put the closed
  cutline path on that layer or a sublayer of it, named `cutline`/`outline`/
  `shape`/`profile`/`cut`. The path itself may be unnamed.
- Artboards model: any closed cutline-named path falling within an artboard
  defines that sheet; a single shared `cutline` layer holding all the per-sheet
  paths works too.
- Cutline/guide paths are excluded from printed-artwork duplication.
- Fallback order: cutline -> largest closed path -> rectangle (reported).

---

## 2026-05-28 - v0.3.7 layer-named cutline support

**State:** Added a more practical Illustrator workflow for acrylic shape
definition.

**Files changed:**
- `jsx/host.jsx` - silhouette detection now accepts closed paths on layers named
  `cut`, `cutline`, `outline`, `shape`, or `profile`, even when the path item
  itself is unnamed.

**Implemented behavior:**
- Users can name a layer `cutline`/`outline` and place the acrylic perimeter path
  on that layer.
- Artwork on named guide/cutline layers is excluded from printed artwork
  duplication.

---

## 2026-05-28 - v0.3.6 clipping order hardening

**State:** Fixed Illustrator runtime error: "top item in the group must be a
path item."

**Files changed:**
- `jsx/host.jsx` - clipping path is now transformed and brought to front before
  being marked as the clipping path; clipping failures are caught so rendering
  continues instead of aborting.

---

## 2026-05-28 - v0.3.5 shallower product-view projection

**State:** Adjusted the default render away from a side-view/isometric-heavy
look toward a mostly straight-on product view with a slight angle.

**Files changed:**
- `index.html` - default view controls changed to angle 18, tilt 12.
- `jsx/host.jsx` - default scan view changed to angle 18, tilt 12; projection
  skew and thickness depth are reduced.

**Implemented behavior:**
- The stack should read closer to a normal front/top view with a subtle top-face
  reveal instead of a strong side-stacked view.
- Thickness is still visible, but less visually dominant.
- Perspective mode remains slightly stronger than isometric, but both are now
  shallow product-view projections.

---

## 2026-05-28 - v0.3.4 source-shaped acrylic silhouettes

**State:** Improved rendering for non-rectangular acrylic shapes.

**Files changed:**
- `jsx/host.jsx` - detects a per-layer silhouette path and uses it for the
  acrylic top face, lower edge shadow, and artwork clipping.

**Implemented behavior:**
- Preferred silhouette is a closed path named with `cut`, `cutline`, `outline`,
  `shape`, or `profile`.
- Fallback silhouette is the largest closed path on the source layer/artboard.
- Named silhouette/cut paths are excluded from printed artwork duplication so
  production guide paths do not render as ink.
- Projected source artwork is clipped to the detected silhouette when one is
  available.

**Known limits:**
- The edge is currently a shaped lower shadow plus shaped top face, not a true
  full side-wall mesh around every bezier segment. This should make plaques read
  as non-rectangular while keeping the render stable.

---

## 2026-05-28 - v0.3.3 active view controls

**State:** Fixed view controls that were previously UI-only.

**Files changed:**
- `jsx/host.jsx` - render projection now reads `stack.view.mode`,
  `stack.view.angle`, and `stack.view.tilt`.

**Implemented behavior:**
- Angle changes the projected top-face direction and skew.
- Tilt changes the visible top-face depth.
- Perspective mode uses stronger depth offsets than isometric.
- Exploded mode keeps the same projection controls and adds layer separation.
- Render subtitle now includes the active mode/angle/tilt for visual
  confirmation.

---

## 2026-05-28 - v0.3.2 projected source artwork

**State:** Render now attempts to include the actual Illustrator artwork from
each scanned source layer/artboard in the preview, instead of drawing only
material blocks and generic stripes.

**Files changed:**
- `jsx/host.jsx` - duplicates source page items into the preview layer and
  applies an affine transform that maps the source artboard/canvas rectangle
  onto each layer's isometric top face.

**Implemented behavior:**
- Artboard mode duplicates visible, unlocked page items whose bounds intersect
  that source artboard.
- Layer mode duplicates visible, unlocked page items from the corresponding
  top-level Illustrator layer.
- Source artwork is registered by the source artboard/canvas bounds, preserving
  shared-origin alignment between stack layers.
- 2nd-surface artwork is drawn first at lower opacity for clear/frosted layers;
  1st-surface artwork is drawn above it.
- Preview-layer items are excluded so rerendering does not duplicate the
  generated preview back into itself.

**Known limits:**
- Artwork is projected onto the top face by affine transform and is not clipped
  to the face polygon yet.
- Complex Illustrator appearances may duplicate with Illustrator's native
  duplicate behavior; locked/hidden/source preview items are skipped.

---

## 2026-05-28 - v0.3.1 render artboard + PNG export

**State:** Enabled the Render Artboard and Export PNG actions that were
placeholders in v0.3.0.

**Files changed:**
- `jsx/host.jsx` - added `asp_renderStack(stackJson)` and
  `asp_exportPreviewPNG(stackJson)`.
- `js/main.js` - enables Render/Export after a successful scan, sends the
  current stack settings to ExtendScript, and reports render/export results in
  the status area.

**Implemented behavior:**
- Render creates or updates an `Acrylic Stack Preview` artboard and layer in the
  active Illustrator document.
- The renderer draws a clean technical stack preview: scaled top faces, visible
  edge thickness, substrate color/transparency, metallic tint stripes, basic
  layer labels, and a bottom-to-top legend.
- Exploded view uses the configured view mode to add spacing between layers.
- Export writes the preview artboard as a PNG to the Desktop using the document
  name plus `_AcrylicStackPreview.png`.

**Known limits:**
- This first renderer visualizes the configured stack model and material cues.
  It does not yet extract and project the real Illustrator artwork shapes from
  each source layer/artboard.

---

## 2026-05-28 - v0.3.0 scanner + configurable stack list

**State:** Added the first product-facing milestone on top of the working CEP
bridge. The panel now scans the open Illustrator document and builds the stack
model from either artboards or top-level Illustrator layers.

**Files changed:**
- `jsx/host.jsx` - added `asp_scanDocument(sourceMode)`, JSON loading via
  `jsx/json2.js`, auto/artboards/layers source selection, artboard/layer
  scanners, name-hint parsing for stock thickness/substrate/metal/topcoat, and
  safe JSON error replies.
- `index.html` - replaced the bridge-test-only UI with source selection, scan,
  stack list, view controls, disabled render/export action placeholders, and a
  compact Ping diagnostic.
- `js/main.js` - loads and verifies both `asp_ping()` and `asp_scanDocument()`,
  calls the scanner, parses JSON, renders bottom-to-top stack rows, and keeps
  per-layer settings editable in panel state.
- `styles.css` - added dense CEP panel styling for source controls, stack rows,
  per-layer fields, and view/action controls.
- `install-macos.sh` - changed install from symlink to copy and added path
  guards before removing/replacing the installed extension.

**Implemented behavior:**
- Auto source selection follows the spec: use artboards when there are 2+,
  otherwise layers when there are 2+, with a single-artboard fallback so simple
  test documents still scan.
- Stack model shape remains:
  `{ docName, source, scannedAt, layers: [], view: {} }`.
- Defaults remain `thickness: 0.125`, `substrate: clear`, `art1stSide: true`,
  `art2ndSide: false`, `metallicTint: none`, `topcoat: none`.
- 2nd-side controls are enabled only for clear/frosted substrates.
- Artboard item counts are estimated from bounds intersection and do not modify
  the user's active Illustrator selection.

**Still pending:**
- Persist settings into the Illustrator document.
- Render the technical 3D visualization onto a new artboard.
- Export the visualization as PNG.
- Decide the open product questions for mirror default tint and clear/frosted
  default 2nd-side behavior.

---

## 2026-05-28 — PIVOT to CEP; v0.2.0 scaffold + bridge (steps 1–2)

**Why the pivot:** UXP dead end. Illustrator's UXP is internal to Adobe only —
not open to third-party devs as of 2026. UXP Developer Tool showed Illustrator
as "App not supported" (host not connectable, not a manifest problem).
Verified via Adobe forums + Mapsoft writeups. CEP is the only public path for
third-party Illustrator panels today.

**State:** Full CEP scaffold. Panel docks via Window > Extensions. CSInterface
bridge round-trips: panel button → `asp_ping()` in host.jsx → returns app name,
version, active doc, artboard + layer counts. This validates the whole pipeline
that failed under UXP. No scanner/renderer yet.

**Architecture change from UXP version:**
- Two worlds now: panel (HTML/JS in Chromium webview) + host (ExtendScript in
  Illustrator's engine), talking over CSInterface.evalScript bridge.
- Scanner/renderer logic moves into host.jsx (ExtendScript, ES3-era — no
  const/let/arrow fns; json2.js polyfill bundled for when we return structured
  data in step 3).
- Install is Terminal script + symlink, not UXP Developer Tool.

**Files created:**
- `CSXS/manifest.xml` — ExtensionManifest v11.0, Host ILST [26.0,99.9],
  RequiredRuntime CSXS 9.0, panel geometry, CEF flags (--enable-nodejs,
  --mixed-context)
- `index.html` — bridge-test UI (Ping button + result pre)
- `styles.css` — ported dark theme + monospace result block
- `js/CSInterface.js` — Adobe official v11.0.0, fetched from Adobe-CEP GitHub
- `js/main.js` — controller: loads host.jsx via $.evalFile on startup, ping
  handler parses pipe-delimited reply
- `jsx/host.jsx` — `asp_ping()` returns pipe-delimited app/doc info (JSON-free
  for now to keep step 1-2 minimal)
- `jsx/json2.js` — Crockford public-domain JSON polyfill (for step 3+)
- `.debug` — remote debugging on port 8088
- `install-macos.sh` — sets PlayerDebugMode on CSXS.11 AND .12, flushes
  cfprefsd, symlinks into user CEP extensions dir
- `README.md` — install/debug/troubleshoot

**Key decisions / gotchas captured:**
- **CSXS.12 is critical**: Illustrator 29.5+ (incl. 30.4) uses CSXS.12. Setting
  only CSXS.11 → blank panel. Install script sets both. This is the #1 reason
  CEP extensions break on CC updates.
- Open-ended host max version [26.0,99.9] is fine for LOCAL install. Only the
  Exchange/Developer Distribution Platform rejects max > supported max (would
  matter only if we publish a .zxp there).
- Bridge reply is pipe-delimited string for now (no JSON dependency until
  step 3 when host.jsx loads json2.js and returns the stack model).
- Symlink install means the unzip location must be stable (documented in README).

**Carries over UNCHANGED from UXP design:**
- Stack model shape (docName/source/layers[]/view)
- Per-layer config fields (thickness, substrate, art1stSide, art2ndSide,
  metallicTint, topcoat)
- Render approach (projection, edge strips, substrate opacity, mirror gradients,
  exploded = multiply Z offset)
- Defaults: thickness 0.125, substrate clear, bottom = first in array
- 2nd-surface art mirrored at printer (post-Illustrator) → renderer shows
  art as-drawn, no flip

**Open questions still pending from before (for step 4 UI):**
- Mirror substrate → default metallic tint to "silver"?
- Clear/frosted substrate → auto-enable art2ndSide?
- Any name-parsing for 1st/2nd side, or UI-only?

**Next milestone (step 3):**
- host.jsx: load json2.js, port scanDocument (artboard + layer scanners,
  name-hint parser), return stack model as JSON string
- main.js: parse JSON, render read-only stack list
- Re-add source toggle (auto/artboards/layers) to panel

---

## 2026-05-27 — v0.1.0 scaffold + scanner (UXP — ABANDONED)

Built a UXP plugin (manifest v5/v6, scanner.js, panel UI). Loaded into UXP
Developer Tool 2.2.1 but Illustrator showed "App not supported" — UXP not
available to third-party Illustrator devs. Logic was sound; delivery mechanism
wrong. Superseded by the CEP build above. Original files retained in
acrylic-stack-preview/ for reference (scanner logic ports directly to host.jsx).

Stack model shape (locked, carried into CEP):
```
{ docName, source, scannedAt,
  layers: [{ id, name, sourceRef, sourceType, thickness, substrate,
             art1stSide, art2ndSide, metallicTint, topcoat }],
  view: { mode, angle, tilt } }
```
