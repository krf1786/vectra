// host.jsx - Illustrator-side ExtendScript.
// ExtendScript is ES3-era. Keep this file free of const/let/arrow functions.

var ASP_HOST_FILE = new File($.fileName);
var ASP_HOST_DIR = ASP_HOST_FILE.parent;
var ASP_PREVIEW_ARTBOARD_NAME = "Vectra Preview";
var ASP_PREVIEW_LAYER_NAME = "Vectra Preview";

// When true, artwork captured onto a sheet's face is clipped to the cut shape.
// Currently OFF: clipping PDF artwork (which carries its own nested clip groups)
// inside an outer mask makes Illustrator render the group empty, so the art is
// drawn unclipped (it can overflow the silhouette edges). The clip code path is
// kept below, gated on this flag, for when a reliable masking approach is added.
var ASP_ART_CLIP_TO_SHAPE = false;

// Canonical material / special-color spots, EXACTLY as RasterLink expects them
// (RasterLink matches spot colors by name, case- and spelling-sensitive).
// Preflight checks every spot color in the document against this list: wrong
// casing/spacing -> fail, likely misspelling -> warn, and for an exact name
// match it also verifies the swatch's CMYK build against {c,m,y,k} below (off
// by more than ASP_CMYK_TOL on any channel -> warn). Omit c/m/y/k to skip the
// CMYK check for that entry (e.g. "Gloss", which has no reference build).
// Edit to match your swatch library. Cut-line spots are handled separately.
var ASP_CMYK_TOL = 1;
var ASP_MATERIAL_SPOTS = [
    { name: "Black Gloss",         c: 100, m: 100, y: 79,  k: 58 },
    { name: "Black Matt",          c: 100, m: 100, y: 100, k: 0  },
    { name: "Mirror gold gloss",   c: 0,   m: 13,  y: 60,  k: 20 },
    { name: "Mirror gold Matt",    c: 0,   m: 13,  y: 60,  k: 5  },
    { name: "Mirror Silver Gloss", c: 0,   m: 0,   y: 0,   k: 35 },
    { name: "Mirror Silver Matt",  c: 0,   m: 0,   y: 0,   k: 20 },
    { name: "White Gloss",         c: 0,   m: 10,  y: 0,   k: 0  },
    { name: "Acrylic Gold",        c: 0,   m: 20,  y: 80,  k: 30 },
    { name: "Gloss" }
];

// The cut-contour spot. RasterLink matches the cut by name, so the build is
// just for on-screen visibility (standard magenta). Kept separate from the
// material list so material-name validation/inference never treats it as a
// material — cut spots are recognized by name (asp_isCutSpotName).
var ASP_CUT_SPOT = { name: "CutContour", c: 0, m: 100, y: 0, k: 0 };

// Special-ink spots (white / clear). RasterLink routes these to the white and
// clear ink units by NAME; their CMYK here is only a light on-screen preview so
// you can see where the ink goes (edit freely — it does not affect output). The
// actual 100% density per unit is set in RasterLink's Special Colour settings.
// Kept out of material validation/inference (recognized by name below).
var ASP_SPECIAL_SPOTS = [
    { name: "White", c: 10, m: 0,  y: 0, k: 0 },
    { name: "Clear", c: 0,  m: 0,  y: 0, k: 20 }
];

function asp_isSpecialSpotName(name) {
    var nn = asp_normName(name);
    var i;
    for (i = 0; i < ASP_SPECIAL_SPOTS.length; i += 1) {
        if (asp_normName(ASP_SPECIAL_SPOTS[i].name) === nn) { return true; }
    }
    return false;
}

function asp_ensureJSON() {
    if (typeof JSON !== "undefined" && JSON.stringify && JSON.parse) {
        return true;
    }

    // Resolve json2.js robustly. When CEP auto-loads this file via the manifest
    // <ScriptPath>, $.fileName is not set, so ASP_HOST_DIR collapses to root.
    // The bridge sets ASP_JSX_DIR to the real /jsx folder; prefer that, then
    // fall back to ASP_HOST_DIR (valid when loaded via $.evalFile).
    var candidates = [];
    try { if (typeof ASP_JSX_DIR !== "undefined" && ASP_JSX_DIR) { candidates.push(ASP_JSX_DIR + "/json2.js"); } } catch (e0) {}
    try { if (ASP_HOST_DIR && ASP_HOST_DIR.fsName) { candidates.push(ASP_HOST_DIR.fsName + "/json2.js"); } } catch (e1) {}

    var jsonFile = null;
    var i;
    for (i = 0; i < candidates.length; i += 1) {
        var f = new File(candidates[i]);
        if (f.exists) { jsonFile = f; break; }
    }
    if (!jsonFile) {
        throw new Error("json2.js not found. Looked in: " + (candidates.length ? candidates.join(", ") : "(no candidate paths)"));
    }

    $.evalFile(jsonFile);
    if (typeof JSON === "undefined" || !JSON.stringify) {
        throw new Error("json2.js loaded but JSON.stringify is unavailable.");
    }

    return true;
}

function asp_reply(obj) {
    asp_ensureJSON();
    return JSON.stringify(obj);
}

function asp_ping() {
    try {
        var appName = app.name;
        var version = app.version;
        var hasDoc = (app.documents.length > 0);
        var docName = hasDoc ? app.activeDocument.name : "(no document open)";
        var abCount = hasDoc ? app.activeDocument.artboards.length : 0;
        var layerCount = hasDoc ? app.activeDocument.layers.length : 0;

        return [
            "ok",
            appName,
            version,
            docName,
            String(abCount),
            String(layerCount)
        ].join("|");
    } catch (e) {
        return "err|" + e.toString();
    }
}

function asp_scanDocument(sourceMode) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({
                ok: false,
                error: "No Illustrator document is open."
            });
        }

        var doc = app.activeDocument;
        var requested = sourceMode || "auto";
        var source = asp_chooseSource(doc, requested);
        var layers = [];

        if (source === "artboards") {
            layers = asp_scanArtboards(doc);
        } else if (source === "layers") {
            layers = asp_scanLayers(doc);
        } else {
            return asp_reply({
                ok: false,
                error: "Unsupported source mode: " + requested
            });
        }

        return asp_reply({
            ok: true,
            stack: {
                docName: doc.name,
                source: source,
                sourceRequested: requested,
                scannedAt: asp_nowStamp(),
                layerCount: layers.length,
                layers: layers,
                view: {
                    mode: "isometric",
                    angle: 18,
                    tilt: 12
                }
            }
        });
    } catch (e) {
        try {
            return asp_reply({
                ok: false,
                error: e.toString()
            });
        } catch (jsonErr) {
            return "{\"ok\":false,\"error\":\"" + asp_jsonSafe(e.toString()) + "\"}";
        }
    }
}

function asp_renderStack(stackJson) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({
                ok: false,
                error: "No Illustrator document is open."
            });
        }

        asp_ensureJSON();

        var stack = JSON.parse(stackJson);
        var doc = app.activeDocument;
        var artboardIndex = asp_preparePreviewArtboard(doc);
        var artboard = doc.artboards[artboardIndex];
        var rect = artboard.artboardRect;
        var layer = asp_preparePreviewLayer(doc);
        var diagnostics = [];
        var preflight = { items: [], summary: { errors: 0, warnings: 0 } };

        asp_drawStackPreview(doc, layer, rect, stack, diagnostics, preflight);
        doc.artboards.setActiveArtboardIndex(artboardIndex);

        return asp_reply({
            ok: true,
            artboardName: ASP_PREVIEW_ARTBOARD_NAME,
            artboardIndex: artboardIndex + 1,
            layerName: ASP_PREVIEW_LAYER_NAME,
            shapes: diagnostics,
            preflight: preflight
        });
    } catch (e) {
        return asp_reply({
            ok: false,
            error: e.toString()
        });
    }
}

function asp_exportPreviewPNG(stackJson) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({
                ok: false,
                error: "No Illustrator document is open."
            });
        }

        asp_ensureJSON();

        var doc = app.activeDocument;
        var artboardIndex = asp_findArtboardIndex(doc, ASP_PREVIEW_ARTBOARD_NAME);
        var stack = JSON.parse(stackJson);

        if (artboardIndex < 0) {
            var renderResult = JSON.parse(asp_renderStack(stackJson));
            if (!renderResult.ok) {
                return asp_reply(renderResult);
            }
            artboardIndex = asp_findArtboardIndex(doc, ASP_PREVIEW_ARTBOARD_NAME);
        }

        if (artboardIndex < 0) {
            return asp_reply({
                ok: false,
                error: "Preview artboard was not created."
            });
        }

        doc.artboards.setActiveArtboardIndex(artboardIndex);

        var outFile = asp_previewExportFile(doc, stack);
        var options = new ExportOptionsPNG24();
        options.artBoardClipping = true;
        options.antiAliasing = true;
        options.transparency = true;
        options.horizontalScale = 100;
        options.verticalScale = 100;

        doc.exportFile(outFile, ExportType.PNG24, options);

        return asp_reply({
            ok: true,
            path: outFile.fsName
        });
    } catch (e) {
        return asp_reply({
            ok: false,
            error: e.toString()
        });
    }
}

// Standalone preflight: scans the document and runs the checks WITHOUT drawing
// the stack-preview artboard. Used by the dedicated Preflight panel.
function asp_preflightDocument(sourceMode) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }

        asp_ensureJSON();

        var doc = app.activeDocument;
        var requested = sourceMode || "auto";
        var source = asp_chooseSource(doc, requested);
        var layers = [];

        if (source === "artboards") {
            layers = asp_scanArtboards(doc);
        } else if (source === "layers") {
            layers = asp_scanLayers(doc);
        } else {
            return asp_reply({ ok: false, error: "Unsupported source mode: " + requested });
        }

        var stack = { docName: doc.name, source: source, layers: layers };
        var rowFounds = [];
        var i;
        for (i = 0; i < layers.length; i += 1) {
            var rb = asp_sourceBoundsForLayer(doc, layers[i], source);
            rowFounds.push(asp_findSilhouetteItem(doc, layers[i], source, rb));
        }

        var items = [];
        var summary = asp_runPreflight(doc, stack, rowFounds, items);

        return asp_reply({
            ok: true,
            docName: doc.name,
            source: source,
            layerCount: layers.length,
            preflight: { items: items, summary: summary, sheets: asp_sheetNames(layers) }
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Per-sheet color + size + cut data, WITHOUT drawing anything. Mirrors what the
// old render info box drew (asp_drawInfoBox), but returns plain JSON so the
// panel can show HTML swatches. Each sheet: name, size (in/mm), cut length, and
// a colors[] list (spot/process) with CMYK and an isCut flag.
function asp_sheetColorData(sourceMode) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }

        asp_ensureJSON();

        var doc = app.activeDocument;
        var requested = sourceMode || "auto";
        var source = asp_chooseSource(doc, requested);
        var layers = [];

        if (source === "artboards") {
            layers = asp_scanArtboards(doc);
        } else if (source === "layers") {
            layers = asp_scanLayers(doc);
        } else {
            return asp_reply({ ok: false, error: "Unsupported source mode: " + requested });
        }

        var sheets = [];
        var i;
        var j;

        for (i = 0; i < layers.length; i += 1) {
            var rb = asp_sourceBoundsForLayer(doc, layers[i], source);
            var rf = asp_findSilhouetteItem(doc, layers[i], source, rb);
            var ownB = rf.item ? asp_itemBoundsRect(rf.item) : null;
            var frame = ownB || asp_rectArrayFromObject(layers[i].bounds) || rb;
            var wpt = frame ? Math.abs(frame[2] - frame[0]) : 0;
            var hpt = frame ? Math.abs(frame[1] - frame[3]) : 0;
            var win = wpt / 72;
            var hin = hpt / 72;

            var silh = rf.item;
            var cut = asp_silhouetteCutColor(silh);
            var cutKey = cut ? asp_colorKey(cut) : null;
            var cutLenIn = 0;
            if (cut) {
                var cutLenPt = asp_collectCutLengthPt(doc, layers[i], source, cutKey);
                if (cutLenPt > 0) { cutLenIn = cutLenPt / 72; }
            }

            var colors = asp_collectSheetColors(doc, layers[i], source);
            if (cut) { asp_ensureColorPresent(cut, colors); }

            var out = [];
            for (j = 0; j < colors.spots.length && j < 24; j += 1) {
                var sp = colors.spots[j];
                var spIsCut = (cutKey === asp_colorKey({ kind: "spot", name: sp.name })) || asp_isCutSpotName(sp.name);
                out.push({ type: "spot", name: sp.name, c: Math.round(sp.c), m: Math.round(sp.m), y: Math.round(sp.y), k: Math.round(sp.k), isCut: spIsCut });
            }
            for (j = 0; j < colors.process.length && j < 24; j += 1) {
                var pc = colors.process[j];
                var pcIsCut = (cutKey === asp_colorKey({ kind: "process", c: pc.c, m: pc.m, y: pc.y, k: pc.k }));
                out.push({ type: "process", name: "", c: Math.round(pc.c), m: Math.round(pc.m), y: Math.round(pc.y), k: Math.round(pc.k), isCut: pcIsCut });
            }

            sheets.push({
                index: i + 1,
                name: layers[i].name,
                widthIn: Math.round(win * 100) / 100,
                heightIn: Math.round(hin * 100) / 100,
                widthMm: Math.round(win * 25.4),
                heightMm: Math.round(hin * 25.4),
                cutLengthIn: Math.round(cutLenIn * 100) / 100,
                cutLengthMm: Math.round(cutLenIn * 25.4),
                boundsRect: rb,
                colors: out
            });
        }

        return asp_reply({ ok: true, source: source, layerCount: layers.length, sheets: sheets });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Find a spot swatch by exact name, or null.
function asp_findSpotByName(doc, name) {
    var i;
    try {
        for (i = 0; i < doc.spots.length; i += 1) {
            if (String(doc.spots[i].name) === name) { return doc.spots[i]; }
        }
    } catch (e) {}
    return null;
}

function asp_makeCmyk(c, m, y, k) {
    var col = new CMYKColor();
    col.cyan = Number(c);
    col.magenta = Number(m);
    col.yellow = Number(y);
    col.black = Number(k);
    return col;
}

// The white-plate indicator color (#c7eafb light blue), in the document's color
// space — exact RGB in an RGB doc, converted in a CMYK doc.
function asp_whitePlateColor(doc) {
    var R = 199, G = 234, B = 251; // #c7eafb
    var cmyk = true;
    try { cmyk = (doc.documentColorSpace === DocumentColorSpace.CMYK); } catch (e) {}
    if (cmyk) {
        var t = asp_rgbToCmyk(R, G, B);
        return asp_makeCmyk(t[0], t[1], t[2], t[3]);
    }
    var rc = new RGBColor();
    rc.red = R; rc.green = G; rc.blue = B;
    return rc;
}

// Get a top-level layer by name, creating it if missing.
function asp_getOrCreateLayer(doc, name) {
    var i;
    for (i = 0; i < doc.layers.length; i += 1) {
        if (String(doc.layers[i].name) === name) { return doc.layers[i]; }
    }
    var L = doc.layers.add();
    L.name = name;
    return L;
}

// Set fill (and clear stroke) on a path/compound/text, recursing into groups.
function asp_setFillDeep(item, fill) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    if (tn === "PathItem") {
        try { item.filled = true; item.fillColor = fill; item.stroked = false; } catch (e1) {}
    } else if (tn === "CompoundPathItem") {
        try {
            var k;
            for (k = 0; k < item.pathItems.length; k += 1) {
                item.pathItems[k].filled = true; item.pathItems[k].fillColor = fill; item.pathItems[k].stroked = false;
            }
        } catch (e2) {}
    } else if (tn === "GroupItem") {
        try {
            var j;
            for (j = 0; j < item.pageItems.length; j += 1) { asp_setFillDeep(item.pageItems[j], fill); }
        } catch (e3) {}
    } else if (tn === "TextFrame") {
        try { item.textRange.characterAttributes.fillColor = fill; } catch (e4) {}
    }
}

// Build a white underbase from the current selection: duplicate it onto a
// "White" layer (sent to back), fill #c7eafb (the white-plate indicator), and
// inset the outline by 0.6 mm (Offset Path, then expand) so the white
// never bleeds past the ink. Reversible with Undo.
function asp_createWhiteUnderbase() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var sel = doc.selection;
        if (!sel || sel.length === 0) {
            return asp_reply({ ok: false, error: "Select the artwork first, then create the white underbase." });
        }

        var layer = asp_getOrCreateLayer(doc, "White");
        try { layer.visible = true; layer.locked = false; } catch (eL) {}

        var cyan = asp_whitePlateColor(doc);
        var group = layer.groupItems.add();
        group.name = "White underbase";

        var count = 0;
        var i;
        for (i = 0; i < sel.length; i += 1) {
            var dup = null;
            try { dup = sel[i].duplicate(group, ElementPlacement.PLACEATEND); } catch (eD) { dup = null; }
            if (dup) { count += 1; }
        }
        if (count === 0) {
            try { group.remove(); } catch (eG) {}
            return asp_reply({ ok: false, error: "Could not duplicate the selection." });
        }

        asp_setFillDeep(group, cyan);

        // Inside offset of 0.6 mm (negative = inset). 1 mm = 2.834645669 pt.
        var ofst = -0.6 * 2.834645669;
        var offsetApplied = true;
        try {
            group.applyEffect('<LiveEffect name="Adobe Offset Path"><Dict data="R mlim 4 R ofst ' + ofst + ' I jntp 1 "/></LiveEffect>');
        } catch (eE) { offsetApplied = false; }
        // Expand the offset effect into real geometry.
        try {
            doc.selection = null;
            group.selected = true;
            app.executeMenuCommand("expandStyle");
            doc.selection = null;
        } catch (eX) {}

        // Keep the white plate behind the artwork.
        try { layer.zOrder(ZOrderMethod.SENDTOBACK); } catch (eZ) {}

        return asp_reply({ ok: true, count: count, offsetApplied: offsetApplied });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Duplicate the selection onto a "Clear" spot-color layer at the top of the
// stack. Same offset-inset logic as asp_createWhiteUnderbase, but uses the
// "Clear" spot color and brings the layer to front instead of sending to back.
function asp_createClearLayer() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var sel = doc.selection;
        if (!sel || sel.length === 0) {
            return asp_reply({ ok: false, error: "Select the artwork first, then create the clear layer." });
        }

        // Ensure the Clear spot exists with the canonical CMYK build.
        var clearSpot = asp_findSpotByName(doc, "Clear");
        if (!clearSpot) {
            clearSpot = doc.spots.add();
            clearSpot.name = "Clear";
        }
        try { clearSpot.colorType = ColorModel.SPOT; } catch (eST) {}
        clearSpot.color = asp_makeCmyk(0, 0, 0, 20);

        var clearFill = new SpotColor();
        clearFill.spot = clearSpot;
        clearFill.tint = 100;

        var layer = asp_getOrCreateLayer(doc, "Clear");
        try { layer.visible = true; layer.locked = false; } catch (eL) {}

        var group = layer.groupItems.add();
        group.name = "Clear layer";

        var count = 0;
        var i;
        for (i = 0; i < sel.length; i += 1) {
            var dup = null;
            try { dup = sel[i].duplicate(group, ElementPlacement.PLACEATEND); } catch (eD) { dup = null; }
            if (dup) { count += 1; }
        }
        if (count === 0) {
            try { group.remove(); } catch (eG) {}
            return asp_reply({ ok: false, error: "Could not duplicate the selection." });
        }

        asp_setFillDeep(group, clearFill);

        var ofst = -0.6 * 2.834645669;
        var offsetApplied = true;
        try {
            group.applyEffect('<LiveEffect name="Adobe Offset Path"><Dict data="R mlim 4 R ofst ' + ofst + ' I jntp 1 "/></LiveEffect>');
        } catch (eE) { offsetApplied = false; }
        try {
            doc.selection = null;
            group.selected = true;
            app.executeMenuCommand("expandStyle");
            doc.selection = null;
        } catch (eX) {}

        // Clear layer goes on TOP of the artwork stack.
        try { layer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}

        return asp_reply({ ok: true, count: count, offsetApplied: offsetApplied });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Add three new artboards (L1, L2, L3) matching the size of artboard 1,
// placed to the right of the last existing artboard.
function asp_addLayerArtboards() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        if (doc.artboards.length < 1) {
            return asp_reply({ ok: false, error: "No artboards in the document." });
        }

        var first = doc.artboards[0].artboardRect; // [L, T, R, B]
        var w = Math.abs(first[2] - first[0]);
        var h = Math.abs(first[1] - first[3]);
        var gap = Math.max(36, w * 0.05);

        var maxRight = first[2];
        var i;
        for (i = 0; i < doc.artboards.length; i += 1) {
            if (doc.artboards[i].artboardRect[2] > maxRight) {
                maxRight = doc.artboards[i].artboardRect[2];
            }
        }

        var names = ["L1", "L2", "L3"];
        for (i = 0; i < 3; i += 1) {
            var left = maxRight + gap;
            var right = left + w;
            var top = first[1];
            var bottom = top - h;
            var ab = doc.artboards.add([left, top, right, bottom]);
            ab.name = names[i];
            maxRight = right;
        }

        return asp_reply({ ok: true, added: 3 });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Export the open (saved) document to three PDFs: <baseName>~_L1.pdf,
// <baseName>~_L2.pdf, <baseName>~_L3.pdf in the same folder as the original.
// The .ai file association is restored afterward so the working doc is untouched.
function asp_createLayerFiles(baseName) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        if (!doc.saved) {
            return asp_reply({ ok: false, error: "Save your document (Ctrl/Cmd+S) before creating layer files." });
        }
        var origFile = doc.fullName;
        if (!origFile || !origFile.exists) {
            return asp_reply({ ok: false, error: "Save the document to disk first." });
        }

        var safeBase = asp_sanitizeFilename(baseName || "");
        if (!safeBase) {
            safeBase = String(doc.name).replace(/\.[^.]+$/, "");
        }

        var folder = origFile.parent.fsName;
        var suffixes = ["~_L1", "~_L2", "~_L3"];
        var opts = new PDFSaveOptions();
        try { opts.viewAfterSaving = false; } catch (eV) {}

        var created = [];
        var i;
        for (i = 0; i < suffixes.length; i += 1) {
            var dest = new File(folder + "/" + safeBase + suffixes[i] + ".pdf");
            doc.saveAs(dest, opts);
            created.push(dest.name);
        }

        // Restore the .ai association so the working doc is untouched.
        doc.saveAs(origFile, new IllustratorSaveOptions());

        if (created.length === 0) {
            return asp_reply({ ok: false, error: "Failed to create any layer files." });
        }

        return asp_reply({ ok: true, created: created, folder: folder });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// ─────────────────────────────────────────────────────────────────────────
// Layer separation
//
// Reads the tagged artwork on the source artboard and builds review artboards
// (one per print layer) to the right of the existing art, so the operator can
// review the separation and make the final RasterLink files manually.
//
// Area tagging is by FILL spot-color name (the existing material swatches):
//   Mirror gold *     -> metallic gold on mirror   (Clear base, gold tint color)
//   Mirror Silver *   -> metallic silver on mirror (Clear base, no color)
//   Acrylic Gold      -> gold on NON-mirror         (White base, acrylic tint)
//   White Gloss       -> glossy white               (White base, Clear top, no color)
//   Black Gloss/Matt  -> CMYK black                 (White base, color as-is)
//   <anything else>   -> plain CMYK                 (White base, color as-is)
// "gloss" anywhere in the name => that area gets a Clear top coat.
//
// Print stack (and left-to-right artboard order): White -> Clear base -> Color -> Clear top.
// Color recipes: gold tint = C0 M20 Y60 K0; acrylic gold = C0 M20 Y80 K30.

var ASP_SEP_PREFIX = "Sep: ";
// Mirror gold prints as a SPOT named "Gold" (matches the production print files),
// not a process build. Acrylic gold (non-mirror) is a process tint for now.
var ASP_SEP_GOLD = { name: "Gold", c: 0, m: 13, y: 60, k: 0 };
var ASP_SEP_ACRYLIC = { c: 0, m: 20, y: 80, k: 30 }; // acrylic (non-mirror) gold

// Fill spot-color name of a leaf item ("" if it has no spot fill).
function asp_leafSpotName(item) {
    try {
        var tn = item.typename;
        if (tn === "CompoundPathItem") {
            if (item.pathItems.length > 0) { return asp_leafSpotName(item.pathItems[0]); }
            return "";
        }
        var f = null;
        if (tn === "TextFrame") {
            try { f = item.textRange.characterAttributes.fillColor; } catch (eT) {}
        } else {
            if (item.filled) { f = item.fillColor; }
        }
        if (f && f.typename === "SpotColor") { return String(f.spot.name); }
        // Fall back to the STROKE spot — decorative flourishes are often stroked,
        // not filled (e.g. Black Gloss line ornaments).
        var s = null;
        if (tn === "TextFrame") {
            try { s = item.textRange.characterAttributes.strokeColor; } catch (eTS) {}
        } else {
            try { if (item.stroked) { s = item.strokeColor; } } catch (eS) {}
        }
        if (s && s.typename === "SpotColor") { return String(s.spot.name); }
    } catch (e) {}
    return "";
}

// Recolor an item to a spot, PRESERVING whether each leaf is filled or stroked
// (so stroked flourishes keep their stroke, just in the new color). Unlike
// asp_setFillDeep, this does not force a fill or drop strokes.
function asp_paintSpotDeep(item, col) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    if (tn === "GroupItem") {
        var j;
        try { for (j = 0; j < item.pageItems.length; j += 1) { asp_paintSpotDeep(item.pageItems[j], col); } } catch (eG) {}
        return;
    }
    if (tn === "CompoundPathItem") {
        var k;
        try { for (k = 0; k < item.pathItems.length; k += 1) { asp_paintSpotDeep(item.pathItems[k], col); } } catch (eC) {}
        return;
    }
    if (tn === "TextFrame") {
        try { if (item.textRange.characterAttributes.fillColor) { item.textRange.characterAttributes.fillColor = col; } } catch (eTf) {}
        try { var sc = item.textRange.characterAttributes.strokeColor; if (sc && sc.typename !== "NoColor") { item.textRange.characterAttributes.strokeColor = col; } } catch (eTs) {}
        return;
    }
    // PathItem
    var didFill = false;
    try { if (item.filled) { item.fillColor = col; didFill = true; } } catch (e1) {}
    try { if (item.stroked) { item.strokeColor = col; didFill = true; } } catch (e2) {}
    if (!didFill) { try { item.filled = true; item.fillColor = col; } catch (e3) {} }
}

// Canonical swatch name for classification: lowercase, trimmed, "+" treated as
// a space, and known designer aliases folded in — production files arrive with
// names like "SC White" or "White +Gloss" that mean White / White Gloss.
function asp_sepCanonName(raw) {
    var n = asp_normName(String(raw == null ? "" : raw).replace(/\+/g, " "));
    if (n === "sc white") { n = "white"; }
    return n;
}

// True if a color paints nothing (paper white / no color).
function asp_colorIsPaperWhite(c) {
    try {
        if (!c) { return false; }
        if (c.typename === "NoColor") { return true; }
        if (c.typename === "CMYKColor") { return c.cyan < 1 && c.magenta < 1 && c.yellow < 1 && c.black < 1; }
        if (c.typename === "RGBColor") { return c.red > 254 && c.green > 254 && c.blue > 254; }
        if (c.typename === "GrayColor") { return c.gray < 1; }
    } catch (e) {}
    return false;
}

// True if a leaf paints only paper white (e.g. a white background rectangle).
// Standard prepress semantics: process white = NO ink, a knockout — white INK
// must be requested with the White spot. Without this, a designer's white
// background rect would flood the whole White plate with ink.
function asp_leafIsPaper(item) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return false; }
    if (tn === "CompoundPathItem") {
        try { return item.pathItems.length > 0 ? asp_leafIsPaper(item.pathItems[0]) : true; } catch (eC) { return false; }
    }
    if (tn === "TextFrame") {
        try { return asp_colorIsPaperWhite(item.textRange.characterAttributes.fillColor); } catch (eT) { return false; }
    }
    var fillPaper = true;
    var strokePaper = true;
    try { if (item.filled) { fillPaper = asp_colorIsPaperWhite(item.fillColor); } } catch (e1) {}
    try { if (item.stroked) { strokePaper = asp_colorIsPaperWhite(item.strokeColor); } } catch (e2) {}
    return fillPaper && strokePaper;
}

// True if a leaf paints nothing at all (no fill, no stroke — e.g. a clipping
// mask path). These must be left untouched on every plate: force-filling one
// would slap an opaque shape over everything beneath it.
function asp_leafIsInvisible(item) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return false; }
    if (tn === "TextFrame") { return false; }
    if (tn === "CompoundPathItem") {
        try { return item.pathItems.length > 0 ? asp_leafIsInvisible(item.pathItems[0]) : true; } catch (eC) { return false; }
    }
    var f = false;
    var s = false;
    try { f = !!item.filled; } catch (e1) {}
    try { s = !!item.stroked; } catch (e2) {}
    return !f && !s;
}

// Classify a leaf into an area category + gloss flag from its fill/stroke spot name.
function asp_classifyArea(item) {
    var n = asp_sepCanonName(asp_leafSpotName(item));
    var gloss = (n.indexOf("gloss") !== -1);
    var cat;
    if (n.indexOf("mirror") !== -1 && n.indexOf("gold") !== -1) { cat = "mgold"; }
    else if (n.indexOf("mirror") !== -1 && n.indexOf("silver") !== -1) { cat = "msilver"; }
    else if (n === "acrylic gold") { cat = "acrylic"; }
    else if (n === "white gloss") { cat = "whitegloss"; }
    else if (n === "white") { cat = "white"; }
    else if (n === "clear") { cat = "clear"; }
    else if (n === "" && asp_leafIsPaper(item)) { cat = "paper"; } // prints nothing, knocks out
    else { cat = "cmyk"; } // plain process, black, or unrecognized spot
    return { cat: cat, gloss: gloss };
}

// Recursively collect paintable leaves (paths / compound paths / text / images),
// descending into groups only. CompoundPathItem is treated as one unit. Raster
// and placed images are collected so the plates can account for them (they're
// treated as plain CMYK art).
function asp_collectLeaves(item, out) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    if (tn === "GroupItem") {
        var k;
        try { for (k = 0; k < item.pageItems.length; k += 1) { asp_collectLeaves(item.pageItems[k], out); } } catch (eG) {}
    } else if (tn === "PathItem" || tn === "CompoundPathItem" || tn === "TextFrame" ||
               tn === "RasterItem" || tn === "PlacedItem" || tn === "MeshItem") {
        out.push(item);
    }
}

// Build one separation artboard (placed to the right of all existing artboards,
// same size as the source rect) and paste each color-group's source items onto
// it, recoloring as specified. groups = [{ items:[...], recolor: Color|null }].
// Returns the number of items placed.
function asp_buildSepArtboard(doc, rect, abName, layerName, groups) {
    var total = 0;
    var gi;
    for (gi = 0; gi < groups.length; gi += 1) { total += groups[gi].items.length; }
    if (total === 0) { return 0; }

    var w = Math.abs(rect[2] - rect[0]);
    var h = Math.abs(rect[1] - rect[3]);
    var maxRight = rect[2];
    var i;
    for (i = 0; i < doc.artboards.length; i += 1) {
        if (doc.artboards[i].artboardRect[2] > maxRight) { maxRight = doc.artboards[i].artboardRect[2]; }
    }
    var gap = Math.max(36, w * 0.05);
    var tL = maxRight + gap;
    var tT = rect[1];
    var tR = tL + w;
    var tB = tT - h;
    var ab = doc.artboards.add([tL, tT, tR, tB]);
    ab.name = abName;
    doc.artboards.setActiveArtboardIndex(doc.artboards.length - 1);

    var layer = doc.layers.add(); // inserts at top; that's fine for a review layer
    layer.name = layerName;

    var dx = tL - rect[0];
    var dy = tT - rect[1];

    var placed = 0;
    for (gi = 0; gi < groups.length; gi += 1) {
        var grp = groups[gi];
        if (!grp.items.length) { continue; }

        try { doc.selection = null; } catch (eS0) {}
        var selCount = 0;
        for (i = 0; i < grp.items.length; i += 1) {
            try { grp.items[i].selected = true; selCount += 1; } catch (eSel) {}
        }
        if (selCount === 0) { continue; }

        app.executeMenuCommand("copy");
        try { doc.selection = null; } catch (eS1) {}
        try { doc.activeLayer = layer; } catch (eAL) {}
        app.executeMenuCommand("pasteInPlace");

        // Translate the pasted selection onto the new artboard, recolor, ungroup.
        try {
            app.executeMenuCommand("group");
            var pg = doc.selection[0];
            if (dx !== 0 || dy !== 0) { pg.translate(dx, dy); }
            if (grp.recolor) { asp_paintSpotDeep(pg, grp.recolor); }
            app.executeMenuCommand("ungroup");
        } catch (eTr) {
            var pasted = doc.selection;
            for (i = 0; pasted && i < pasted.length; i += 1) {
                try { if (dx !== 0 || dy !== 0) { pasted[i].translate(dx, dy); } } catch (eTi) {}
                try { if (grp.recolor) { asp_paintSpotDeep(pasted[i], grp.recolor); } } catch (eRi) {}
            }
        }
        try { doc.selection = null; } catch (eS2) {}
        placed += grp.items.length;
    }
    return placed;
}

// Select every top-level item currently on a layer. Returns the count.
function asp_selectLayerItems(doc, layer) {
    try { doc.selection = null; } catch (e0) {}
    var n = 0;
    var k;
    for (k = 0; k < layer.pageItems.length; k += 1) {
        try { layer.pageItems[k].selected = true; n += 1; } catch (eS) {}
    }
    return n;
}

// Copy a set of source items, paste them onto `layer`, translate onto the new
// artboard, and (optionally) recolor. Returns how many were placed.
function asp_pasteItemsOnLayer(doc, items, layer, dx, dy, recolor) {
    try { doc.selection = null; } catch (e0) {}
    var n = 0;
    var i;
    for (i = 0; i < items.length; i += 1) {
        try { items[i].selected = true; n += 1; } catch (eS) {}
    }
    if (n === 0) { return 0; }
    app.executeMenuCommand("copy");
    try { doc.selection = null; } catch (e1) {}
    try { doc.activeLayer = layer; } catch (eAL) {}
    app.executeMenuCommand("pasteInPlace");
    try {
        app.executeMenuCommand("group");
        var g = doc.selection[0];
        if (dx !== 0 || dy !== 0) { g.translate(dx, dy); }
        if (recolor) { asp_paintSpotDeep(g, recolor); }
        app.executeMenuCommand("ungroup");
    } catch (eTr) {
        var pasted = doc.selection;
        for (i = 0; pasted && i < pasted.length; i += 1) {
            try { if (dx !== 0 || dy !== 0) { pasted[i].translate(dx, dy); } } catch (eTi) {}
            try { if (recolor) { asp_paintSpotDeep(pasted[i], recolor); } } catch (eRi) {}
        }
    }
    return n;
}

// ── Z-order plate building ────────────────────────────────────────────────
// Each plate is a FULL copy of the source art in its original stacking order.
// Instead of cutting geometry with Pathfinder, every leaf is repainted by its
// role on that plate:
//   - leaves that print on the plate get the plate ink (White/Clear/Gold/…)
//   - leaves that don't print get opaque paper white (C0 M0 Y0 K0) with
//     overprint forced OFF, so they KNOCK OUT whatever lies beneath them when
//     the RIP rasterizes the channel — exactly the way the original art knocks
//     itself out visually. Stacking order does all the work: no unions, no
//     Minus Front, no containment heuristics. Text, strokes, gradients and
//     hundreds of letter shapes are handled for free.

// Force a leaf's fill+stroke overprint OFF so it knocks out at the RIP.
function asp_setKnockout(item) {
    try { item.fillOverprint = false; } catch (e1) {}
    try { item.strokeOverprint = false; } catch (e2) {}
}

// Decide the paint for one leaf on a plate. Returns { color, keep, ink }:
//   keep=true            -> leave the leaf's original paint (Color-plate CMYK art)
//   color=<paper white>  -> knockout leaf (prints nothing, punches out below)
//   ink=true             -> leaf contributes ink on this plate (counted)
function asp_platePaint(mode, cat, gloss, ctx) {
    var isM = (cat === "mgold" || cat === "msilver" || cat === "clear");
    if (cat === "paper") { return { color: ctx.paper, ink: false }; } // never inks, always knocks out
    if (mode === "white") {
        if (isM) { return { color: ctx.paper, ink: false }; }
        return { color: ctx.whiteFill, ink: true };
    }
    if (mode === "clearbase") {
        if (isM) { return { color: ctx.clearFill, ink: true }; }
        return { color: ctx.paper, ink: false };
    }
    if (mode === "color") {
        if (cat === "mgold") { return { color: ctx.goldFill, ink: true }; }
        if (cat === "acrylic") { return { color: ctx.acrylicCol, ink: true }; }
        if (cat === "msilver" || cat === "white" || cat === "whitegloss" || cat === "clear") {
            return { color: ctx.paper, ink: false };
        }
        return { color: null, keep: true, ink: true }; // plain CMYK art stays as drawn
    }
    // cleartop: gloss-named areas get the clear coat; everything else knocks out.
    if (gloss) { return { color: ctx.clearFill, ink: true }; }
    return { color: ctx.paper, ink: false };
}

// Recursively repaint pasted plate content. Images can't take a spot fill, so on
// non-Color plates each image is replaced IN PLACE (same z position) by a
// rectangle over its bounds, painted per role. stats: { ink, images }.
function asp_paintPlateDeep(doc, item, mode, ctx, stats) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    if (tn === "GroupItem") {
        var k;
        try {
            for (k = item.pageItems.length - 1; k >= 0; k -= 1) {
                asp_paintPlateDeep(doc, item.pageItems[k], mode, ctx, stats);
            }
        } catch (eG) {}
        return;
    }
    if (tn === "RasterItem" || tn === "PlacedItem" || tn === "MeshItem") {
        if (mode === "color") { stats.ink += 1; return; } // keep the image itself
        var p0 = asp_platePaint(mode, "cmyk", false, ctx);
        try {
            var b = item.geometricBounds; // [L, T, R, B] y-up
            var r = doc.pathItems.rectangle(b[1], b[0], b[2] - b[0], b[1] - b[3]);
            try { r.move(item, ElementPlacement.PLACEBEFORE); } catch (eMv) {}
            r.stroked = false;
            r.filled = true;
            r.fillColor = p0.color;
            asp_setKnockout(r);
            item.remove();
            stats.images += 1;
            if (p0.ink) { stats.ink += 1; }
        } catch (eIm) {}
        return;
    }
    if (tn !== "PathItem" && tn !== "CompoundPathItem" && tn !== "TextFrame") { return; }
    if (asp_leafIsInvisible(item)) { return; } // clip masks / unpainted paths: leave untouched
    var info = asp_classifyArea(item);
    var p = asp_platePaint(mode, info.cat, info.gloss, ctx);
    if (p.keep) { stats.ink += 1; return; }
    asp_paintSpotDeep(item, p.color);
    if (tn === "CompoundPathItem") {
        var j;
        try { for (j = 0; j < item.pathItems.length; j += 1) { asp_setKnockout(item.pathItems[j]); } } catch (eC) {}
    } else {
        asp_setKnockout(item);
    }
    if (p.ink) { stats.ink += 1; }
}

// Build one plate: new artboard to the right of everything, full art copy in
// original z-order, repainted per plate role. Returns the ink-leaf count.
function asp_buildZPlate(doc, rect, name, mode, items, ctx, stats) {
    if (!items.length) { return 0; }
    var w = Math.abs(rect[2] - rect[0]);
    var h = Math.abs(rect[1] - rect[3]);
    var maxRight = rect[2];
    var i;
    for (i = 0; i < doc.artboards.length; i += 1) {
        if (doc.artboards[i].artboardRect[2] > maxRight) { maxRight = doc.artboards[i].artboardRect[2]; }
    }
    var gap = Math.max(36, w * 0.05);
    var tL = maxRight + gap;
    var tT = rect[1];
    var ab = doc.artboards.add([tL, tT, tL + w, tT - h]);
    ab.name = name;
    doc.artboards.setActiveArtboardIndex(doc.artboards.length - 1);
    var layer = doc.layers.add();
    layer.name = name;

    var n = asp_pasteItemsOnLayer(doc, items, layer, tL - rect[0], tT - rect[1], null);
    if (n === 0) { return 0; }

    var st = { ink: 0, images: 0 };
    for (i = layer.pageItems.length - 1; i >= 0; i -= 1) {
        try { asp_paintPlateDeep(doc, layer.pageItems[i], mode, ctx, st); } catch (eP) {}
    }
    if (stats) { stats.images += st.images; }
    try { doc.selection = null; } catch (eS) {}
    return st.ink;
}

// Separate the source artboard's tagged artwork into review artboards
// (White, Clear base, Color, Clear top) for RasterLink.
function asp_separateLayers() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        if (doc.artboards.length < 1) {
            return asp_reply({ ok: false, error: "No artboards in the document." });
        }

        // Pick the source artboard (active, unless it's a generated Sep artboard).
        var srcIdx = 0;
        try {
            var ai = doc.artboards.getActiveArtboardIndex();
            if (ai >= 0 && String(doc.artboards[ai].name).indexOf(ASP_SEP_PREFIX) !== 0) { srcIdx = ai; }
        } catch (eAi) {}
        var rect = doc.artboards[srcIdx].artboardRect.slice(0); // [L,T,R,B], stable copy

        // Remove any previous separation artboards + layers so re-runs are clean.
        var i;
        for (i = doc.layers.length - 1; i >= 0; i -= 1) {
            try { if (String(doc.layers[i].name).indexOf(ASP_SEP_PREFIX) === 0) { doc.layers[i].locked = false; doc.layers[i].visible = true; doc.layers[i].remove(); } } catch (eRl) {}
        }
        for (i = doc.artboards.length - 1; i >= 0; i -= 1) {
            try { if (doc.artboards.length > 1 && String(doc.artboards[i].name).indexOf(ASP_SEP_PREFIX) === 0) { doc.artboards.remove(i); } } catch (eRa) {}
        }

        // Ensure White + Clear spots exist with canonical builds.
        var whiteSpot = asp_findSpotByName(doc, "White");
        if (!whiteSpot) { whiteSpot = doc.spots.add(); whiteSpot.name = "White"; }
        try { whiteSpot.colorType = ColorModel.SPOT; } catch (eW1) {}
        whiteSpot.color = asp_makeCmyk(10, 0, 0, 0);
        var whiteFill = new SpotColor(); whiteFill.spot = whiteSpot; whiteFill.tint = 100;

        var clearSpot = asp_findSpotByName(doc, "Clear");
        if (!clearSpot) { clearSpot = doc.spots.add(); clearSpot.name = "Clear"; }
        try { clearSpot.colorType = ColorModel.SPOT; } catch (eC1) {}
        clearSpot.color = asp_makeCmyk(0, 0, 0, 20);
        var clearFill = new SpotColor(); clearFill.spot = clearSpot; clearFill.tint = 100;

        // Collect source leaves whose center is on the source artboard (skip Sep
        // layers — already removed — and cut paths).
        var leaves = [];
        for (i = 0; i < doc.layers.length; i += 1) {
            var lyr = doc.layers[i];
            try { if (String(lyr.name).indexOf(ASP_SEP_PREFIX) === 0) { continue; } } catch (eLn) {}
            var j;
            try {
                for (j = 0; j < lyr.pageItems.length; j += 1) { asp_collectLeaves(lyr.pageItems[j], leaves); }
            } catch (eLp) {}
        }

        // Keep only leaves on the source artboard (skip cut paths). The list stays
        // in front-to-back z-order (layers[0]/pageItems[0] are frontmost), which
        // the plates rely on: every plate is a full copy of this art and the
        // stacking order does the knockouts.
        var items = [];
        var anyC = false;     // any White-backed area (CMYK/acrylic/white)
        var anyM = false;     // any Clear-backed area (metallic/clear)
        var anyColor = false; // any area that prints ink on the Color plate
        var anyGloss = false; // any gloss-named area (gets the Clear top coat)
        for (i = 0; i < leaves.length; i += 1) {
            var it = leaves[i];
            if (!asp_centerInRect(it, rect)) { continue; }
            if (asp_itemIsCut(it)) { continue; } // cut paths handled separately
            var info = asp_classifyArea(it);
            items.push(it);
            if (info.gloss) { anyGloss = true; }
            if (info.cat === "mgold" || info.cat === "msilver" || info.cat === "clear") { anyM = true; }
            else if (info.cat !== "paper") { anyC = true; }
            if (info.cat === "cmyk" || info.cat === "mgold" || info.cat === "acrylic") { anyColor = true; }
        }
        var considered = items.length;
        if (considered === 0) {
            return asp_reply({ ok: false, error: "No artwork found on the source artboard to separate." });
        }

        // Mirror gold => "Gold" spot (0/13/60/0); acrylic gold => process tint.
        var goldSpot = asp_findSpotByName(doc, ASP_SEP_GOLD.name);
        if (!goldSpot) { goldSpot = doc.spots.add(); goldSpot.name = ASP_SEP_GOLD.name; }
        try { goldSpot.colorType = ColorModel.SPOT; } catch (eG1) {}
        goldSpot.color = asp_makeCmyk(ASP_SEP_GOLD.c, ASP_SEP_GOLD.m, ASP_SEP_GOLD.y, ASP_SEP_GOLD.k);
        var goldCol = new SpotColor(); goldCol.spot = goldSpot; goldCol.tint = 100;

        var ctx = {
            whiteFill: whiteFill,
            clearFill: clearFill,
            goldFill: goldCol,
            acrylicCol: asp_makeCmyk(ASP_SEP_ACRYLIC.c, ASP_SEP_ACRYLIC.m, ASP_SEP_ACRYLIC.y, ASP_SEP_ACRYLIC.k),
            paper: asp_makeCmyk(0, 0, 0, 0)
        };

        var result = { white: 0, clearBase: 0, color: 0, clearTop: 0, knockoutApplied: true, images: 0 };
        // Build plates left-to-right in print-stack order. Each is only built when
        // some area actually prints on it.
        if (anyC) {
            result.white = asp_buildZPlate(doc, rect, ASP_SEP_PREFIX + "White", "white", items, ctx, result);
        }
        if (anyM) {
            result.clearBase = asp_buildZPlate(doc, rect, ASP_SEP_PREFIX + "Clear base", "clearbase", items, ctx, result);
        }
        if (anyColor) {
            result.color = asp_buildZPlate(doc, rect, ASP_SEP_PREFIX + "Color", "color", items, ctx, result);
        }
        if (anyGloss) {
            result.clearTop = asp_buildZPlate(doc, rect, ASP_SEP_PREFIX + "Clear top", "cleartop", items, ctx, result);
        }

        try { doc.selection = null; } catch (eSf) {}
        try { app.redraw(); } catch (eR) {}

        return asp_reply({ ok: true, considered: considered, layers: result });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Add or correct the canonical material spots (those with a CMYK build) in the
// document's swatch palette. Existing spots are updated to the reference build;
// missing ones are created as SPOT colorType.
function asp_installMaterialSwatches() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var added = 0;
        var updated = 0;
        var i;
        // Materials (those with a CMYK build) plus the CutContour spot.
        var toInstall = [];
        for (i = 0; i < ASP_MATERIAL_SPOTS.length; i += 1) {
            if (ASP_MATERIAL_SPOTS[i].c !== undefined) { toInstall.push(ASP_MATERIAL_SPOTS[i]); }
        }
        toInstall.push(ASP_CUT_SPOT);
        for (i = 0; i < ASP_SPECIAL_SPOTS.length; i += 1) { toInstall.push(ASP_SPECIAL_SPOTS[i]); }

        for (i = 0; i < toInstall.length; i += 1) {
            var m = toInstall[i];
            var existing = asp_findSpotByName(doc, m.name);
            if (existing) {
                // Re-assert spot type in case it was previously created as process.
                try { existing.colorType = ColorModel.SPOT; } catch (eUT) {}
                existing.color = asp_makeCmyk(m.c, m.m, m.y, m.k);
                updated += 1;
            } else {
                var sp = doc.spots.add();
                sp.name = m.name;
                try { sp.colorType = ColorModel.SPOT; } catch (eType) {}
                sp.color = asp_makeCmyk(m.c, m.m, m.y, m.k);
                added += 1;
            }
        }
        return asp_reply({ ok: true, added: added, updated: updated });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Rename a spot swatch (used by preflight "Fix" for misnamed/miscased spots).
// When renaming TO "CutContour", also corrects the spot's CMYK to 100% magenta
// and applies a 0.25 pt CutContour stroke (removing any spot fill) to every
// path / compound path that uses the renamed spot.
function asp_renameSpot(fromName, toName) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var sp = asp_findSpotByName(doc, fromName);
        if (!sp) { return asp_reply({ ok: false, error: "Spot '" + fromName + "' not found." }); }
        if (asp_findSpotByName(doc, toName)) {
            return asp_reply({ ok: false, error: "A spot named '" + toName + "' already exists; merge manually." });
        }
        sp.name = toName;

        var styled = 0;
        if (toName === "CutContour") {
            // Ensure canonical 100% magenta CMYK build.
            sp.color = asp_makeCmyk(ASP_CUT_SPOT.c, ASP_CUT_SPOT.m, ASP_CUT_SPOT.y, ASP_CUT_SPOT.k);
            try { sp.colorType = ColorModel.SPOT; } catch (eCM) {}

            // SpotColor object to apply to strokes.
            var cutSC = new SpotColor();
            cutSC.spot = sp;
            cutSC.tint = 100;

            var i;

            // ── Standalone path items (skip sub-paths inside a CompoundPathItem) ──
            for (i = 0; i < doc.pathItems.length; i += 1) {
                var p = doc.pathItems[i];
                var inCompound = false;
                try { inCompound = (p.parent && p.parent.typename === "CompoundPathItem"); } catch (ePC) {}
                if (inCompound) { continue; }

                var pFill = false;
                var pStroke = false;
                try { pFill = p.filled && p.fillColor && p.fillColor.typename === "SpotColor" && String(p.fillColor.spot.name) === toName; } catch (eF1) {}
                try { pStroke = p.stroked && p.strokeColor && p.strokeColor.typename === "SpotColor" && String(p.strokeColor.spot.name) === toName; } catch (eS1) {}

                if (pFill || pStroke) {
                    try { p.stroked = true; p.strokeColor = cutSC; p.strokeWidth = 0.25; } catch (eA1) {}
                    if (pFill) { try { p.filled = false; } catch (eFL1) {} }
                    styled += 1;
                }
            }

            // ── Compound path items ──
            for (i = 0; i < doc.compoundPathItems.length; i += 1) {
                var cp = doc.compoundPathItems[i];
                var cpFill = false;
                var cpStroke = false;
                // Check at the compound level first.
                try { cpFill = cp.filled && cp.fillColor && cp.fillColor.typename === "SpotColor" && String(cp.fillColor.spot.name) === toName; } catch (eF2) {}
                try { cpStroke = cp.stroked && cp.strokeColor && cp.strokeColor.typename === "SpotColor" && String(cp.strokeColor.spot.name) === toName; } catch (eS2) {}
                // Fall back to inspecting sub-paths.
                if (!cpFill && !cpStroke) {
                    var k;
                    for (k = 0; k < cp.pathItems.length; k += 1) {
                        try { if (cp.pathItems[k].filled && cp.pathItems[k].fillColor && cp.pathItems[k].fillColor.typename === "SpotColor" && String(cp.pathItems[k].fillColor.spot.name) === toName) { cpFill = true; break; } } catch (eF3) {}
                        try { if (cp.pathItems[k].stroked && cp.pathItems[k].strokeColor && cp.pathItems[k].strokeColor.typename === "SpotColor" && String(cp.pathItems[k].strokeColor.spot.name) === toName) { cpStroke = true; break; } } catch (eS3) {}
                    }
                }
                if (cpFill || cpStroke) {
                    try { cp.stroked = true; cp.strokeColor = cutSC; cp.strokeWidth = 0.25; } catch (eA2) {}
                    if (cpFill) { try { cp.filled = false; } catch (eFL2) {} }
                    styled += 1;
                }
            }
        }

        return asp_reply({ ok: true, styled: styled });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Set a spot swatch's CMYK build (used by preflight "Fix CMYK").
function asp_setSpotCmyk(name, c, m, y, k) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var sp = asp_findSpotByName(doc, name);
        if (!sp) { return asp_reply({ ok: false, error: "Spot '" + name + "' not found." }); }
        sp.color = asp_makeCmyk(c, m, y, k);
        return asp_reply({ ok: true });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// True if an item's fill or stroke uses the named spot color.
function asp_itemUsesSpot(item, name) {
    var f;
    var s;
    try { if (item.filled) { f = item.fillColor; if (f && f.typename === "SpotColor" && String(f.spot.name) === name) { return true; } } } catch (e1) {}
    try { if (item.stroked) { s = item.strokeColor; if (s && s.typename === "SpotColor" && String(s.spot.name) === name) { return true; } } } catch (e2) {}
    try {
        if (item.textRange) {
            var tc = item.textRange.characterAttributes.fillColor;
            if (tc && tc.typename === "SpotColor" && String(tc.spot.name) === name) { return true; }
        }
    } catch (e3) {}
    return false;
}

function asp_collectSpotUsers(item, name, hits) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    if (asp_itemUsesSpot(item, name)) { hits.push(item); return; }
    var k;
    try {
        if (tn === "GroupItem") {
            for (k = 0; k < item.pageItems.length; k += 1) { asp_collectSpotUsers(item.pageItems[k], name, hits); }
        } else if (tn === "CompoundPathItem") {
            for (k = 0; k < item.pathItems.length; k += 1) {
                if (asp_itemUsesSpot(item.pathItems[k], name)) { hits.push(item); return; }
            }
        }
    } catch (e2) {}
}

// Select every object that uses the named spot color, for "jump to problem".
function asp_selectSpotUsers(name) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        try { doc.selection = null; } catch (eSel) {}
        var hits = [];
        var i;
        for (i = 0; i < doc.pageItems.length; i += 1) {
            asp_collectSpotUsers(doc.pageItems[i], name, hits);
        }
        for (i = 0; i < hits.length; i += 1) {
            try { hits[i].selected = true; } catch (eHit) {}
        }
        try { app.redraw(); } catch (eRed) {}
        return asp_reply({ ok: true, count: hits.length });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Copy every object using the named spot color within the given source-sheet
// rectangle onto a brand new artboard of the same size, placed to the right of
// the existing artboards, preserving each object's relative position within the
// sheet (paste-in-place). The rect [srcL, srcT, srcR, srcB] is the source
// sheet's bounds (y-up), passed by the panel from scan data so this never has to
// re-scan or rely on (mutable) sheet/layer indices — adding artboards/layers in
// earlier copies can't shift it.
function asp_copySpotToNewArtboard(name, srcL, srcT, srcR, srcB) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;

        var rect = [Number(srcL), Number(srcT), Number(srcR), Number(srcB)];
        if (isNaN(rect[0]) || isNaN(rect[1]) || isNaN(rect[2]) || isNaN(rect[3])) {
            return asp_reply({ ok: false, error: "Invalid source sheet bounds." });
        }

        // Collect objects using this spot whose center falls on this sheet.
        var allHits = [];
        var i;
        for (i = 0; i < doc.pageItems.length; i += 1) {
            asp_collectSpotUsers(doc.pageItems[i], name, allHits);
        }
        var hits = [];
        for (i = 0; i < allHits.length; i += 1) {
            if (asp_centerInRect(allHits[i], rect)) { hits.push(allHits[i]); }
        }
        if (hits.length === 0) {
            return asp_reply({ ok: false, error: "No objects use '" + name + "' on this sheet." });
        }

        // Select all hits then use native copy — far faster than scripted
        // duplicate() per item, especially on complex documents.
        try { doc.selection = null; } catch (eSel) {}
        for (i = 0; i < hits.length; i += 1) {
            try { hits[i].selected = true; } catch (eS) {}
        }
        var hitCount = hits.length;
        app.executeMenuCommand("copy");
        try { doc.selection = null; } catch (eSel2) {}

        // New artboard: same size as the source sheet, to the right of them all.
        var w = Math.abs(rect[2] - rect[0]);
        var h = Math.abs(rect[1] - rect[3]);
        var maxRight = rect[2];
        for (i = 0; i < doc.artboards.length; i += 1) {
            if (doc.artboards[i].artboardRect[2] > maxRight) { maxRight = doc.artboards[i].artboardRect[2]; }
        }
        var gap = Math.max(36, w * 0.05);
        var tL = maxRight + gap;
        var tT = rect[1];
        var tR = tL + w;
        var tB = tT - h;
        var ab = doc.artboards.add([tL, tT, tR, tB]);
        ab.name = name + " copy";
        var abIndex = doc.artboards.length - 1;
        doc.artboards.setActiveArtboardIndex(abIndex);

        // New layer — doc.layers.add() inserts at top (frontmost); set active
        // so pasteInPlace lands here.
        var layer = doc.layers.add();
        layer.name = name + " copy";
        try { doc.activeLayer = layer; } catch (eAL) {}

        // Paste in place (pastes at original doc coordinates, objects selected).
        app.executeMenuCommand("pasteInPlace");

        // Translate the pasted selection to the new artboard position.
        // Group first so it's one translate call, then ungroup.
        var dx = tL - rect[0];
        var dy = tT - rect[1];
        if (dx !== 0 || dy !== 0) {
            try {
                app.executeMenuCommand("group");
                doc.selection[0].translate(dx, dy);
                app.executeMenuCommand("ungroup");
            } catch (eTr) {
                // fallback: translate each pasted item individually
                var pasted = doc.selection;
                for (i = 0; pasted && i < pasted.length; i += 1) {
                    try { pasted[i].translate(dx, dy); } catch (eTi) {}
                }
            }
        }

        try { doc.selection = null; } catch (eSel3) {}
        try { app.redraw(); } catch (eR) {}

        return asp_reply({ ok: true, count: hitCount, artboardName: ab.name, artboardIndex: abIndex + 1 });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Per-sheet material usage: size, bounding-box area, cut length, and the
// recognized material spot(s) on that sheet. Plus totals by material. For
// quoting / costing. No drawing.
function asp_usageReport(sourceMode) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var requested = sourceMode || "auto";
        var source = asp_chooseSource(doc, requested);
        var layers = [];
        if (source === "artboards") { layers = asp_scanArtboards(doc); }
        else if (source === "layers") { layers = asp_scanLayers(doc); }
        else { return asp_reply({ ok: false, error: "Unsupported source mode: " + requested }); }

        var matNames = {};
        var mi;
        for (mi = 0; mi < ASP_MATERIAL_SPOTS.length; mi += 1) { matNames[ASP_MATERIAL_SPOTS[mi].name] = true; }

        var sheets = [];
        var totals = {};
        var totalsOrder = [];
        var i;
        var j;
        for (i = 0; i < layers.length; i += 1) {
            var rb = asp_sourceBoundsForLayer(doc, layers[i], source);
            var rf = asp_findSilhouetteItem(doc, layers[i], source, rb);
            var ownB = rf.item ? asp_itemBoundsRect(rf.item) : null;
            var frame = ownB || asp_rectArrayFromObject(layers[i].bounds) || rb;
            var win = frame ? Math.abs(frame[2] - frame[0]) / 72 : 0;
            var hin = frame ? Math.abs(frame[1] - frame[3]) / 72 : 0;
            var areaIn = win * hin;

            var silh = rf.item;
            var cut = asp_silhouetteCutColor(silh);
            var cutKey = cut ? asp_colorKey(cut) : null;
            var cutLenIn = 0;
            if (cut) {
                var lp = asp_collectCutLengthPt(doc, layers[i], source, cutKey);
                if (lp > 0) { cutLenIn = lp / 72; }
            }

            var colors = asp_collectSheetColors(doc, layers[i], source);
            var mats = [];
            for (j = 0; j < colors.spots.length; j += 1) {
                if (matNames[colors.spots[j].name]) { mats.push(colors.spots[j].name); }
            }

            var matLabel = mats.length ? mats.join(", ") : "(none)";
            if (!totals[matLabel]) { totals[matLabel] = { areaIn: 0, count: 0 }; totalsOrder.push(matLabel); }
            totals[matLabel].areaIn += areaIn;
            totals[matLabel].count += 1;

            sheets.push({
                index: i + 1,
                name: layers[i].name,
                widthIn: Math.round(win * 100) / 100,
                heightIn: Math.round(hin * 100) / 100,
                areaIn: Math.round(areaIn * 100) / 100,
                cutLengthIn: Math.round(cutLenIn * 100) / 100,
                material: matLabel
            });
        }

        var totalsArr = [];
        for (i = 0; i < totalsOrder.length; i += 1) {
            var key = totalsOrder[i];
            totalsArr.push({ material: key, sheets: totals[key].count, areaIn: Math.round(totals[key].areaIn * 100) / 100 });
        }

        return asp_reply({ ok: true, source: source, docName: doc.name, sheets: sheets, totals: totalsArr });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

var ASP_OVERLAY_LAYER_NAME = "Alignment Overlay";
var ASP_OVERLAY_ARTBOARD_NAME = "Alignment Check";

// True if an item's center point falls inside rect [L,T,R,B] (AI y-up).
function asp_centerInRect(item, rect) {
    var b = asp_itemBoundsRect(item);
    if (!b) { return false; }
    var cx = (b[0] + b[2]) / 2;
    var cy = (b[1] + b[3]) / 2;
    var L = Math.min(rect[0], rect[2]);
    var R = Math.max(rect[0], rect[2]);
    var T = Math.max(rect[1], rect[3]);
    var B = Math.min(rect[1], rect[3]);
    return cx >= L && cx <= R && cy >= B && cy <= T;
}

// True if a color is a spot color with a cut-type name (CutContour, etc.).
function asp_colorIsCutSpot(col) {
    try { return col && col.typename === "SpotColor" && asp_isCutSpotName(col.spot.name); } catch (e) { return false; }
}

// True if an item is a cut path (stroke or fill is a cut-type spot color).
function asp_itemIsCut(item) {
    try { if (item.stroked && asp_colorIsCutSpot(item.strokeColor)) { return true; } } catch (e1) {}
    try { if (item.filled && asp_colorIsCutSpot(item.fillColor)) { return true; } } catch (e2) {}
    var tn = "";
    try { tn = item.typename; } catch (e3) {}
    if (tn === "CompoundPathItem") {
        try {
            var k;
            for (k = 0; k < item.pathItems.length; k += 1) {
                if (asp_itemIsCut(item.pathItems[k])) { return true; }
            }
        } catch (e4) {}
    }
    return false;
}

// Every standalone vector path / compound path whose center lies on `rect`.
// Sub-paths of a compound are skipped (the compound is duplicated whole).
// When cutOnly is true, only cut-spot paths are kept.
function asp_collectVectorItemsOnRect(doc, rect, cutOnly) {
    var out = [];
    var i;
    try {
        for (i = 0; i < doc.compoundPathItems.length; i += 1) {
            var c = doc.compoundPathItems[i];
            if (asp_centerInRect(c, rect) && (!cutOnly || asp_itemIsCut(c))) { out.push(c); }
        }
    } catch (e1) {}
    try {
        for (i = 0; i < doc.pathItems.length; i += 1) {
            var p = doc.pathItems[i];
            var skip = false;
            try { if (p.guides) { skip = true; } } catch (eg) {}
            try { if (p.parent && p.parent.typename === "CompoundPathItem") { skip = true; } } catch (ep) {}
            if (skip) { continue; }
            if (asp_centerInRect(p, rect) && (!cutOnly || asp_itemIsCut(p))) { out.push(p); }
        }
    } catch (e2) {}
    return out;
}

// A distinct overlay color per layer, in the document's color space.
function asp_overlayColor(doc, idx) {
    var pal = [
        [230, 30, 30], [30, 120, 230], [30, 170, 80], [230, 140, 20],
        [150, 60, 200], [0, 170, 180], [210, 40, 140], [120, 120, 40]
    ];
    var rgb = pal[idx % pal.length];
    var cmykDoc = true;
    try { cmykDoc = (doc.documentColorSpace === DocumentColorSpace.CMYK); } catch (e) {}
    if (cmykDoc) {
        var t = asp_rgbToCmyk(rgb[0], rgb[1], rgb[2]);
        var col = new CMYKColor();
        col.cyan = t[0]; col.magenta = t[1]; col.yellow = t[2]; col.black = t[3];
        return col;
    }
    var rc = new RGBColor();
    rc.red = rgb[0]; rc.green = rgb[1]; rc.blue = rgb[2];
    return rc;
}

// Stack every source artboard's vector paths onto ONE new artboard, registered
// to a common origin, each artboard's paths stroked a distinct color with no
// fill. Lets you eyeball whether holes/cutouts line up across the layer stack
// (so hardware passes cleanly through all layers). Artboard 1 = bottom layer,
// drawn first; the last artboard ends up on top.
function asp_renderAlignmentOverlay(cutOnly) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var i;

        // Clear any previous overlay (layer + artboard, either mode) so re-runs
        // are clean. Match by name prefix to catch the "(all)"/"(cut)" variants.
        for (i = doc.layers.length - 1; i >= 0; i -= 1) {
            try { if (String(doc.layers[i].name).indexOf(ASP_OVERLAY_LAYER_NAME) === 0) { doc.layers[i].remove(); } } catch (eL) {}
        }
        for (i = doc.artboards.length - 1; i >= 0; i -= 1) {
            try {
                if (doc.artboards.length > 1 && String(doc.artboards[i].name).indexOf(ASP_OVERLAY_ARTBOARD_NAME) === 0) {
                    doc.artboards.remove(i);
                }
            } catch (eA) {}
        }

        var n = doc.artboards.length;
        if (n < 1) { return asp_reply({ ok: false, error: "No artboards to stack." }); }

        // Gather source paths per artboard FIRST (before adding duplicates).
        var srcRects = [];
        var srcItems = [];
        for (i = 0; i < n; i += 1) {
            var r = doc.artboards[i].artboardRect;
            srcRects.push(r);
            srcItems.push(asp_collectVectorItemsOnRect(doc, r, cutOnly));
        }

        // Target artboard: same size as artboard 1, placed right of the rightmost.
        var first = srcRects[0];
        var w = Math.abs(first[2] - first[0]);
        var h = Math.abs(first[1] - first[3]);
        var maxRight = first[2];
        for (i = 0; i < n; i += 1) { if (srcRects[i][2] > maxRight) { maxRight = srcRects[i][2]; } }
        var gap = Math.max(36, w * 0.1);
        var tL = maxRight + gap;
        var tT = first[1];
        var tR = tL + w;
        var tB = tT - h;

        var overlay = doc.layers.add();
        overlay.name = ASP_OVERLAY_LAYER_NAME;
        try { overlay.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}

        var ab = doc.artboards.add([tL, tT, tR, tB]);
        ab.name = ASP_OVERLAY_ARTBOARD_NAME + (cutOnly ? " (cut)" : " (all)");
        var abIndex = doc.artboards.length - 1;

        var totalPaths = 0;
        for (i = 0; i < n; i += 1) {
            var rect = srcRects[i];
            var dx = tL - rect[0];
            var dy = tT - rect[1];
            var col = asp_overlayColor(doc, i);
            var group = overlay.groupItems.add();
            group.name = "Layer " + (i + 1) + " — " + (String(doc.artboards[i].name) || "");
            var items = srcItems[i];
            var j;
            for (j = 0; j < items.length; j += 1) {
                var dup = asp_duplicatePathLike(items[j], group);
                if (dup) {
                    try { dup.translate(dx, dy); } catch (eT) {}
                    asp_styleItem(dup, null, col, 100, 0.5);
                    totalPaths += 1;
                }
            }
        }

        doc.artboards.setActiveArtboardIndex(abIndex);

        return asp_reply({
            ok: true,
            artboardName: ab.name,
            artboardIndex: abIndex + 1,
            layers: n,
            paths: totalPaths,
            cutOnly: cutOnly ? true : false
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_sanitizeFilename(s) {
    return String(s).replace(/[\/\\:*?"<>|\r\n\t]/g, "-").replace(/^\s+/, "").replace(/\s+$/, "");
}

function asp_pad2(n) { return n < 10 ? "0" + n : String(n); }

// Export a cut-only file: a copy of the document containing ONLY the CutContour
// paths and the Register dots (no print art, no white backing), saved to a path
// the user picks (defaulting to <name>_CUT.ai). Artboards are preserved so cut
// positions match. Non-destructive: the original on disk is never overwritten —
// the doc is stripped in memory, saved to the chosen path, then the original is
// reopened. Format follows the chosen extension (.ai / .pdf / .eps).
function asp_exportCutFile() {
    var origFile = null;
    var modified = false;
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        if (!doc.saved) {
            return asp_reply({ ok: false, error: "Save your document (Ctrl/Cmd+S) before exporting the cut file." });
        }
        origFile = doc.fullName;
        if (!origFile || !origFile.exists) {
            return asp_reply({ ok: false, error: "Save the document to disk first." });
        }

        var base = String(doc.name).replace(/\.[^.]+$/, "");
        var defFile = new File(origFile.parent.fsName + "/" + base + "_CUT.ai");
        var chosen = defFile.saveDlg("Save cut file (CutContour + Register only)");
        if (!chosen) { return asp_reply({ ok: false, cancelled: true, error: "Cancelled." }); }

        var nm = String(chosen.name).toLowerCase();
        var fmt = "ai";
        if (/\.pdf$/.test(nm)) { fmt = "pdf"; }
        else if (/\.eps$/.test(nm)) { fmt = "eps"; }

        // Unlock/show everything so keepers can be moved.
        var i;
        for (i = 0; i < doc.layers.length; i += 1) {
            try { doc.layers[i].locked = false; doc.layers[i].visible = true; } catch (eL) {}
        }

        // Collect keepers: cut paths + Register-spot dots.
        var keepers = [];
        for (i = 0; i < doc.pathItems.length; i += 1) {
            var p = doc.pathItems[i];
            var child = false;
            try { child = (p.parent && p.parent.typename === "CompoundPathItem"); } catch (eP) {}
            if (child) { continue; }
            var keep = false;
            try { keep = asp_itemIsCut(p) || asp_itemUsesSpot(p, "Register"); } catch (eK) {}
            if (keep) { keepers.push(p); }
        }
        for (i = 0; i < doc.compoundPathItems.length; i += 1) {
            var c = doc.compoundPathItems[i];
            try { if (asp_itemIsCut(c)) { keepers.push(c); } } catch (eC) {}
        }
        if (keepers.length === 0) {
            return asp_reply({ ok: false, error: "No CutContour paths or Register dots found to export." });
        }

        modified = true;
        var cutLayer = doc.layers.add();
        cutLayer.name = "CUT";
        for (i = 0; i < keepers.length; i += 1) {
            try { keepers[i].move(cutLayer, ElementPlacement.PLACEATEND); } catch (eM) {}
        }
        // Remove everything else.
        for (i = doc.layers.length - 1; i >= 0; i -= 1) {
            if (doc.layers[i] !== cutLayer) { try { doc.layers[i].remove(); } catch (eR) {}}
        }

        if (fmt === "pdf") {
            var po = new PDFSaveOptions();
            try { po.viewAfterSaving = false; } catch (eV) {}
            doc.saveAs(chosen, po);
        } else if (fmt === "eps") {
            doc.saveAs(chosen, new EPSSaveOptions());
        } else {
            doc.saveAs(chosen, new IllustratorSaveOptions());
        }

        var savedPath = chosen.fsName;
        var savedCount = keepers.length;

        // Discard the stripped in-memory doc and reopen the pristine original.
        doc.close(SaveOptions.DONOTSAVECHANGES);
        app.open(origFile);

        return asp_reply({ ok: true, path: savedPath, count: savedCount });
    } catch (e) {
        // Best-effort restore so the working file isn't left stripped.
        if (modified) {
            try { app.activeDocument.close(SaveOptions.DONOTSAVECHANGES); } catch (e2) {}
            try { if (origFile) { app.open(origFile); } } catch (e3) {}
        }
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Export each artboard as its own print-ready PDF (cropped to that artboard)
// into a "<docname> - sheets" folder beside the document, for RasterLink
// handoff. Non-destructive: after writing the PDFs it re-saves the working .ai
// so the open document is unchanged (no close/reopen). Requires a saved doc.
function asp_exportPerSheet() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        if (!doc.saved) {
            return asp_reply({ ok: false, error: "Save your document (Ctrl/Cmd+S) before exporting per-sheet files." });
        }
        var origFile = doc.fullName;
        if (!origFile || !origFile.exists) {
            return asp_reply({ ok: false, error: "Save the document to a folder first." });
        }

        var baseName = String(doc.name).replace(/\.[^.]+$/, "");
        var outFolder = new Folder(origFile.parent.fsName + "/" + baseName + " - sheets");
        if (!outFolder.exists) { outFolder.create(); }

        var n = doc.artboards.length;
        var opts = new PDFSaveOptions();
        try { opts.viewAfterSaving = false; } catch (eV) {}

        var files = [];
        var i;
        for (i = 0; i < n; i += 1) {
            var rawName = String(doc.artboards[i].name);
            // Don't export Vectra's own generated artboards as sheets.
            if (rawName.indexOf(ASP_OVERLAY_ARTBOARD_NAME) === 0 ||
                rawName.indexOf(ASP_PREVIEW_ARTBOARD_NAME) === 0) { continue; }
            opts.artboardRange = String(i + 1);
            var abName = asp_sanitizeFilename(rawName);
            if (!abName) { abName = "Sheet-" + (i + 1); }
            var f = new File(outFolder.fsName + "/" + asp_pad2(i + 1) + "_" + abName + ".pdf");
            doc.saveAs(f, opts);
            files.push(f.name);
        }

        // Restore the .ai association so the working doc is untouched.
        doc.saveAs(origFile, new IllustratorSaveOptions());

        return asp_reply({ ok: true, folder: outFolder.fsName, count: files.length, files: files });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Count clipping-mask groups in the document (groupItems includes nested).
function asp_countClippedGroups(doc) {
    var n = 0;
    var i;
    try {
        for (i = 0; i < doc.groupItems.length; i += 1) {
            try { if (doc.groupItems[i].clipped === true) { n += 1; } } catch (e) {}
        }
    } catch (e2) {}
    return n;
}

// Release every clipping mask in the document. Unlocks/shows all layers first
// (a locked/hidden mask can't be released), then repeatedly selects all and
// runs Object > Clipping Mask > Release until none remain (handles nesting).
// Reversible with a single Undo in Illustrator.
function asp_releaseAllClipMasks() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var i;

        // Unlock + show layers so their masks are selectable/releasable.
        for (i = 0; i < doc.layers.length; i += 1) {
            try { doc.layers[i].locked = false; } catch (eL) {}
            try { doc.layers[i].visible = true; } catch (eV) {}
        }

        var before = asp_countClippedGroups(doc);
        var guard = 0;
        while (asp_countClippedGroups(doc) > 0 && guard < 100) {
            guard += 1;
            try { app.executeMenuCommand("selectall"); } catch (eS) {}
            try { app.executeMenuCommand("releaseMask"); } catch (eR) {}
            try { doc.selection = null; } catch (eD) {}
        }

        var remaining = asp_countClippedGroups(doc);
        return asp_reply({
            ok: true,
            released: before - remaining,
            remaining: remaining
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Add registration marks to the ACTIVE artboard: 0.25" 100%-black circles
// filled with a spot named "Register" (created/refreshed as C0 M0 Y0 K100),
// one inset into each corner, plus a 2nd mark 2" right of the top-left one (so
// orientation is unambiguous). Marks live on a "Register" layer; re-running
// replaces only this artboard's marks. Reversible with Undo.
function asp_addRegistrationMarks() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;

        // Register spot (100% black).
        var spot = asp_findSpotByName(doc, "Register");
        if (!spot) {
            spot = doc.spots.add();
            spot.name = "Register";
            try { spot.colorType = ColorModel.SPOT; } catch (eT) {}
        }
        spot.color = asp_makeCmyk(0, 0, 0, 100);

        // Register layer (dots) + White layer (camera-readable backing on clear).
        var i;
        var layer = asp_getOrCreateLayer(doc, "Register");
        var whiteLayer = asp_getOrCreateLayer(doc, "White");
        try { layer.visible = true; layer.locked = false; } catch (eL) {}
        try { whiteLayer.visible = true; whiteLayer.locked = false; } catch (eW) {}

        // Active artboard bounds.
        var idx = doc.artboards.getActiveArtboardIndex();
        var r = doc.artboards[idx].artboardRect; // [L, T, R, B], y-up
        var L = r[0], T = r[1], R = r[2], B = r[3];

        // Clear existing marks on this artboard (dots + their white backings).
        for (i = layer.pageItems.length - 1; i >= 0; i -= 1) {
            try { if (asp_centerInRect(layer.pageItems[i], r)) { layer.pageItems[i].remove(); } } catch (eR) {}
        }
        for (i = whiteLayer.pageItems.length - 1; i >= 0; i -= 1) {
            try {
                var wi = whiteLayer.pageItems[i];
                if (String(wi.name).indexOf("Reg white") === 0 && asp_centerInRect(wi, r)) { wi.remove(); }
            } catch (eRW) {}
        }

        // Ensure the "White" spot exists (C10 M0 Y0 K0) and use it for the backings
        // so Illustrator treats them as a spot color, not a process color.
        var whiteSpot = asp_findSpotByName(doc, "White");
        if (!whiteSpot) {
            whiteSpot = doc.spots.add();
            whiteSpot.name = "White";
            try { whiteSpot.colorType = ColorModel.SPOT; } catch (eST) {}
        }
        try { whiteSpot.colorType = ColorModel.SPOT; } catch (eST2) {}
        whiteSpot.color = asp_makeCmyk(10, 0, 0, 0);
        var whiteFill = new SpotColor();
        whiteFill.spot = whiteSpot;
        whiteFill.tint = 100;

        var inset = 0.5 * 72;
        var d = 0.25 * 72;        // black dot diameter
        var dW = 0.5 * 72;        // white backing diameter
        var two = 2 * 72;
        var centers = [
            [L + inset, T - inset],         // top-left
            [L + inset + two, T - inset],   // 2nd, 2" right of top-left
            [R - inset, T - inset],         // top-right
            [L + inset, B + inset],         // bottom-left
            [R - inset, B + inset]          // bottom-right
        ];

        var j;
        for (j = 0; j < centers.length; j += 1) {
            var cx = centers[j][0];
            var cy = centers[j][1];
            // White backing circle (on White layer, behind) — White spot color.
            var wc = whiteLayer.pathItems.ellipse(cy + dW / 2, cx - dW / 2, dW, dW);
            wc.stroked = false;
            wc.filled = true;
            wc.fillColor = whiteFill;
            wc.name = "Reg white " + (j + 1);
            // Black registration dot (on Register layer, in front).
            var c = layer.pathItems.ellipse(cy + d / 2, cx - d / 2, d, d); // top, left, w, h
            c.stroked = false;
            c.filled = true;
            var sc = new SpotColor();
            sc.spot = spot;
            sc.tint = 100;
            c.fillColor = sc;
            c.name = "Register " + (j + 1);
        }

        // White plate behind, Register dots in front.
        try { whiteLayer.zOrder(ZOrderMethod.SENDTOBACK); } catch (eZW) {}
        try { layer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}

        return asp_reply({ ok: true, count: centers.length, artboard: idx + 1 });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Distance between a path's first and last anchor (its "open gap").
function asp_pathEndGap(p) {
    try {
        var pts = p.pathPoints;
        if (!pts || pts.length < 2) { return 0; }
        var a = pts[0].anchor;
        var b = pts[pts.length - 1].anchor;
        var dx = a[0] - b[0];
        var dy = a[1] - b[1];
        return Math.sqrt(dx * dx + dy * dy);
    } catch (e) { return 999999; }
}

// Close one open path if its end gap is within tolerance; else count it flagged.
function asp_closeOnePath(p, tol, res) {
    try {
        if (p.closed || p.guides) { return; }
        if (asp_pathEndGap(p) <= tol) { p.closed = true; res.closed += 1; }
        else { res.flagged += 1; }
    } catch (e) {}
}

// Close open CUT paths (paths/compounds on a cut-type spot). Endpoints within
// ASP_CLOSE_GAP_TOL points are joined closed; larger gaps are left open and
// reported as flagged (likely a real break to fix by hand). Cutters need closed
// contours, so this is safe for cut paths. Reversible with Undo.
function asp_closeOpenCutPaths() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var tol = 3; // points (~0.04 in)
        var res = { closed: 0, flagged: 0 };
        var i;
        var k;

        // Standalone cut paths.
        for (i = 0; i < doc.pathItems.length; i += 1) {
            var p = doc.pathItems[i];
            var isChild = false;
            try { isChild = (p.parent && p.parent.typename === "CompoundPathItem"); } catch (eP) {}
            if (isChild || p.closed || p.guides) { continue; }
            if (asp_itemIsCut(p)) { asp_closeOnePath(p, tol, res); }
        }
        // Open sub-paths of cut compound paths.
        for (i = 0; i < doc.compoundPathItems.length; i += 1) {
            var c = doc.compoundPathItems[i];
            if (!asp_itemIsCut(c)) { continue; }
            try {
                for (k = 0; k < c.pathItems.length; k += 1) { asp_closeOnePath(c.pathItems[k], tol, res); }
            } catch (eC) {}
        }

        return asp_reply({ ok: true, closed: res.closed, flagged: res.flagged, tol: tol });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// A short signature of a color, for duplicate-path comparison.
function asp_colorSig(col) {
    try {
        if (!col) { return "none"; }
        var tn = col.typename;
        if (tn === "SpotColor") { return "spot:" + String(col.spot.name); }
        if (tn === "CMYKColor") { return "cmyk:" + Math.round(col.cyan) + "," + Math.round(col.magenta) + "," + Math.round(col.yellow) + "," + Math.round(col.black); }
        if (tn === "RGBColor") { return "rgb:" + Math.round(col.red) + "," + Math.round(col.green) + "," + Math.round(col.blue); }
        if (tn === "GrayColor") { return "gray:" + Math.round(col.gray); }
        return tn;
    } catch (e) { return "?"; }
}

// Fingerprint a path by geometry + appearance, so only TRULY identical paths
// (same points at the same place, same fill/stroke) are treated as duplicates.
// Direction-insensitive (sorted points), so a line and its reverse still match.
function asp_pathFingerprint(p) {
    try {
        if (p.guides) { return null; }
        var pts = p.pathPoints;
        if (!pts || pts.length < 2) { return null; }
        var arr = [];
        var i;
        for (i = 0; i < pts.length; i += 1) {
            var a = pts[i].anchor;
            arr.push((Math.round(a[0] * 100) / 100) + "," + (Math.round(a[1] * 100) / 100));
        }
        arr.sort();
        var fillSig = p.filled ? asp_colorSig(p.fillColor) : "no";
        var strokeSig = p.stroked ? (asp_colorSig(p.strokeColor) + "@" + (Math.round((p.strokeWidth || 0) * 100) / 100)) : "no";
        return (p.closed ? "C" : "O") + ":" + pts.length + ":" + arr.join(";") + ":f" + fillSig + ":s" + strokeSig;
    } catch (e) { return null; }
}

// Group standalone paths (not sub-paths of a compound) by fingerprint.
function asp_duplicatePathGroups(doc) {
    var map = {};
    var order = [];
    var i;
    for (i = 0; i < doc.pathItems.length; i += 1) {
        var p = doc.pathItems[i];
        try { if (p.parent && p.parent.typename === "CompoundPathItem") { continue; } } catch (eP) { continue; }
        var fp = asp_pathFingerprint(p);
        if (!fp) { continue; }
        if (!map[fp]) { map[fp] = []; order.push(fp); }
        map[fp].push(p);
    }
    return { map: map, order: order };
}

// How many paths could be removed as exact duplicates (extras beyond one each).
function asp_countDuplicatePaths(doc) {
    var g = asp_duplicatePathGroups(doc);
    var n = 0;
    var i;
    for (i = 0; i < g.order.length; i += 1) {
        var arr = g.map[g.order[i]];
        if (arr.length > 1) { n += arr.length - 1; }
    }
    return n;
}

// Remove duplicate paths, keeping one of each identical set. Used by the
// preflight "Remove duplicates" fix. Reversible with Undo.
function asp_removeDuplicatePaths() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var g = asp_duplicatePathGroups(doc);
        var removed = 0;
        var i;
        var j;
        for (i = 0; i < g.order.length; i += 1) {
            var arr = g.map[g.order[i]];
            if (arr.length > 1) {
                for (j = 1; j < arr.length; j += 1) {
                    try { arr[j].remove(); removed += 1; } catch (eR) {}
                }
            }
        }
        return asp_reply({ ok: true, removed: removed });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_chooseSource(doc, requested) {
    var artboardCount = doc.artboards.length;
    var layerCount = doc.layers.length;

    if (requested === "artboards" || requested === "layers") {
        return requested;
    }

    if (artboardCount >= 2) {
        return "artboards";
    }
    if (layerCount >= 2) {
        return "layers";
    }
    if (artboardCount >= 1) {
        return "artboards";
    }

    return "layers";
}

function asp_preparePreviewArtboard(doc) {
    var existing = asp_findArtboardIndex(doc, ASP_PREVIEW_ARTBOARD_NAME);
    var baseRect = doc.artboards[0].artboardRect;
    var width = 720;
    var height = 520;
    var gap = 80;
    var rect;

    if (existing >= 0) {
        return existing;
    }

    rect = [
        baseRect[2] + gap,
        baseRect[1],
        baseRect[2] + gap + width,
        baseRect[1] - height
    ];
    doc.artboards.add(rect);
    existing = doc.artboards.length - 1;
    doc.artboards[existing].name = ASP_PREVIEW_ARTBOARD_NAME;

    return existing;
}

function asp_findArtboardIndex(doc, name) {
    var i;

    for (i = 0; i < doc.artboards.length; i += 1) {
        if (doc.artboards[i].name === name) {
            return i;
        }
    }

    return -1;
}

function asp_preparePreviewLayer(doc) {
    var layer = asp_getLayerByName(doc, ASP_PREVIEW_LAYER_NAME);

    if (!layer) {
        layer = doc.layers.add();
        layer.name = ASP_PREVIEW_LAYER_NAME;
    }

    layer.visible = true;
    layer.locked = false;
    asp_clearLayer(layer);

    return layer;
}

function asp_getLayerByName(doc, name) {
    var i;

    for (i = 0; i < doc.layers.length; i += 1) {
        if (doc.layers[i].name === name) {
            return doc.layers[i];
        }
    }

    return null;
}

function asp_clearLayer(layer) {
    var i;

    for (i = layer.pageItems.length - 1; i >= 0; i -= 1) {
        try {
            layer.pageItems[i].remove();
        } catch (e) {}
    }
}

function asp_drawStackPreview(doc, targetLayer, artRect, stack, diagnostics, preflightOut) {
    var layers = stack.layers || [];
    if (!diagnostics) { diagnostics = []; }
    var view = stack.view || {};
    var mode = view.mode || "isometric";
    var flat = (view.render3d === false);
    var angle = Number(view.angle);
    var tilt = Number(view.tilt);
    var maxW = asp_maxLayerValue(layers, "widthPt", 420);
    var maxH = asp_maxLayerValue(layers, "heightPt", 280);
    var fitW = 380;
    var fitH = 240;
    var scale = Math.min(fitW / maxW, fitH / maxH);
    var faceW = Math.max(120, maxW * scale);
    var faceH = Math.max(80, maxH * scale);
    var exploded = mode === "exploded";
    var i;

    if (isNaN(angle)) { angle = 7; }
    if (isNaN(tilt)) { tilt = 7; }

    // Per-layer exploded gap, sized so the spacing reads as separation.
    var gap = exploded ? Math.max(18, faceH * 0.18) : 0;

    var titleBlock = 96;
    var availH = (artRect[1] - artRect[3]) - titleBlock - 40;
    // Extrusion direction: slab extrudes DOWN + slightly RIGHT, so the thickness
    // edge shows along the bottom/right (matches the manual 3D Classic render).
    // depthDir points from the FRONT face toward the BACK face. AI Y is up, so
    // "down" is negative Y.
    var angleRad = Math.max(-60, Math.min(60, angle)) * Math.PI / 180;
    var tiltRad = Math.max(0, Math.min(45, tilt)) * Math.PI / 180;
    var depthDirX = flat ? 0 : Math.sin(angleRad);    // + = toward the right
    var depthDirY = flat ? 0 : -Math.sin(tiltRad);    // - = downward (Y is up in AI)

    asp_addText(targetLayer, "Vectra Preview", artRect[0] + 30, artRect[1] - 28, 18, asp_rgb(236, 236, 236));
    asp_addText(targetLayer, stack.docName || doc.name, artRect[0] + 30, artRect[1] - 52, 10, asp_rgb(155, 155, 155));
    var viewLabel = flat ? "flat (2D)" : (mode + " " + angle + " deg, tilt " + tilt + " deg");
    asp_addText(targetLayer, "Source: " + (stack.source || "unknown") + " / Layers: " + layers.length + " / " + viewLabel, artRect[0] + 30, artRect[1] - 68, 10, asp_rgb(155, 155, 155));

    // Resolve each sheet's silhouette + ITS OWN BOUNDS (for exact proportions).
    var rowFounds = [];
    var rowFrames = [];   // the source frame each shape is mapped THROUGH = its own bounds
    var maxRealW = 0;
    var maxRealH = 0;
    for (i = 0; i < layers.length; i += 1) {
        var rb = asp_sourceBoundsForLayer(doc, layers[i], stack.source);
        var rf = asp_findSilhouetteItem(doc, layers[i], stack.source, rb);
        var ownB = rf.item ? asp_itemBoundsRect(rf.item) : null;
        var frame = ownB || asp_rectArrayFromObject(layers[i].bounds) || rb;
        rowFounds.push(rf);
        rowFrames.push(frame);
        var rw = Math.abs(frame[2] - frame[0]);
        var rh = Math.abs(frame[1] - frame[3]);
        if (rw > maxRealW) { maxRealW = rw; }
        if (rh > maxRealH) { maxRealH = rh; }
    }
    if (maxRealW < 0.0001) { maxRealW = 1; }
    if (maxRealH < 0.0001) { maxRealH = 1; }

    var boxW = faceW;
    var boxH = faceH;
    var sharedScale = Math.min(boxW / maxRealW, boxH / maxRealH);

    // Total down-right step the stack will span (sum of per-sheet steps). Each
    // step is at least minStep so thin sheets still separate visibly.
    var minStep = Math.max(18, faceH * 0.06);
    var totalStep = 0;
    for (i = 0; i < layers.length - 1; i += 1) {
        totalStep += Math.max(minStep, asp_layerDepthPx(layers[i].thickness)) + (exploded ? gap : 0);
    }

    // Center the whole stack (largest panel + the down-right offset spread).
    var spanX = maxRealW * sharedScale + Math.abs(depthDirX) * totalStep;
    var spanY = maxRealH * sharedScale + Math.abs(depthDirY) * totalStep;
    var originLeft = artRect[0] + ((artRect[2] - artRect[0]) - spanX) / 2;
    var originTop = artRect[3] + 40 + Math.max(0, (availH - spanY) / 2) + spanY;
    // Bottom sheet (back) front-panel top-left; higher sheets step down-right
    // from here, staying inside the centered span.
    var baseLeft = originLeft;
    var baseTop = originTop;

    // Draw BACK-to-FRONT. cutline-1 (index 0) is the back/bottom sheet. Every
    // front panel is the SAME scale (sharedScale); higher sheets are simply
    // offset down+right by the depth stacked under them (parallel extrusion --
    // NO size falloff). A per-sheet MINIMUM step (minStep, above) guarantees
    // each higher layer reads as clearly down-right of the one below.
    var stepAccum = 0;
    for (i = 0; i < layers.length; i += 1) {
        var row = layers[i];
        var depthPx = asp_layerDepthPx(row.thickness);
        var extraGap = exploded ? i * gap : 0;
        // This shape's front-panel size, at the shared scale (exact proportions).
        var frame = rowFrames[i];
        var fw = Math.abs(frame[2] - frame[0]) * sharedScale;
        var fh = Math.abs(frame[1] - frame[3]) * sharedScale;
        // Parallel offset: this sheet's FRONT is shifted DOWN+RIGHT by the steps
        // accumulated under it. depthDirX>0 = right, depthDirY<0 = down, so
        // +depthDir already points down-right.
        var offX = depthDirX * stepAccum;
        var offY = depthDirY * stepAccum;
        var fLeft = baseLeft + offX;
        var fTop = baseTop + offY;
        var sheetFace = [
            [fLeft, fTop],
            [fLeft + fw, fTop],
            [fLeft + fw, fTop - fh],
            [fLeft, fTop - fh]
        ];

        var isTop = (i === layers.length - 1); // topmost / closest sheet
        asp_drawLayerBlock(doc, targetLayer, sheetFace, depthPx, depthDirX, depthDirY, row, i, stack.source, rowFounds[i], frame, isTop, diagnostics, flat);
        // Step the NEXT sheet down-right by at least minStep (plus this sheet's
        // own depth + any exploded gap), so every layer is clearly offset.
        stepAccum += Math.max(minStep, depthPx) + extraGap;
    }

    asp_drawLegend(targetLayer, artRect, layers, diagnostics);

    if (stack.showInfoBox) {
        asp_drawInfoBox(doc, targetLayer, artRect, stack, rowFrames, rowFounds);
    }

    if (preflightOut) {
        var summary = asp_runPreflight(doc, stack, rowFounds, preflightOut.items);
        preflightOut.summary = summary;
        preflightOut.sheets = asp_sheetNames(layers);

        var badgeColor = summary.errors > 0 ? asp_rgb(225, 90, 90) :
            (summary.warnings > 0 ? asp_rgb(230, 180, 80) : asp_rgb(120, 205, 140));
        var badgeText = summary.errors > 0 ?
            ("PREFLIGHT: " + summary.errors + " error(s), " + summary.warnings + " warning(s)") :
            (summary.warnings > 0 ? ("PREFLIGHT: " + summary.warnings + " warning(s)") : "PREFLIGHT: passed");
        asp_addText(targetLayer, badgeText, artRect[0] + 30, artRect[1] - 86, 11, badgeColor);
    }
}

// Visible extrusion depth (px) for one layer's thickness. 80 px/inch (halved
// from 160 per user request) -> 1/4" ~= 20, 1/8" ~= 10.
function asp_layerDepthPx(thicknessInches) {
    var t = Number(thicknessInches);
    if (isNaN(t) || t <= 0) { t = 0.125; }
    return Math.max(3, t * 80);
}

function asp_totalDepthPx(layers) {
    var sum = 0;
    var i;
    for (i = 0; i < layers.length; i += 1) {
        sum += asp_layerDepthPx(layers[i].thickness);
    }
    return sum;
}

// Straight-on product projection.
//   skewX     - horizontal shear of the top-face reveal (small; gives the
//               subtle angled hint). Driven by view angle.
//   topReveal - vertical height of the visible top face above the front face.
//               Driven by tilt. This is the "slight 3D" reveal, kept shallow.
// The front face stays axis-aligned (a true rectangle), so the plaque reads
// face-on rather than as a parallelogram side view.
function asp_projection(width, height, angle, tilt, mode) {
    var angleClamped = Math.max(-60, Math.min(60, angle));
    var tiltClamped = Math.max(0, Math.min(45, tilt));
    var angleRad = angleClamped * Math.PI / 180;
    var tiltRad = tiltClamped * Math.PI / 180;
    // Reveal depth: a fraction of the shorter dimension, scaled by tilt.
    // Perspective gets a touch more than isometric, per spec (~15 deg product
    // tilt vs clean technical iso), but both stay shallow.
    var revealBase = Math.min(width, height) * (mode === "perspective" ? 0.16 : 0.13);
    var topReveal = Math.sin(tiltRad) * revealBase;
    // Horizontal shear of the top face only, from the rotation angle. Kept
    // small so it's a hint of rotation, not a side view.
    var skewX = Math.sin(angleRad) * topReveal * 0.9;

    if (topReveal < 2) { topReveal = 2; }

    return {
        skewX: skewX,
        topReveal: topReveal
    };
}

// Draw one acrylic sheet as an extruded slab:
//   sheetFace  - the 4-corner front-face rectangle this sheet maps onto, in doc
//                coords [[L,topY],[R,topY],[R,botY],[L,botY]].
//   depthPx    - this sheet's extrusion depth (from its thickness).
//   depthDirX/Y- unit-ish direction the extrusion is offset (toward viewer).
//   frame      - the source frame (the sheet's ARTBOARD rect) the silhouette is
//                mapped THROUGH, so the shape keeps its in-artboard position.
// Draws: a SOLID extruded edge (silhouette copy pushed back by depth, darker
// shade) first, then the front face on top.
function asp_drawLayerBlock(doc, layer, sheetFace, depthPx, depthDirX, depthDirY, data, index, sourceMode, found, frame, isTop, diagnostics, flat) {
    var color = asp_substrateColor(data.substrate);
    var edge = asp_darkenColor(color, 0.78);
    var alpha = asp_substrateOpacity(data.substrate);
    var silhouette = found ? found.item : null;

    var diag = null;
    if (diagnostics) {
        diag = {
            index: index + 1,
            name: data.name,
            sourceType: data.sourceType,
            shape: found ? found.shape : "rectangle",
            via: found ? found.via : "",
            reason: found ? found.reason : "",
            fingerprint: asp_silhouetteFingerprint(silhouette),
            artItems: 0
        };
        diagnostics.push(diag);
    }

    // depthVec points from the FRONT face to the BACK face. The FRONT (stroked,
    // solid) panel is the viewer-facing one; the thickness recedes UP+LEFT
    // behind it, so the back panel and slices sit up-left and the front stays
    // the closest/lowest face. (Negated so the stroked sheetFace reads as front.)
    var dvx = -depthDirX * depthPx;
    var dvy = -depthDirY * depthPx;
    // Back face = front face pushed back along the depth vector.
    var backFace = [
        [sheetFace[0][0] + dvx, sheetFace[0][1] + dvy],
        [sheetFace[1][0] + dvx, sheetFace[1][1] + dvy],
        [sheetFace[2][0] + dvx, sheetFace[2][1] + dvy],
        [sheetFace[3][0] + dvx, sheetFace[3][1] + dvy]
    ];

    // Group all this sheet's pieces so the layer selects/moves as one unit.
    var group = layer.groupItems.add();
    group.name = "Sheet " + (index + 1) + " — " + asp_fraction(data.thickness) + " " + data.substrate;

    // Flat (3D off): draw just the face-on silhouette + perimeter stroke for
    // every sheet, no extruded edge. Sheets are overlaid concentrically, so the
    // stack reads as a clean front view. Artwork is drawn on the same face.
    if (flat) {
        var flatStroke = asp_rgb(90, 90, 90);
        if (silhouette) {
            asp_drawSilhouetteOnFace(group, silhouette, frame, sheetFace, color, null, alpha, 0);
            asp_drawSilhouetteOnFace(group, silhouette, frame, sheetFace, null, flatStroke, 100, 0.25);
        } else {
            asp_poly(group, sheetFace, color, null, alpha);
            asp_poly(group, sheetFace, null, flatStroke, 100);
        }
        var flatArt = asp_drawArtworkOnFace(doc, group, data, sourceMode, frame, sheetFace, 100, silhouette);
        if (diag) { diag.artItems = flatArt; }
        return;
    }

    // Solid slab built from STEPPED SILHOUETTE COPIES (bulletproof: every piece
    // is a full duplicated outline, so there is no point-math and no interior
    // line/box can appear). Order back-to-front:
    //   1) BACK panel (offset by full depth) -- NO stroke (covered by slices).
    //   2) Intermediate copies stepped from back toward front, edge shade, no
    //      stroke -> they fill the extruded thickness as a solid edge.
    //   3) FRONT panel (solid color) on top WITH the thin perimeter stroke.
    // Grey perimeter outline on the front face (full opacity so it reads on
    // translucent clear acrylic).
    var stroke = asp_rgb(90, 90, 90);
    // Outline the viewer-facing FRONT panel of both the FRONT (top) sheet and the
    // BACK (bottom, index 0) sheet. The front-facing panel is `backFace` (the
    // up-left silhouette copy) -- `sheetFace` reads as the rear of the slab. The
    // stroke is drawn right after the backFace fill so it sits on that panel.
    var isBottom = (index === 0);
    var strokeFace = isTop || isBottom;
    // ~1 slice per 3px of depth so thick sheets read solid; capped.
    var slices = Math.max(2, Math.min(24, Math.round(depthPx / 3)));
    var s;
    var f;
    if (silhouette) {
        asp_drawSilhouetteOnFace(group, silhouette, frame, backFace, edge, null, Math.min(100, alpha + 18), 0);
        // Crisp grey perimeter on the front-facing panel, full opacity.
        if (strokeFace) {
            asp_drawSilhouetteOnFace(group, silhouette, frame, backFace, null, stroke, 100, 0.25);
        }
        for (s = slices - 1; s >= 1; s -= 1) {
            f = s / slices;
            asp_drawSilhouetteOnFace(group, silhouette, frame, asp_offsetFace(sheetFace, dvx * f, dvy * f), edge, null, Math.min(100, alpha + 18), 0);
        }
        // Rear face fill (translucent, no stroke).
        asp_drawSilhouetteOnFace(group, silhouette, frame, sheetFace, color, null, alpha, 0);
    } else {
        asp_poly(group, backFace, edge, null, Math.min(100, alpha + 18));
        if (strokeFace) {
            asp_poly(group, backFace, null, stroke, 100);
        }
        for (s = slices - 1; s >= 1; s -= 1) {
            f = s / slices;
            asp_poly(group, asp_offsetFace(sheetFace, dvx * f, dvy * f), edge, null, Math.min(100, alpha + 18));
        }
        asp_poly(group, sheetFace, color, null, alpha);
    }

    // Render the artwork (images, text, vectors) from this sheet's source onto
    // its front-facing panel, clipped to the cut shape. Uses .add() so the art
    // group lands in FRONT of the substrate fill (and the geometry below it),
    // making it visible on the face. Drawn for every sheet that has graphics.
    var artCount = asp_drawArtworkOnFace(doc, group, data, sourceMode, frame, backFace, 100, silhouette);
    if (diag) { diag.artItems = artCount; }
}

// Return a copy of a 4-corner face translated by (ox, oy).
function asp_offsetFace(face, ox, oy) {
    return [
        [face[0][0] + ox, face[0][1] + oy],
        [face[1][0] + ox, face[1][1] + oy],
        [face[2][0] + ox, face[2][1] + oy],
        [face[3][0] + ox, face[3][1] + oy]
    ];
}

// Map a silhouette through its source frame onto a target face, styled. One
// path. (frame = the artboard rect, so the shape keeps its in-artboard offset.)
function asp_drawSilhouetteOnFace(layer, silhouette, frame, face, fill, stroke, alpha, strokeW) {
    var item = asp_duplicatePathLike(silhouette, layer);
    if (item) {
        asp_transformItemToFace(item, frame, face, 0);
        asp_styleItem(item, fill, stroke, alpha, strokeW);
    }
}

// Duplicate the silhouette, map it onto `face`, read its anchor points (the
// outline as it appears on the front face), then remove the temp copy. Returns
// an array of [x, y] points, or null.
function asp_silhouettePointsOnFace(doc, layer, silhouette, frame, face) {
    var item = asp_duplicatePathLike(silhouette, layer);
    if (!item) { return null; }
    asp_transformItemToFace(item, frame, face, 0);
    var pts = asp_readAnchorPoints(item);
    try { item.remove(); } catch (e) {}
    return pts;
}

// Read [x,y] anchor points from a path or (first path of a) compound/group.
function asp_readAnchorPoints(item) {
    var out = [];
    var pp;
    var i;
    try {
        if (item.pathPoints && item.pathPoints.length) {
            pp = item.pathPoints;
        } else if (item.pathItems && item.pathItems.length) {
            pp = item.pathItems[0].pathPoints;
        }
    } catch (e) { return null; }
    if (!pp || !pp.length) { return null; }
    for (i = 0; i < pp.length; i += 1) {
        out.push([pp[i].anchor[0], pp[i].anchor[1]]);
    }
    return out;
}

// Build the extrusion wall as ONE quad per outline segment, but ONLY for the
// edges that face the extrude direction (the viewer-facing bottom/right rim).
// For edge p[i]->p[i+1], the OUTWARD normal is found using the polygon winding
// (signed area): for CCW the outward normal of edge (ex,ey) is (ey,-ex); for CW
// it is (-ey,ex). A segment is drawn only if outward-normal . depthVec > 0.
// This skips the far/back rim, so no stray quad spans across the shape (the
// "box" artifact) and only the real thickness rim shows.
function asp_extrudeWall(layer, frontPts, dvx, dvy, fill, alpha) {
    if (!frontPts || frontPts.length < 3) { return; }
    var n = frontPts.length;
    var i;
    // Signed area to determine winding (positive = CCW in standard axes).
    var area2 = 0;
    for (i = 0; i < n; i += 1) {
        var p = frontPts[i];
        var q = frontPts[(i + 1) % n];
        area2 += (p[0] * q[1]) - (q[0] * p[1]);
    }
    var ccw = area2 > 0;
    for (i = 0; i < n; i += 1) {
        var a = frontPts[i];
        var b = frontPts[(i + 1) % n];
        var ex = b[0] - a[0];
        var ey = b[1] - a[1];
        // Outward normal depends on winding.
        var nx = ccw ? ey : -ey;
        var ny = ccw ? -ex : ex;
        if ((nx * dvx + ny * dvy) <= 0) { continue; } // back-facing rim: skip
        var quad = [
            [a[0], a[1]],
            [b[0], b[1]],
            [b[0] + dvx, b[1] + dvy],
            [a[0] + dvx, a[1] + dvy]
        ];
        asp_poly(layer, quad, fill, null, alpha);
    }
}

function asp_duplicateArtworkToFace(doc, targetLayer, data, face, sourceMode, opacity, silhouette) {
    var sourceBounds = asp_sourceBoundsForLayer(doc, data, sourceMode);
    var group = targetLayer.groupItems.add();
    var duplicated = 0;
    var i;

    if (!sourceBounds) {
        return 0;
    }

    if (sourceMode === "layers") {
        var sourceLayer = doc.layers[Number(data.sourceRef) - 1];
        if (!sourceLayer) {
            group.remove();
            return 0;
        }
        duplicated = asp_duplicateLayerItems(sourceLayer, group);
    } else {
        for (i = 0; i < doc.pageItems.length; i += 1) {
            duplicated += asp_duplicateArtboardItem(doc.pageItems[i], group, sourceBounds);
        }
    }

    if (duplicated < 1) {
        group.remove();
        return 0;
    }

    asp_transformGroupToFace(group, sourceBounds, face);
    group.opacity = opacity;

    if (silhouette) {
        asp_applyClipFromSilhouette(group, silhouette, sourceBounds, face);
    }

    return duplicated;
}

function asp_applyClipFromSilhouette(group, silhouette, sourceBounds, face) {
    var clip = asp_duplicatePathLike(silhouette, group);

    if (!clip) {
        return false;
    }

    try {
        asp_transformItemToFace(clip, sourceBounds, face, 0);
        clip.filled = false;
        clip.stroked = false;
        clip.zOrder(ZOrderMethod.BRINGTOFRONT);
        clip.clipping = true;
        group.clipped = true;
        return true;
    } catch (e) {
        try {
            group.clipped = false;
        } catch (groupErr) {}
        try {
            clip.remove();
        } catch (clipErr) {}
    }

    return false;
}

// Map a duplicated item/group from its current (artboard) coordinates onto
// `face`, using `srcRect` ([L,T,R,B]) as the SOURCE rectangle. `srcRect` should
// be the SAME rectangle the silhouette outline is mapped through (the
// silhouette's own bounds) so the artwork lands registered to the cut shape.
// Scale-then-reposition (no matrices), robust to AI's resize-anchor quirks.
function asp_mapItemThroughFrame(item, srcRect, face) {
    var srcL = srcRect[0];
    var srcT = srcRect[1];
    var srcR = srcRect[2];
    var srcB = srcRect[3];
    var srcW = Math.abs(srcR - srcL);
    var srcH = Math.abs(srcT - srcB);
    if (srcW < 0.0001 || srcH < 0.0001) { return; }

    var faceL = face[0][0];
    var faceR = face[1][0];
    var faceTopY = face[0][1];
    var faceBotY = face[2][1];
    var faceW = faceR - faceL;
    var faceH = faceTopY - faceBotY;

    var rx = faceW / srcW;
    var ry = faceH / srcH;

    var gb = asp_itemBoundsRect(item); // pre-resize [L,T,R,B]
    if (!gb) { return; }
    var gl = gb[0];
    var gt = gb[1];

    try {
        item.resize(rx * 100, ry * 100, true, true, true, true, 100, Transformation.TOPLEFT);
    } catch (e) {
        try { item.resize(rx * 100, ry * 100); } catch (e2) {}
    }

    var nb = asp_itemBoundsRect(item); // post-resize [L,T,R,B]
    if (!nb) { return; }
    // Where srcRect's top-left sits after the same scaling: distance ratios are
    // preserved regardless of the anchor AI actually used, so measure from the
    // item's NEW top-left.
    var fx = nb[0] + (srcL - gl) * rx;
    var fy = nb[1] + (srcT - gt) * ry;
    try { item.translate(faceL - fx, faceTopY - fy); } catch (e3) {}
}

// Duplicate the source artboard/layer artwork (images, text, vectors) onto the
// front-facing panel, registered to the cut shape and clipped to it. Returns
// the count of duplicated items (0 if none were found / on failure).
function asp_drawArtworkOnFace(doc, parentGroup, data, sourceMode, frame, face, opacity, silhouette) {
    var selectBounds = asp_sourceBoundsForLayer(doc, data, sourceMode);
    if (!selectBounds) { return 0; }

    // Register to the silhouette's OWN bounds (what the drawn outline uses);
    // fall back to the passed frame when there's no silhouette.
    var srcRect = silhouette ? (asp_itemBoundsRect(silhouette) || frame) : frame;
    if (!srcRect) { return 0; }

    var group = parentGroup.groupItems.add();
    var duplicated = 0;
    var i;

    if (sourceMode === "layers") {
        var sourceLayer = doc.layers[Number(data.sourceRef) - 1];
        if (!sourceLayer) { group.remove(); return 0; }
        duplicated = asp_duplicateLayerItems(sourceLayer, group, silhouette);
    } else {
        for (i = 0; i < doc.pageItems.length; i += 1) {
            duplicated += asp_duplicateArtboardItem(doc.pageItems[i], group, selectBounds, silhouette);
        }
    }

    if (duplicated < 1) { group.remove(); return 0; }

    asp_mapItemThroughFrame(group, srcRect, face);
    try { group.opacity = opacity; } catch (opErr) {}

    if (silhouette && ASP_ART_CLIP_TO_SHAPE) {
        var clip = asp_duplicatePathLike(silhouette, group);
        if (clip) {
            var clipped = false;
            try {
                asp_transformItemToFace(clip, srcRect, face, 0);
                // A clipping mask paints nothing of its own; remove any source
                // fill/stroke (deep, in case the cutline is a compound path).
                asp_applyStrokeDeep(clip, null, 0);
                try { clip.filled = false; } catch (fErr) {}
                // The mask must be the FRONTMOST item in the group.
                clip.move(group, ElementPlacement.PLACEATBEGINNING);
                clip.clipping = true;
                group.clipped = true;
                clipped = true;
            } catch (clipErr) {
                clipped = false;
            }
            // If clipping failed, leave the art unclipped (visible, slightly
            // overflowing) rather than risk a blank face.
            if (!clipped) {
                try { group.clipped = false; } catch (gErr) {}
                try { clip.remove(); } catch (cErr) {}
            }
        }
    }

    return duplicated;
}

function asp_duplicateLayerItems(sourceLayer, group, skipItem) {
    var count = 0;
    var i;

    for (i = 0; i < sourceLayer.pageItems.length; i += 1) {
        count += asp_duplicateItem(sourceLayer.pageItems[i], group, skipItem);
    }

    return count;
}

function asp_duplicateArtboardItem(item, group, artboardRect, skipItem) {
    if (!asp_isRenderableSourceItem(item)) {
        return 0;
    }

    try {
        if (!asp_boundsTouchRect(item.visibleBounds, artboardRect)) {
            return 0;
        }
    } catch (e) {
        return 0;
    }

    return asp_duplicateItem(item, group, skipItem);
}

function asp_duplicateItem(item, group, skipItem) {
    if (!asp_isRenderableSourceItem(item)) {
        return 0;
    }

    if (asp_isSilhouetteGuideItem(item)) {
        return 0;
    }

    // Skip the item being used as THIS sheet's cut shape -- we already draw the
    // substrate panel from it, and its fill would otherwise occlude artwork that
    // sits behind it in the source z-order.
    if (skipItem && asp_isSameItem(item, skipItem)) {
        return 0;
    }

    try {
        item.duplicate(group, ElementPlacement.PLACEATEND);
        return 1;
    } catch (e) {
        return 0;
    }
}

// Best-effort identity test for two Illustrator page items: reference equality,
// then uuid, then a typename + geometric-bounds match as a fallback.
function asp_isSameItem(a, b) {
    if (!a || !b) { return false; }
    try { if (a === b) { return true; } } catch (eqErr) {}
    try {
        if (a.uuid && b.uuid) { return a.uuid === b.uuid; }
    } catch (uuidErr) {}
    try {
        if (a.typename !== b.typename) { return false; }
        var ba = a.geometricBounds;
        var bb = b.geometricBounds;
        var tol = 0.01;
        return Math.abs(ba[0] - bb[0]) < tol && Math.abs(ba[1] - bb[1]) < tol &&
               Math.abs(ba[2] - bb[2]) < tol && Math.abs(ba[3] - bb[3]) < tol;
    } catch (geomErr) {}
    return false;
}

function asp_isRenderableSourceItem(item) {
    try {
        if (!item || item.hidden || item.locked) {
            return false;
        }
        if (item.layer && item.layer.name === ASP_PREVIEW_LAYER_NAME) {
            return false;
        }
        if (item.guides) {
            return false;
        }
    } catch (e) {
        return false;
    }

    return true;
}

function asp_sourceBoundsForLayer(doc, data, sourceMode) {
    if (sourceMode === "layers") {
        return asp_rectArrayFromObject(data.bounds) || doc.artboards[0].artboardRect;
    }

    return asp_rectArrayFromObject(data.bounds);
}

// Returns { item, shape, via, reason }:
//   item   - the chosen silhouette path (or null)
//   shape  - "cutline" | "largest" | "rectangle"
//   via    - human-readable origin (e.g. "layer 'cutline'", "largest closed path")
//   reason - explanation, especially when it falls back to rectangle
//
// Detection priority, per requirement:
//   1. A closed path on/under a layer (or sublayer) whose name matches a cutline
//      keyword (cutline/outline/shape/profile/cut). The PATH ITSELF MAY BE
//      UNNAMED — the layer/sublayer name is the signal.
//   2. A closed path that is itself named with a cutline keyword.
//   3. Largest closed path on the source layer/artboard (fallback).
//   4. Nothing -> caller draws a plain rectangle.
function asp_findSilhouetteItem(doc, data, sourceMode, sourceBounds) {
    var stackNumber = Number(data.stackNumber);
    var numberedMatch = null;   // cutline whose trailing number == this sheet
    var numberedVia = "";
    var unnumberedNamed = null; // cutline with a keyword but no number (shared)
    var unnumberedVia = "";
    var bestLargest = null;
    var bestArea = 0;
    var candidates = [];
    var sourceLayer = null;
    var c;
    var cNum;
    var i;

    if (!sourceBounds) {
        return { item: null, shape: "rectangle", via: "none", reason: "no source bounds for this layer" };
    }

    if (sourceMode === "layers") {
        sourceLayer = doc.layers[Number(data.sourceRef) - 1];
        if (!sourceLayer) {
            return { item: null, shape: "rectangle", via: "none", reason: "source layer not found" };
        }
        // Search this sheet's own layer + all its sublayers (closed paths)...
        asp_collectClosedPaths(sourceLayer, sourceBounds, candidates);
        // ...and ALSO any cutline/outline-named layer document-wide, since a
        // dedicated cutline layer holds the outlines for every sheet. Each
        // outline is matched to its sheet by a trailing number in the name.
        asp_collectCutlineLayerPaths(doc, sourceBounds, candidates);
    } else {
        // Artboard model: search every closed path that falls on this artboard,
        // wherever it lives (including a shared cutline/outline layer).
        for (i = 0; i < doc.pathItems.length; i += 1) {
            if (asp_isSilhouetteCandidate(doc.pathItems[i], sourceBounds)) {
                candidates.push(doc.pathItems[i]);
            }
        }
    }

    for (i = 0; i < candidates.length; i += 1) {
        c = candidates[i];
        if (asp_isSilhouetteGuideItem(c)) {
            cNum = asp_silhouetteNumber(c);
            if (cNum > 0 && cNum === stackNumber && !numberedMatch) {
                numberedMatch = c;
                numberedVia = asp_silhouetteVia(c);
            } else if (cNum === 0 && !unnumberedNamed) {
                // A keyword cutline with no number: a shared outline fallback.
                unnumberedNamed = c;
                unnumberedVia = asp_silhouetteVia(c);
            }
        }
        if (asp_candidateArea(c) > bestArea) {
            bestArea = asp_candidateArea(c);
            bestLargest = c;
        }
    }

    if (numberedMatch) {
        return {
            item: numberedMatch,
            shape: "cutline",
            via: numberedVia + " (#" + stackNumber + ")",
            reason: "matched numbered cutline to sheet " + stackNumber
        };
    }
    if (unnumberedNamed) {
        return {
            item: unnumberedNamed,
            shape: "cutline",
            via: unnumberedVia + " (shared)",
            reason: "no numbered cutline for sheet " + stackNumber + "; using shared cutline"
        };
    }
    if (bestLargest) {
        return {
            item: bestLargest,
            shape: "largest",
            via: "largest closed path",
            reason: "no cutline/outline found; using largest closed path"
        };
    }
    return {
        item: null,
        shape: "rectangle",
        via: "none",
        reason: "no closed path found on this " + (sourceMode === "layers" ? "layer" : "artboard") + "; drew rectangle"
    };
}

// Collect closed paths from any top-level layer (and its sublayers) whose name
// matches a cutline keyword. This lets a single dedicated "cutline" layer hold
// all sheets' outlines; each is matched to its sheet by a trailing number.
function asp_collectCutlineLayerPaths(doc, sourceBounds, out) {
    var i;

    for (i = 0; i < doc.layers.length; i += 1) {
        try {
            if (doc.layers[i].name === ASP_PREVIEW_LAYER_NAME) {
                continue;
            }
            if (asp_isNamedSilhouette(doc.layers[i].name)) {
                asp_collectClosedPaths(doc.layers[i], sourceBounds, out);
            }
        } catch (e) {}
    }
}

// Trailing number in a cutline's own name or its containing layer's name.
// "cutline-2", "outline 2", "cut_2", "Cutline 02" -> 2. None -> 0.
function asp_silhouetteNumber(item) {
    var n;

    try {
        n = asp_trailingNumber(item.name);
        if (n > 0) { return n; }
    } catch (e) {}

    try {
        if (item.layer) {
            n = asp_trailingNumber(item.layer.name);
            if (n > 0) { return n; }
        }
    } catch (layerErr) {}

    return 0;
}

function asp_trailingNumber(name) {
    var text = String(name || "");
    var match = text.match(/(\d+)\s*$/);

    if (match) {
        return Number(match[1]);
    }

    return 0;
}

// Recursively collect closed path candidates from a layer and its sublayers.
function asp_collectClosedPaths(container, sourceBounds, out) {
    var i;

    try {
        for (i = 0; i < container.pathItems.length; i += 1) {
            if (asp_isSilhouetteCandidate(container.pathItems[i], sourceBounds)) {
                out.push(container.pathItems[i]);
            }
        }
    } catch (e) {}

    try {
        for (i = 0; i < container.layers.length; i += 1) {
            asp_collectClosedPaths(container.layers[i], sourceBounds, out);
        }
    } catch (subErr) {}
}

// Describe where a matched silhouette came from (for diagnostics).
function asp_silhouetteVia(item) {
    try {
        if (asp_isNamedSilhouette(item.name)) {
            return "path named '" + item.name + "'";
        }
    } catch (e) {}
    try {
        if (item.layer && asp_isNamedSilhouette(item.layer.name)) {
            return "layer '" + item.layer.name + "'";
        }
    } catch (layerErr) {}
    return "cutline naming";
}

function asp_isSilhouetteCandidate(item, sourceBounds) {
    if (!asp_isRenderableSourceItem(item)) {
        return false;
    }

    try {
        if (!item.closed || item.guides) {
            return false;
        }
        if (!asp_boundsTouchRect(item.visibleBounds, sourceBounds)) {
            return false;
        }
        if (asp_candidateArea(item) < 25) {
            return false;
        }
    } catch (e) {
        return false;
    }

    return true;
}

// Cutline keywords. The convention: name a LAYER or SUBLAYER (preferred, since
// path items can't be reliably named) one of these, OR name the path itself.
function asp_isNamedSilhouette(name) {
    var text = String(name || "").toLowerCase();
    return text.indexOf("cutline") >= 0 ||
        text.indexOf("outline") >= 0 ||
        text.indexOf("profile") >= 0 ||
        text.indexOf("shape") >= 0 ||
        text.indexOf("cut") >= 0;
}

// True if this path is a cutline/outline guide: either it is named with a
// cutline keyword, or it lives on a layer/sublayer named with one. In
// Illustrator, pathItem.layer resolves to the nearest containing (sub)layer, so
// a path on a sublayer named "cutline" is correctly recognized.
function asp_isSilhouetteGuideItem(item) {
    try {
        if (asp_isNamedSilhouette(item.name)) {
            return true;
        }
    } catch (nameErr) {}

    try {
        if (item.layer && asp_isNamedSilhouette(item.layer.name)) {
            return true;
        }
    } catch (e) {}

    return false;
}

function asp_candidateArea(item) {
    try {
        if (item.area) {
            return Math.abs(item.area);
        }
    } catch (e) {}

    try {
        var b = item.visibleBounds;
        return Math.abs((b[2] - b[0]) * (b[1] - b[3]));
    } catch (boundsErr) {}

    return 0;
}

// Compact geometry fingerprint of the chosen silhouette, for diagnostics:
// "WxH, N pts". Two sheets showing the SAME fingerprint means the same path is
// being drawn for both (a detection/draw bug); DIFFERENT fingerprints mean the
// shapes are genuinely distinct and any sameness is purely visual/positional.
function asp_silhouetteFingerprint(item) {
    if (!item) {
        return "(none)";
    }

    var w = 0;
    var h = 0;
    var pts = 0;

    try {
        var b = item.visibleBounds;
        w = Math.round(Math.abs(b[2] - b[0]));
        h = Math.round(Math.abs(b[1] - b[3]));
    } catch (e) {}

    try {
        if (item.pathPoints) {
            pts = item.pathPoints.length;
        }
    } catch (ptErr) {}

    return String(w) + "x" + String(h) + ", " + String(pts) + " pts";
}

function asp_duplicatePathLike(item, destination) {
    try {
        return item.duplicate(destination, ElementPlacement.PLACEATEND);
    } catch (e) {}

    return null;
}

function asp_styleItem(item, fillColor, strokeColor, opacity, strokeWidth) {
    // Fill + opacity on the item itself (a compound path keeps its holes/winding).
    try {
        if (fillColor) {
            item.filled = true;
            item.fillColor = fillColor;
        } else {
            item.filled = false;
        }
    } catch (e) {}

    try {
        item.opacity = opacity;
    } catch (opacityErr) {}

    // Stroke must be pushed to EVERY sub-path of a compound path. Setting it only
    // on the CompoundPathItem does not override the sub-paths' own stroke, so a
    // duplicated cutline would otherwise keep the source art's heavy black cut
    // line instead of our thin grey perimeter (or no stroke at all).
    asp_applyStrokeDeep(item, strokeColor, strokeWidth);
}

function asp_applyStrokeDeep(item, strokeColor, strokeWidth) {
    try {
        if (strokeColor && strokeWidth > 0) {
            item.stroked = true;
            item.strokeColor = strokeColor;
            item.strokeWidth = strokeWidth;
        } else {
            item.stroked = false;
        }
    } catch (strokeErr) {}

    var tn = "";
    try { tn = item.typename; } catch (tnErr) {}
    if (tn === "CompoundPathItem") {
        var pi = null;
        var k;
        try { pi = item.pathItems; } catch (piErr) {}
        if (pi) {
            for (k = 0; k < pi.length; k += 1) {
                asp_applyStrokeDeep(pi[k], strokeColor, strokeWidth);
            }
        }
    }
}

// An item's own geometric bounds as [left, top, right, bottom], in the same
// coordinate convention the face matrix expects (top > bottom in AI's Y-up
// document space). Prefers geometricBounds (ignores stroke); falls back to
// visibleBounds. Returns null if unavailable.
function asp_itemBoundsRect(item) {
    var b;
    try {
        b = item.geometricBounds;
    } catch (e1) {
        try {
            b = item.visibleBounds;
        } catch (e2) {
            return null;
        }
    }
    if (!b || typeof b.length === "undefined" || b.length < 4) {
        return null;
    }
    // AI geometricBounds = [left, top, right, bottom].
    return [b[0], b[1], b[2], b[3]];
}

function asp_rectArrayFromObject(bounds) {
    if (!bounds) {
        return null;
    }

    if (typeof bounds.length !== "undefined") {
        return bounds;
    }

    return [bounds.left, bounds.top, bounds.right, bounds.bottom];
}

// Same scale-then-reposition approach as asp_transformItemToFace, for groups.
function asp_transformGroupToFace(group, sourceBounds, face) {
    asp_transformItemToFace(group, sourceBounds, face, 0);
}

// Place a duplicated item onto the target face by SCALE-THEN-REPOSITION, which
// is independent of Illustrator's transform-anchor quirks (matrix TX/TY were
// being discarded by the anchor, leaving pieces near their source artboards).
//   face = [[L,topY],[R,topY],[R,botY],[L,botY]] in AI doc coords (topY > botY).
// 1) non-uniformly resize the item to the face's width/height,
// 2) read its real geometricBounds and translate its top-left to the face's
//    top-left so it lands exactly on the face.
function asp_transformItemToFace(item, sourceBounds, face, yOffset) {
    var faceL = face[0][0];
    var faceR = face[1][0];
    var faceTopY = face[0][1];
    var faceBotY = face[2][1];
    var faceW = faceR - faceL;
    var faceH = faceTopY - faceBotY;

    var b = asp_itemBoundsRect(item); // [left, top, right, bottom]
    if (!b) { return; }
    var curW = Math.abs(b[2] - b[0]);
    var curH = Math.abs(b[1] - b[3]);
    if (curW < 0.0001 || curH < 0.0001) { return; }

    var sx = (faceW / curW) * 100;  // resize() percentages
    var sy = (faceH / curH) * 100;
    try {
        item.resize(sx, sy, true, true, true, true, 100, Transformation.TOPLEFT);
    } catch (e) {
        try { item.resize(sx, sy); } catch (e2) {}
    }

    // After resizing, move the (now correctly sized) item so its top-left
    // corner sits on the face's top-left corner.
    var nb = asp_itemBoundsRect(item);
    if (nb) {
        var dx = faceL - nb[0];
        var dy = faceTopY - nb[1];
        try { item.translate(dx, dy + (yOffset || 0)); } catch (e3) {}
    }
}

function asp_faceMatrix(sourceBounds, face) {
    var left = sourceBounds[0];
    var top = sourceBounds[1];
    var right = sourceBounds[2];
    var bottom = sourceBounds[3];
    var width = right - left;
    var height = bottom - top;
    var matrix = app.getIdentityMatrix();

    if (Math.abs(width) < 0.0001 || Math.abs(height) < 0.0001) {
        return matrix;
    }

    matrix.mValueA = (face[1][0] - face[0][0]) / width;
    matrix.mValueB = (face[1][1] - face[0][1]) / width;
    matrix.mValueC = (face[3][0] - face[0][0]) / height;
    matrix.mValueD = (face[3][1] - face[0][1]) / height;
    matrix.mValueTX = face[0][0] - (matrix.mValueA * left) - (matrix.mValueC * top);
    matrix.mValueTY = face[0][1] - (matrix.mValueB * left) - (matrix.mValueD * top);

    return matrix;
}

function asp_drawLegend(layer, artRect, layers, diagnostics) {
    var x = artRect[0] + 500;
    var y = artRect[1] - 110;
    var i;
    var shapeText;
    var shapeColor;
    var d;

    asp_addText(layer, "Stack order", x, y + 24, 12, asp_rgb(236, 236, 236));
    asp_addText(layer, "Bottom to top", x, y + 8, 9, asp_rgb(155, 155, 155));

    for (i = 0; i < layers.length; i += 1) {
        var row = layers[i];
        var yy = y - (i * 42);
        d = (diagnostics && diagnostics[i]) ? diagnostics[i] : null;
        asp_rect(layer, x, yy, 18, 18, asp_substrateColor(row.substrate), asp_rgb(90, 90, 90), asp_substrateOpacity(row.substrate));
        asp_addText(layer, String(i + 1) + ". " + row.name, x + 26, yy + 2, 8, asp_rgb(225, 225, 225));
        asp_addText(layer, asp_fraction(row.thickness) + ", " + row.substrate, x + 26, yy - 11, 7, asp_rgb(155, 155, 155));

        if (d) {
            if (d.shape === "cutline") {
                shapeText = "shape: cutline (" + d.via + ")";
                shapeColor = asp_rgb(120, 205, 140);
            } else if (d.shape === "largest") {
                shapeText = "shape: largest closed path (no cutline)";
                shapeColor = asp_rgb(220, 190, 120);
            } else {
                shapeText = "shape: rectangle fallback";
                shapeColor = asp_rgb(225, 140, 130);
            }
            asp_addText(layer, shapeText, x + 26, yy - 22, 7, shapeColor);
            var artCountText = "art on face: " + (typeof d.artItems === "number" ? d.artItems : 0) + " item(s)";
            var artCountColor = (d.artItems > 0) ? asp_rgb(120, 205, 140) : asp_rgb(225, 140, 130);
            asp_addText(layer, artCountText, x + 26, yy - 32, 7, artCountColor);
        }
    }
}

// Info box: per-sheet finished size (from the cut shape) + every spot and CMYK
// color used in that sheet's source artwork, each with a swatch. The cut-line
// spot (e.g. CutContour) is guaranteed to appear and is flagged as the cut line.
function asp_drawInfoBox(doc, layer, artRect, stack, rowFrames, rowFounds) {
    var layers = stack.layers || [];
    var x = artRect[0] + 500;
    // Start below the legend (legend grows downward from artRect[1]-110 by 42/row).
    var y = (artRect[1] - 110) - (layers.length * 42) - 24;
    var cutHi = asp_rgb(235, 150, 90);
    var i;
    var j;

    asp_addText(layer, "Specs (per sheet)", x, y, 12, asp_rgb(236, 236, 236));
    y -= 22;

    for (i = 0; i < layers.length; i += 1) {
        var frame = rowFrames[i] || layers[i].bounds;
        var wpt = frame ? Math.abs(frame[2] - frame[0]) : 0;
        var hpt = frame ? Math.abs(frame[1] - frame[3]) : 0;
        var win = wpt / 72;
        var hin = hpt / 72;

        asp_addText(layer, String(i + 1) + ". " + layers[i].name, x, y, 9, asp_rgb(225, 225, 225));
        y -= 13;
        asp_addText(
            layer,
            "size: " + asp_fmtIn(win) + " x " + asp_fmtIn(hin) + " in  (" +
                Math.round(win * 25.4) + " x " + Math.round(hin * 25.4) + " mm)",
            x, y, 7, asp_rgb(170, 170, 170)
        );
        y -= 15;

        // Identify the cut color from the detected cut shape, then total the
        // linear length of every path using that cut color on this sheet.
        var silh = (rowFounds && rowFounds[i]) ? rowFounds[i].item : null;
        var cut = asp_silhouetteCutColor(silh);
        var cutKey = cut ? asp_colorKey(cut) : null;

        if (cut) {
            var cutLenPt = asp_collectCutLengthPt(doc, layers[i], stack.source, cutKey);
            if (cutLenPt > 0) {
                var cin = cutLenPt / 72;
                asp_addText(
                    layer,
                    "cut length: " + asp_fmtIn(cin) + " in  (" + Math.round(cin * 25.4) + " mm)",
                    x, y, 7, cutHi
                );
                y -= 15;
            }
        }

        var colors = asp_collectSheetColors(doc, layers[i], stack.source);

        // Make sure the detected cut shape's own color is listed (in case the
        // cutline path was skipped, e.g. it is a guide).
        if (cut) { asp_ensureColorPresent(cut, colors); }

        var drew = 0;

        for (j = 0; j < colors.spots.length && j < 24; j += 1) {
            var sp = colors.spots[j];
            var spIsCut = (cutKey === asp_colorKey({ kind: "spot", name: sp.name })) || asp_isCutSpotName(sp.name);
            asp_rect(layer, x, y, 12, 12, asp_swatchColor(sp, true), asp_rgb(90, 90, 90), 100);
            asp_addText(
                layer,
                "Spot: " + sp.name + "  (" + asp_cmykLabel(sp) + ")" + (spIsCut ? "   — CUT LINE" : ""),
                x + 18, y - 1, 7, spIsCut ? cutHi : asp_rgb(205, 205, 205)
            );
            y -= 16;
            drew += 1;
        }
        for (j = 0; j < colors.process.length && j < 24; j += 1) {
            var pc = colors.process[j];
            var pcIsCut = (cutKey === asp_colorKey({ kind: "process", c: pc.c, m: pc.m, y: pc.y, k: pc.k }));
            asp_rect(layer, x, y, 12, 12, asp_swatchColor(pc, false), asp_rgb(90, 90, 90), 100);
            asp_addText(
                layer,
                "CMYK: " + asp_cmykLabel(pc) + (pcIsCut ? "   — CUT LINE" : ""),
                x + 18, y - 1, 7, pcIsCut ? cutHi : asp_rgb(205, 205, 205)
            );
            y -= 16;
            drew += 1;
        }
        if (drew === 0) {
            asp_addText(layer, "(no spot / CMYK colors found)", x, y, 7, asp_rgb(150, 150, 150));
            y -= 16;
        }
        y -= 8;
    }
}

// True for spot names that denote a cut/score/contour path (CutContour, Thru-cut,
// Kiss Cut, perf, crease, score, cut line, etc.).
function asp_isCutSpotName(name) {
    var t = String(name || "").toLowerCase();
    return t.indexOf("cutcontour") >= 0 ||
        t.indexOf("cut contour") >= 0 ||
        t.indexOf("contour") >= 0 ||
        t.indexOf("thru-cut") >= 0 || t.indexOf("thru cut") >= 0 ||
        t.indexOf("through cut") >= 0 ||
        t.indexOf("kiss") >= 0 ||
        t.indexOf("cut line") >= 0 || t.indexOf("cutline") >= 0 ||
        t.indexOf("perf") >= 0 ||
        t.indexOf("crease") >= 0 ||
        t.indexOf("score") >= 0;
}

// Read the cut shape's own color (prefer stroke, then fill; drills into a
// compound path's first sub-path). Returns a color entry or null.
function asp_silhouetteCutColor(item) {
    if (!item) { return null; }
    var col = null;
    try { if (item.stroked) { col = item.strokeColor; } } catch (e) {}
    if (asp_isNoColor(col)) {
        try { if (item.filled) { col = item.fillColor; } } catch (e2) {}
    }
    if (asp_isNoColor(col)) {
        var tn = "";
        try { tn = item.typename; } catch (e3) {}
        if (tn === "CompoundPathItem") {
            try {
                var sub = item.pathItems[0];
                if (sub.stroked) { col = sub.strokeColor; }
                else if (sub.filled) { col = sub.fillColor; }
            } catch (e4) {}
        }
    }
    return asp_isNoColor(col) ? null : asp_colorEntry(col);
}

function asp_isNoColor(color) {
    if (!color) { return true; }
    try { return color.typename === "NoColor"; } catch (e) { return true; }
}

// Normalize any color object into a list entry, or null for non-swatchable ones.
function asp_colorEntry(color) {
    if (!color) { return null; }
    var tn = "";
    try { tn = color.typename; } catch (e) { return null; }

    if (tn === "SpotColor") {
        var name = "";
        var spot = null;
        var c = 0, m = 0, y = 0, k = 0;
        try { spot = color.spot; name = String(color.spot.name); } catch (e1) {}
        try {
            var sc = color.spot.color;
            if (sc && sc.typename === "CMYKColor") { c = sc.cyan; m = sc.magenta; y = sc.yellow; k = sc.black; }
            else if (sc && sc.typename === "RGBColor") {
                var rc = asp_rgbToCmyk(sc.red, sc.green, sc.blue);
                c = rc[0]; m = rc[1]; y = rc[2]; k = rc[3];
            }
        } catch (e2) {}
        return { kind: "spot", name: (name || "Spot"), c: c, m: m, y: y, k: k, spot: spot };
    }
    if (tn === "CMYKColor") { return { kind: "process", c: color.cyan, m: color.magenta, y: color.yellow, k: color.black }; }
    if (tn === "GrayColor") { return { kind: "process", c: 0, m: 0, y: 0, k: color.gray }; }
    if (tn === "RGBColor") {
        var cc = asp_rgbToCmyk(color.red, color.green, color.blue);
        return { kind: "process", c: cc[0], m: cc[1], y: cc[2], k: cc[3] };
    }
    return null;
}

function asp_colorKey(entry) {
    if (!entry) { return null; }
    if (entry.kind === "spot") { return "spot:" + entry.name; }
    return "proc:" + Math.round(entry.c) + "-" + Math.round(entry.m) + "-" + Math.round(entry.y) + "-" + Math.round(entry.k);
}

// Sum the linear length (points) of every path on a sheet that is a cut path:
// stroked/filled with a cut-named spot, or matching the detected cut color key.
function asp_collectCutLengthPt(doc, layerData, sourceMode, cutKey) {
    var acc = { len: 0, cutKey: cutKey };
    var i;
    if (sourceMode === "layers") {
        var srcLayer = doc.layers[Number(layerData.sourceRef) - 1];
        if (srcLayer) {
            for (i = 0; i < srcLayer.pageItems.length; i += 1) {
                asp_accumCutLength(srcLayer.pageItems[i], acc);
            }
        }
    } else {
        var sb = asp_sourceBoundsForLayer(doc, layerData, sourceMode);
        for (i = 0; i < doc.pageItems.length; i += 1) {
            var it = doc.pageItems[i];
            try {
                if (sb && !asp_boundsTouchRect(it.visibleBounds, sb)) { continue; }
            } catch (e) { continue; }
            asp_accumCutLength(it, acc);
        }
    }
    return acc.len;
}

function asp_accumCutLength(item, acc) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    try { if (item.layer && item.layer.name === ASP_PREVIEW_LAYER_NAME) { return; } } catch (le) {}
    try { if (item.hidden) { return; } } catch (he) {}

    var k;
    if (tn === "GroupItem") {
        try {
            for (k = 0; k < item.pageItems.length; k += 1) {
                asp_accumCutLength(item.pageItems[k], acc);
            }
        } catch (ge) {}
        return;
    }
    if (tn === "CompoundPathItem") {
        if (asp_itemIsCut(item, acc.cutKey)) {
            try {
                for (k = 0; k < item.pathItems.length; k += 1) {
                    acc.len += asp_pathItemLengthPt(item.pathItems[k]);
                }
            } catch (ce) {}
        }
        return;
    }
    if (tn === "PathItem") {
        if (asp_itemIsCut(item, acc.cutKey)) {
            acc.len += asp_pathItemLengthPt(item);
        }
        return;
    }
}

// True if the item's stroke or fill is a cut-named spot, or matches cutKey.
function asp_itemIsCut(item, cutKey) {
    var entries = [];
    try { if (item.stroked) { entries.push(asp_colorEntry(item.strokeColor)); } } catch (e1) {}
    try { if (item.filled) { entries.push(asp_colorEntry(item.fillColor)); } } catch (e2) {}
    var tn = "";
    try { tn = item.typename; } catch (e3) {}
    if (tn === "CompoundPathItem") {
        try {
            var sub = item.pathItems[0];
            if (sub.stroked) { entries.push(asp_colorEntry(sub.strokeColor)); }
            if (sub.filled) { entries.push(asp_colorEntry(sub.fillColor)); }
        } catch (e4) {}
    }
    var i;
    for (i = 0; i < entries.length; i += 1) {
        var e = entries[i];
        if (!e) { continue; }
        if (e.kind === "spot" && asp_isCutSpotName(e.name)) { return true; }
        if (cutKey && asp_colorKey(e) === cutKey) { return true; }
    }
    return false;
}

// Length (points) of one path, summing each segment as a sampled cubic bezier
// (straight segments fall out as lines). Includes the closing segment if closed.
function asp_pathItemLengthPt(path) {
    var pts;
    try { pts = path.pathPoints; } catch (e) { return 0; }
    if (!pts || pts.length < 2) { return 0; }
    var n = pts.length;
    var segs = path.closed ? n : (n - 1);
    var len = 0;
    var i;
    for (i = 0; i < segs; i += 1) {
        var a = pts[i];
        var b = pts[(i + 1) % n];
        len += asp_bezierLengthPt(a.anchor, a.rightDirection, b.leftDirection, b.anchor);
    }
    return len;
}

function asp_bezierLengthPt(p0, p1, p2, p3) {
    var steps = 24;
    var px = p0[0], py = p0[1];
    var total = 0;
    var s, t, mt, a, b, c, d, x, y, dx, dy;
    for (s = 1; s <= steps; s += 1) {
        t = s / steps;
        mt = 1 - t;
        a = mt * mt * mt;
        b = 3 * mt * mt * t;
        c = 3 * mt * t * t;
        d = t * t * t;
        x = a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0];
        y = a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1];
        dx = x - px; dy = y - py;
        total += Math.sqrt(dx * dx + dy * dy);
        px = x; py = y;
    }
    return total;
}

// ---- Preflight ------------------------------------------------------------
// Runs cut-path-integrity and print-quality checks per sheet (plus a couple of
// document-level checks) and fills `out` with { sheet, level, msg } entries.
// level: "fail" | "warn" | "info" | "ok". Returns { errors, warnings }.
function asp_sheetNames(layers) {
    var out = [];
    var i;
    for (i = 0; i < layers.length; i += 1) {
        out.push({ number: i + 1, name: String(layers[i].name || ("Sheet " + (i + 1))) });
    }
    return out;
}

function asp_runPreflight(doc, stack, rowFounds, out) {
    var layers = stack.layers || [];
    var summary = { errors: 0, warnings: 0 };
    var docCMYK = true;
    try { docCMYK = (doc.documentColorSpace === DocumentColorSpace.CMYK); } catch (e) {}

    var i;

    // Document-level.
    var cutSpots = asp_countCutSpots(doc);
    if (cutSpots > 1) {
        out.push({ sheet: 0, level: "warn", msg: "Document has " + cutSpots + " cut-type spot colors (expect one 'CutContour')." });
        summary.warnings += 1;
    }
    if (!docCMYK) {
        out.push({ sheet: 0, level: "warn", msg: "Document color mode is RGB (print is usually CMYK)." });
        summary.warnings += 1;
    }
    asp_checkMaterialSpots(doc, out, summary);
    asp_checkArtboardSizes(doc, stack, out, summary);
    asp_checkOverprints(doc, out, summary);

    // Duplicate-path check is intentionally NOT run here — it fingerprints every
    // anchor point on every path and is too slow for large documents. Use the
    // "Check duplicates" button in Fix & prep to run it on demand.

    for (i = 0; i < layers.length; i += 1) {
        var rf = rowFounds[i] || {};
        var silh = rf.item || null;
        var shape = rf.shape || "rectangle";
        var cut = asp_silhouetteCutColor(silh);
        var cutKey = cut ? asp_colorKey(cut) : null;
        var stats = asp_preflightScan(doc, layers[i], stack.source, cutKey);
        var startLen = out.length;
        var sheetNo = i + 1;

        // --- Cut-path integrity ---
        if (shape !== "cutline") {
            asp_pfPush(out, summary, sheetNo, "warn",
                "No named cut path found (using " + (shape === "largest" ? "largest closed path" : "rectangle fallback") + ").");
        }
        if (cut && cut.kind === "process") {
            asp_pfPush(out, summary, sheetNo, "fail", "Cut path uses a CMYK color, not a spot — set a 'CutContour' spot.");
        } else if (cut && cut.kind === "spot" && String(cut.name).toLowerCase() !== "cutcontour") {
            asp_pfPush(out, summary, sheetNo, "warn", "Cut spot is '" + cut.name + "' (expected 'CutContour').",
                {
                    fix: { action: "renameSpot", from: cut.name, to: "CutContour" },
                    fixLabel: "Rename to 'CutContour'",
                    locate: { kind: "spot", name: cut.name }
                });
        }
        if (stats.cutOpen > 0) {
            asp_pfPush(out, summary, sheetNo, "fail", stats.cutOpen + " open cut path(s) — cut paths must be closed.",
                { fix: { action: "closeCutPaths" }, fixLabel: "Close cut paths" });
        }
        if (stats.cutFilled > 0) {
            asp_pfPush(out, summary, sheetNo, "warn", stats.cutFilled + " cut path(s) have a fill (should be stroke only).");
        }
        if (stats.cutCount > 0 && stats.cutNoOverprint > 0) {
            asp_pfPush(out, summary, sheetNo, "warn", "Cut stroke is not set to overprint.");
        }

        // --- Print quality ---
        if (stats.missingLink > 0) {
            asp_pfPush(out, summary, sheetNo, "fail", stats.missingLink + " missing / broken linked image(s).");
        }
        if (docCMYK && stats.rgb > 0) {
            asp_pfPush(out, summary, sheetNo, "warn", stats.rgb + " object(s) use RGB color (document is CMYK).");
        }
        if (stats.text > 0) {
            asp_pfPush(out, summary, sheetNo, "warn", stats.text + " live text object(s) — outline fonts before sending.");
        }
        if (stats.image > 0) {
            out.push({ sheet: sheetNo, level: "info", msg: stats.image + " raster/placed image(s) — verify resolution." });
        }

        if (out.length === startLen) {
            out.push({ sheet: sheetNo, level: "ok", msg: "No issues found." });
        }
    }

    asp_checkInkOrder(doc, stack, out);

    return summary;
}

// Report (informational, no enforcement) the bottom->top order of ink types
// found on each sheet: Color (printed CMYK/art), White, Clear, Cut. Order is
// the document stacking order (front-to-back walk, reversed). Lets the operator
// eyeball the ink stack-up without Vectra asserting a fixed convention.
function asp_specialSpotLabel(name) {
    var nn = asp_normName(name);
    var i;
    for (i = 0; i < ASP_SPECIAL_SPOTS.length; i += 1) {
        if (asp_normName(ASP_SPECIAL_SPOTS[i].name) === nn) { return ASP_SPECIAL_SPOTS[i].name; }
    }
    return null;
}

function asp_inkCategory(it) {
    try {
        if (it.stroked && it.strokeColor && it.strokeColor.typename === "SpotColor" &&
            asp_isCutSpotName(it.strokeColor.spot.name)) { return "Cut"; }
    } catch (e1) {}
    try {
        if (it.filled && it.fillColor) {
            var col = it.fillColor;
            if (col.typename === "SpotColor") {
                var nm = String(col.spot.name);
                var sp = asp_specialSpotLabel(nm);
                if (sp) { return sp; }
                if (asp_isCutSpotName(nm)) { return "Cut"; }
                return null; // material / other spot — not a printed ink
            }
            if (col.typename === "CMYKColor" || col.typename === "GrayColor" || col.typename === "RGBColor") {
                return "Color";
            }
        }
    } catch (e2) {}
    return null;
}

function asp_recordInkCat(it, cat, ctx) {
    if (!cat || ctx.seen[cat]) { return; }
    if (!asp_centerInRect(it, ctx.rect)) { return; }
    ctx.seen[cat] = true;
    ctx.order.push(cat);
}

function asp_walkInkItems(items, ctx) {
    var i;
    for (i = 0; i < items.length; i += 1) {
        var it = items[i];
        var tn = "";
        try { tn = it.typename; } catch (e) { continue; }
        if (tn === "GroupItem") { asp_walkInkItems(it.pageItems, ctx); }
        else if (tn === "RasterItem" || tn === "PlacedItem" || tn === "TextFrame") { asp_recordInkCat(it, "Color", ctx); }
        else { asp_recordInkCat(it, asp_inkCategory(it), ctx); }
    }
}

function asp_checkInkOrder(doc, stack, out) {
    var layers = stack.layers || [];
    var i;
    var l;
    for (i = 0; i < layers.length; i += 1) {
        var rect = asp_rectArrayFromObject(layers[i].bounds);
        if (!rect) { continue; }
        var ctx = { rect: rect, seen: {}, order: [] };
        for (l = 0; l < doc.layers.length; l += 1) {
            try { if (!doc.layers[l].visible) { continue; } } catch (eV) {}
            try { asp_walkInkItems(doc.layers[l].pageItems, ctx); } catch (eW) {}
        }
        ctx.order.reverse();
        if (ctx.order.length) {
            out.push({ sheet: i + 1, level: "info", msg: "Inks (bottom→top): " + ctx.order.join(" → ") });
        }
    }
}

function asp_pfPush(out, summary, sheet, level, msg, extra) {
    var item = { sheet: sheet, level: level, msg: msg };
    if (extra) {
        var key;
        for (key in extra) {
            if (extra.hasOwnProperty(key)) { item[key] = extra[key]; }
        }
    }
    out.push(item);
    if (level === "fail") { summary.errors += 1; }
    else if (level === "warn") { summary.warnings += 1; }
}

function asp_countCutSpots(doc) {
    var n = 0;
    var i;
    try {
        for (i = 0; i < doc.spots.length; i += 1) {
            if (asp_isCutSpotName(doc.spots[i].name)) { n += 1; }
        }
    } catch (e) {}
    return n;
}

// Lowercase, trim, and collapse internal whitespace runs to one space.
function asp_normName(s) {
    var t = String(s == null ? "" : s).toLowerCase();
    t = t.replace(/^\s+/, "").replace(/\s+$/, "");
    t = t.replace(/\s+/g, " ");
    return t;
}

// Levenshtein edit distance between two strings (ES3-safe, two-row).
function asp_levenshtein(a, b) {
    var m = a.length;
    var n = b.length;
    if (m === 0) { return n; }
    if (n === 0) { return m; }
    var prev = [];
    var cur = [];
    var i;
    var j;
    for (j = 0; j <= n; j += 1) { prev[j] = j; }
    for (i = 1; i <= m; i += 1) {
        cur[0] = i;
        for (j = 1; j <= n; j += 1) {
            var cost = (a.charAt(i - 1) === b.charAt(j - 1)) ? 0 : 1;
            var del = prev[j] + 1;
            var ins = cur[j - 1] + 1;
            var sub = prev[j - 1] + cost;
            var min = del < ins ? del : ins;
            if (sub < min) { min = sub; }
            cur[j] = min;
        }
        for (j = 0; j <= n; j += 1) { prev[j] = cur[j]; }
    }
    return prev[n];
}

// Read a spot swatch's CMYK build (0-100), or null if unreadable.
function asp_spotCmyk(spotObj) {
    try {
        var sc = spotObj.color;
        if (!sc) { return null; }
        if (sc.typename === "CMYKColor") { return { c: sc.cyan, m: sc.magenta, y: sc.yellow, k: sc.black }; }
        if (sc.typename === "GrayColor") { return { c: 0, m: 0, y: 0, k: sc.gray }; }
        if (sc.typename === "RGBColor") {
            var t = asp_rgbToCmyk(sc.red, sc.green, sc.blue);
            return { c: t[0], m: t[1], y: t[2], k: t[3] };
        }
    } catch (e) {}
    return null;
}

function asp_cmykStr(e) {
    return "C" + Math.round(e.c) + " M" + Math.round(e.m) + " Y" + Math.round(e.y) + " K" + Math.round(e.k);
}

// Two word tokens "match" if equal, within edit distance 1 (glossy~gloss), or
// (for tokens >= 4 chars) one contains the other (mirrorgold contains gold).
function asp_tokenMatch(a, b) {
    if (a === b) { return true; }
    if (asp_levenshtein(a, b) <= 1) { return true; }
    if (a.length >= 4 && b.length >= 4 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) { return true; }
    return false;
}

// Split a name into lowercase alphanumeric word tokens.
function asp_tokenize(name) {
    var t = asp_normName(name);
    var raw = t.split(/[^a-z0-9]+/);
    var out = [];
    var i;
    for (i = 0; i < raw.length; i += 1) { if (raw[i]) { out.push(raw[i]); } }
    return out;
}

// Infer which material a mis-named spot was meant to be, using (1) an exact-ish
// CMYK build match (strong), then (2) shared name words (fuzzy per token).
// Returns { name, reason } or null. Used when the spot name doesn't match or
// near-match any canonical name.
function asp_inferMaterial(name, cmyk) {
    var i;
    var m;
    // 1) CMYK build match.
    if (cmyk) {
        for (i = 0; i < ASP_MATERIAL_SPOTS.length; i += 1) {
            m = ASP_MATERIAL_SPOTS[i];
            if (m.c === undefined) { continue; }
            if (Math.abs(Math.round(cmyk.c) - m.c) <= ASP_CMYK_TOL &&
                Math.abs(Math.round(cmyk.m) - m.m) <= ASP_CMYK_TOL &&
                Math.abs(Math.round(cmyk.y) - m.y) <= ASP_CMYK_TOL &&
                Math.abs(Math.round(cmyk.k) - m.k) <= ASP_CMYK_TOL) {
                return { name: m.name, reason: "matching CMYK " + asp_cmykStr(cmyk) };
            }
        }
    }
    // 2) Shared words (a material token counts as matched if some spot token is
    // within edit distance 1 of it, so glossy~gloss). Score balances both names.
    var st = asp_tokenize(name);
    var bestName = null;
    var bestScore = 0;
    for (i = 0; i < ASP_MATERIAL_SPOTS.length; i += 1) {
        m = ASP_MATERIAL_SPOTS[i];
        var mt = asp_tokenize(m.name);
        if (!mt.length || !st.length) { continue; }
        var matched = 0;
        var a;
        var b;
        for (a = 0; a < mt.length; a += 1) {
            for (b = 0; b < st.length; b += 1) {
                if (asp_tokenMatch(mt[a], st[b])) { matched += 1; break; }
            }
        }
        var denom = Math.max(mt.length, st.length);
        var score = matched / denom;
        if (score > bestScore) { bestScore = score; bestName = m.name; }
    }
    if (bestName && bestScore >= 0.5) { return { name: bestName, reason: "similar name" }; }
    return null;
}

// Warn if artboards aren't all the same size (mismatched sizes mean the stacked
// layers won't register). Only meaningful for artboard-sourced stacks.
function asp_checkArtboardSizes(doc, stack, out, summary) {
    if (stack.source !== "artboards") { return; }
    var n = doc.artboards.length;
    if (n < 2) { return; }
    var r0 = doc.artboards[0].artboardRect;
    var w0 = Math.abs(r0[2] - r0[0]);
    var h0 = Math.abs(r0[1] - r0[3]);
    var tol = 0.5;
    var i;
    for (i = 1; i < n; i += 1) {
        var r = doc.artboards[i].artboardRect;
        var w = Math.abs(r[2] - r[0]);
        var h = Math.abs(r[1] - r[3]);
        if (Math.abs(w - w0) > tol || Math.abs(h - h0) > tol) {
            asp_pfPush(out, summary, i + 1, "warn",
                "Artboard " + (i + 1) + " is " + asp_fmtIn(w / 72) + " x " + asp_fmtIn(h / 72) +
                " in but artboard 1 is " + asp_fmtIn(w0 / 72) + " x " + asp_fmtIn(h0 / 72) +
                " in — layers won't register.");
        }
    }
}

// True if a path's fill/stroke (per `which`) targets the given spot. target is
// a spot name, or "@cut" for any cut-type spot (CutContour etc.).
function asp_pathTargets(p, which, target) {
    var col;
    try {
        if (which === "fill") {
            if (!p.filled) { return false; }
            col = p.fillColor;
        } else {
            if (!p.stroked) { return false; }
            col = p.strokeColor;
        }
        if (!col || col.typename !== "SpotColor") { return false; }
        var nm = String(col.spot.name);
        if (target === "@cut") { return asp_isCutSpotName(nm); }
        return nm === target;
    } catch (e) { return false; }
}

// Count paths that target a spot but don't overprint on that attribute.
function asp_countMissingOverprint(doc, target, which) {
    var n = 0;
    var i;
    var p;
    try {
        for (i = 0; i < doc.pathItems.length; i += 1) {
            p = doc.pathItems[i];
            if (!asp_pathTargets(p, which, target)) { continue; }
            try {
                if (which === "fill" && !p.fillOverprint) { n += 1; }
                else if (which === "stroke" && !p.strokeOverprint) { n += 1; }
            } catch (e) {}
        }
    } catch (e2) {}
    return n;
}

// Single-pass version: counts missing overprints for all special spots + cut
// paths in ONE loop over doc.pathItems instead of one pass per check.
function asp_countMissingOverprintAll(doc) {
    var specialNames = {};
    var i;
    for (i = 0; i < ASP_SPECIAL_SPOTS.length; i += 1) {
        specialNames[ASP_SPECIAL_SPOTS[i].name] = 0;
    }
    var cutMiss = 0;
    try {
        for (i = 0; i < doc.pathItems.length; i += 1) {
            var p = doc.pathItems[i];
            // Special spot fill check
            try {
                if (p.filled) {
                    var fc = p.fillColor;
                    if (fc && fc.typename === "SpotColor") {
                        var fn = String(fc.spot.name);
                        if (specialNames.hasOwnProperty(fn) && !p.fillOverprint) {
                            specialNames[fn] += 1;
                        }
                    }
                }
            } catch (e1) {}
            // Cut stroke check
            try {
                if (p.stroked) {
                    var sc = p.strokeColor;
                    if (sc && sc.typename === "SpotColor" && asp_isCutSpotName(String(sc.spot.name)) && !p.strokeOverprint) {
                        cutMiss += 1;
                    }
                }
            } catch (e2) {}
        }
    } catch (e3) {}
    return { special: specialNames, cut: cutMiss };
}

// Set overprint on every path targeting a spot (used by the "Set overprint" fix).
function asp_fixOverprint(target, which) {
    try {
        if (app.documents.length < 1) { return asp_reply({ ok: false, error: "No document open." }); }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var n = 0;
        var i;
        var p;
        for (i = 0; i < doc.pathItems.length; i += 1) {
            p = doc.pathItems[i];
            if (!asp_pathTargets(p, which, target)) { continue; }
            try {
                if (which === "fill") { p.fillOverprint = true; } else { p.strokeOverprint = true; }
                n += 1;
            } catch (e) {}
        }
        return asp_reply({ ok: true, count: n });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// Special inks (White/Clear fills) and cut paths (strokes) should overprint, or
// they knock out the layers beneath. Flag any that don't, each with a fix.
// Uses a single pass over doc.pathItems for all checks combined.
function asp_checkOverprints(doc, out, summary) {
    var counts = asp_countMissingOverprintAll(doc);
    var name;
    for (name in counts.special) {
        if (!counts.special.hasOwnProperty(name)) { continue; }
        var miss = counts.special[name];
        if (miss > 0) {
            asp_pfPush(out, summary, 0, "warn",
                miss + " '" + name + "' object(s) don't overprint — " + name + " will knock out layers beneath.",
                {
                    fix: { action: "setOverprint", target: name, which: "fill" },
                    fixLabel: "Set overprint",
                    locate: { kind: "spot", name: name }
                });
        }
    }
    if (counts.cut > 0) {
        asp_pfPush(out, summary, 0, "warn",
            counts.cut + " cut path(s) don't overprint (cut stroke should overprint).",
            {
                fix: { action: "setOverprint", target: "@cut", which: "stroke" },
                fixLabel: "Set overprint"
            });
    }
}

// Validate every spot color in the document's swatch palette against the
// canonical ASP_MATERIAL_SPOTS list. Wrong casing/spacing -> fail; close
// misspelling (edit distance <= 2) -> warn. For an exact name match, also
// verifies the swatch's CMYK build against the reference values -> warn on
// mismatch. Reports which materials are present. Cut-line spots and
// [Registration] are skipped (handled elsewhere).
function asp_checkMaterialSpots(doc, out, summary) {
    var present = [];
    var seen = {};
    var i;
    var j;
    var spots = [];

    try {
        for (i = 0; i < doc.spots.length; i += 1) {
            spots.push(doc.spots[i]);
        }
    } catch (e) {}

    for (i = 0; i < spots.length; i += 1) {
        var spotObj = spots[i];
        var s = String(spotObj.name);
        var sn = asp_normName(s);
        if (sn === "" || sn === "[registration]" || sn === "register") { continue; }
        if (asp_isCutSpotName(s)) { continue; }
        if (asp_isSpecialSpotName(s)) { continue; }

        // Exact match -> recognized material, record as present + check CMYK.
        var exact = null;
        for (j = 0; j < ASP_MATERIAL_SPOTS.length; j += 1) {
            if (ASP_MATERIAL_SPOTS[j].name === s) { exact = ASP_MATERIAL_SPOTS[j]; break; }
        }
        if (exact) {
            if (!seen[exact.name]) { seen[exact.name] = true; present.push(exact.name); }
            if (exact.c !== undefined) {
                var got = asp_spotCmyk(spotObj);
                if (got) {
                    var off = Math.abs(Math.round(got.c) - exact.c) > ASP_CMYK_TOL ||
                        Math.abs(Math.round(got.m) - exact.m) > ASP_CMYK_TOL ||
                        Math.abs(Math.round(got.y) - exact.y) > ASP_CMYK_TOL ||
                        Math.abs(Math.round(got.k) - exact.k) > ASP_CMYK_TOL;
                    if (off) {
                        asp_pfPush(out, summary, 0, "warn",
                            "Spot '" + exact.name + "' build is " + asp_cmykStr(got) +
                            " but expected " + asp_cmykStr(exact) + ".",
                            {
                                fix: { action: "setSpotCmyk", name: exact.name, c: exact.c, m: exact.m, y: exact.y, k: exact.k },
                                fixLabel: "Fix CMYK",
                                locate: { kind: "spot", name: exact.name }
                            });
                    }
                }
            }
            continue;
        }

        // Same name ignoring case/spacing -> wrong casing or spacing.
        var ci = null;
        for (j = 0; j < ASP_MATERIAL_SPOTS.length; j += 1) {
            if (asp_normName(ASP_MATERIAL_SPOTS[j].name) === sn) { ci = ASP_MATERIAL_SPOTS[j].name; break; }
        }
        if (ci) {
            asp_pfPush(out, summary, 0, "fail",
                "Spot color '" + s + "' must be named exactly '" + ci + "' (RasterLink matches names exactly).",
                {
                    fix: { action: "renameSpot", from: s, to: ci },
                    fixLabel: "Rename",
                    locate: { kind: "spot", name: s }
                });
            continue;
        }

        // Close edit distance -> likely a misspelling of a material name.
        var best = null;
        var bestD = 999;
        for (j = 0; j < ASP_MATERIAL_SPOTS.length; j += 1) {
            var d = asp_levenshtein(sn, asp_normName(ASP_MATERIAL_SPOTS[j].name));
            if (d < bestD) { bestD = d; best = ASP_MATERIAL_SPOTS[j].name; }
        }
        if (best && bestD > 0 && bestD <= 2) {
            asp_pfPush(out, summary, 0, "warn",
                "Spot color '" + s + "' looks like a misspelling of '" + best + "'.",
                {
                    fix: { action: "renameSpot", from: s, to: best },
                    fixLabel: "Rename to '" + best + "'",
                    locate: { kind: "spot", name: s }
                });
            continue;
        }

        // Different name entirely: infer the intended material from the CMYK
        // build and/or shared words (e.g. "glossy gold" -> "Mirror gold gloss").
        var inferred = asp_inferMaterial(s, asp_spotCmyk(spotObj));
        if (inferred) {
            asp_pfPush(out, summary, 0, "warn",
                "Spot '" + s + "' looks like '" + inferred.name + "' (" + inferred.reason + ") — rename?",
                {
                    fix: { action: "renameSpot", from: s, to: inferred.name },
                    fixLabel: "Rename to '" + inferred.name + "'",
                    locate: { kind: "spot", name: s }
                });
        }
        // Otherwise: an unrelated spot color, left alone.
    }

    if (present.length > 0) {
        out.push({ sheet: 0, level: "info", msg: "Material spots present: " + present.join(", ") + "." });
    }
}

function asp_preflightScan(doc, layerData, sourceMode, cutKey) {
    var acc = {
        cutKey: cutKey,
        cutCount: 0, cutOpen: 0, cutFilled: 0, cutNoOverprint: 0,
        rgb: 0, text: 0, image: 0, missingLink: 0
    };
    var i;
    if (sourceMode === "layers") {
        var srcLayer = doc.layers[Number(layerData.sourceRef) - 1];
        if (srcLayer) {
            for (i = 0; i < srcLayer.pageItems.length; i += 1) {
                asp_preflightAccum(srcLayer.pageItems[i], acc);
            }
        }
    } else {
        var sb = asp_sourceBoundsForLayer(doc, layerData, sourceMode);
        for (i = 0; i < doc.pageItems.length; i += 1) {
            var it = doc.pageItems[i];
            try {
                if (sb && !asp_boundsTouchRect(it.visibleBounds, sb)) { continue; }
            } catch (e) { continue; }
            asp_preflightAccum(it, acc);
        }
    }
    return acc;
}

function asp_preflightAccum(item, acc) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }
    try { if (item.layer && item.layer.name === ASP_PREVIEW_LAYER_NAME) { return; } } catch (le) {}
    try { if (item.hidden) { return; } } catch (he) {}

    var k;
    if (tn === "GroupItem") {
        try {
            for (k = 0; k < item.pageItems.length; k += 1) {
                asp_preflightAccum(item.pageItems[k], acc);
            }
        } catch (ge) {}
        return;
    }
    if (tn === "CompoundPathItem") {
        if (asp_itemIsCut(item, acc.cutKey)) {
            acc.cutCount += 1;
            var cf = false; try { cf = item.filled; } catch (e1) {}
            if (cf) { acc.cutFilled += 1; }
            var cop = false; try { cop = item.strokeOverprint; } catch (e2) {}
            if (!cop) { acc.cutNoOverprint += 1; }
            try {
                var anyOpen = false;
                for (k = 0; k < item.pathItems.length; k += 1) {
                    if (!item.pathItems[k].closed) { anyOpen = true; }
                }
                if (anyOpen) { acc.cutOpen += 1; }
            } catch (e3) {}
        }
        asp_preflightColorCheck(item, acc);
        return;
    }
    if (tn === "PathItem") {
        if (asp_itemIsCut(item, acc.cutKey)) {
            acc.cutCount += 1;
            var pf = false; try { pf = item.filled; } catch (e4) {}
            if (pf) { acc.cutFilled += 1; }
            var pop = false; try { pop = item.strokeOverprint; } catch (e5) {}
            if (!pop) { acc.cutNoOverprint += 1; }
            var closed = true; try { closed = item.closed; } catch (e6) {}
            if (!closed) { acc.cutOpen += 1; }
        }
        asp_preflightColorCheck(item, acc);
        return;
    }
    if (tn === "TextFrame") {
        acc.text += 1;
        return;
    }
    if (tn === "RasterItem") {
        acc.image += 1;
        return;
    }
    if (tn === "PlacedItem") {
        acc.image += 1;
        try {
            var f = item.file;
            if (!f || !f.exists) { acc.missingLink += 1; }
        } catch (e7) { acc.missingLink += 1; }
        return;
    }
}

function asp_preflightColorCheck(item, acc) {
    try { if (item.filled && item.fillColor && item.fillColor.typename === "RGBColor") { acc.rgb += 1; } } catch (e1) {}
    try { if (item.stroked && item.strokeColor && item.strokeColor.typename === "RGBColor") { acc.rgb += 1; } } catch (e2) {}
}

// Add an entry to the collected color sets if it isn't already present, putting
// it at the FRONT so the cut line lists first.
function asp_ensureColorPresent(entry, result) {
    if (!entry) { return; }
    if (entry.kind === "spot") {
        if (!result.spotKeys[entry.name]) {
            result.spotKeys[entry.name] = true;
            result.spots.unshift(entry);
        }
    } else {
        var key = Math.round(entry.c) + "-" + Math.round(entry.m) + "-" + Math.round(entry.y) + "-" + Math.round(entry.k);
        if (!result.procKeys[key]) {
            result.procKeys[key] = true;
            result.process.unshift(entry);
        }
    }
}

function asp_fmtIn(n) {
    return String(Math.round(n * 100) / 100);
}

function asp_cmykLabel(e) {
    return "C" + Math.round(e.c) + " M" + Math.round(e.m) + " Y" + Math.round(e.y) + " K" + Math.round(e.k);
}

// Build a renderable swatch color: the real spot for spots, else a CMYK color.
function asp_swatchColor(entry, isSpot) {
    if (isSpot && entry.spot) {
        try {
            var s = new SpotColor();
            s.spot = entry.spot;
            s.tint = 100;
            return s;
        } catch (e) {}
    }
    var c = new CMYKColor();
    c.cyan = entry.c;
    c.magenta = entry.m;
    c.yellow = entry.y;
    c.black = entry.k;
    return c;
}

// Walk a sheet's source artwork and collect unique spot + process colors.
function asp_collectSheetColors(doc, layerData, sourceMode) {
    var result = { spots: [], process: [], spotKeys: {}, procKeys: {} };
    var i;
    var srcLayer;

    if (sourceMode === "layers") {
        srcLayer = doc.layers[Number(layerData.sourceRef) - 1];
        if (srcLayer) {
            for (i = 0; i < srcLayer.pageItems.length; i += 1) {
                asp_collectColorsFromItem(srcLayer.pageItems[i], result);
            }
        }
    } else {
        var sb = asp_sourceBoundsForLayer(doc, layerData, sourceMode);
        for (i = 0; i < doc.pageItems.length; i += 1) {
            var it = doc.pageItems[i];
            try {
                if (sb && !asp_boundsTouchRect(it.visibleBounds, sb)) { continue; }
            } catch (e) { continue; }
            asp_collectColorsFromItem(it, result);
        }
    }

    return result;
}

function asp_collectColorsFromItem(item, result) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return; }

    try { if (item.layer && item.layer.name === ASP_PREVIEW_LAYER_NAME) { return; } } catch (le) {}
    try { if (item.hidden || item.guides) { return; } } catch (he) {}

    var k;
    if (tn === "GroupItem") {
        try {
            for (k = 0; k < item.pageItems.length; k += 1) {
                asp_collectColorsFromItem(item.pageItems[k], result);
            }
        } catch (ge) {}
        return;
    }
    if (tn === "CompoundPathItem") {
        try {
            for (k = 0; k < item.pathItems.length; k += 1) {
                asp_collectColorsFromItem(item.pathItems[k], result);
            }
        } catch (ce) {}
        return;
    }
    if (tn === "PathItem") {
        try { if (item.filled) { asp_addSwatchColor(item.fillColor, result); } } catch (e1) {}
        try { if (item.stroked) { asp_addSwatchColor(item.strokeColor, result); } } catch (e2) {}
        return;
    }
    if (tn === "TextFrame") {
        try { asp_addSwatchColor(item.textRange.characterAttributes.fillColor, result); } catch (te) {}
        return;
    }
    // RasterItem / PlacedItem / other: no spot/CMYK swatch to read.
}

function asp_addSwatchColor(color, result) {
    if (!color) { return; }
    var tn = "";
    try { tn = color.typename; } catch (e) { return; }

    if (tn === "SpotColor") {
        var name = "";
        var spotObj = null;
        var c = 0, m = 0, y = 0, k = 0;
        try { spotObj = color.spot; name = String(color.spot.name); } catch (e1) {}
        try {
            var sc = color.spot.color;
            if (sc && sc.typename === "CMYKColor") {
                c = sc.cyan; m = sc.magenta; y = sc.yellow; k = sc.black;
            } else if (sc && sc.typename === "RGBColor") {
                var cc = asp_rgbToCmyk(sc.red, sc.green, sc.blue);
                c = cc[0]; m = cc[1]; y = cc[2]; k = cc[3];
            }
        } catch (e2) {}
        if (!name) { name = "Spot"; }
        if (!result.spotKeys[name]) {
            result.spotKeys[name] = true;
            result.spots.push({ name: name, c: c, m: m, y: y, k: k, spot: spotObj });
        }
    } else if (tn === "CMYKColor") {
        asp_addProcessColor(color.cyan, color.magenta, color.yellow, color.black, result);
    } else if (tn === "GrayColor") {
        asp_addProcessColor(0, 0, 0, color.gray, result);
    } else if (tn === "RGBColor") {
        var conv = asp_rgbToCmyk(color.red, color.green, color.blue);
        asp_addProcessColor(conv[0], conv[1], conv[2], conv[3], result);
    }
    // GradientColor / PatternColor / NoColor: skip.
}

function asp_addProcessColor(c, m, y, k, result) {
    var key = Math.round(c) + "-" + Math.round(m) + "-" + Math.round(y) + "-" + Math.round(k);
    if (!result.procKeys[key]) {
        result.procKeys[key] = true;
        result.process.push({ c: c, m: m, y: y, k: k });
    }
}

function asp_rgbToCmyk(r, g, b) {
    var rr = r / 255, gg = g / 255, bb = b / 255;
    var k = 1 - Math.max(rr, gg, bb);
    if (k >= 1) { return [0, 0, 0, 100]; }
    var c = (1 - rr - k) / (1 - k);
    var m = (1 - gg - k) / (1 - k);
    var y = (1 - bb - k) / (1 - k);
    return [c * 100, m * 100, y * 100, k * 100];
}

function asp_poly(layer, points, fillColor, strokeColor, opacity) {
    var item = layer.pathItems.add();
    item.setEntirePath(points);
    item.closed = true;
    if (fillColor) {
        item.filled = true;
        item.fillColor = fillColor;
    } else {
        item.filled = false;
    }
    if (strokeColor) {
        item.stroked = true;
        item.strokeColor = strokeColor;
        item.strokeWidth = 0.25;
    } else {
        item.stroked = false;
    }
    item.opacity = opacity;
    return item;
}

function asp_rect(layer, left, top, width, height, fillColor, strokeColor, opacity) {
    var item = layer.pathItems.rectangle(top, left, width, height);
    item.filled = true;
    item.fillColor = fillColor;
    item.stroked = true;
    item.strokeColor = strokeColor;
    item.strokeWidth = 0.75;
    item.opacity = opacity;
    return item;
}

function asp_addText(layer, contents, left, top, size, color) {
    var text = layer.textFrames.add();
    text.contents = String(contents);
    text.left = left;
    text.top = top;
    text.textRange.characterAttributes.size = size;
    text.textRange.characterAttributes.fillColor = color;
    return text;
}

function asp_substrateColor(substrate) {
    if (substrate === "frosted") {
        return asp_rgb(190, 205, 206);
    }
    if (substrate === "white") {
        return asp_rgb(246, 246, 240);
    }
    if (substrate === "black") {
        return asp_rgb(31, 31, 33);
    }
    if (substrate === "mirror") {
        return asp_rgb(186, 190, 193);
    }
    return asp_rgb(178, 219, 229);
}

function asp_substrateOpacity(substrate) {
    if (substrate === "clear") {
        return 50;
    }
    if (substrate === "frosted") {
        return 64;
    }
    return 100;
}

function asp_darkenColor(color, factor) {
    return asp_rgb(
        Math.round(color.red * factor),
        Math.round(color.green * factor),
        Math.round(color.blue * factor)
    );
}

function asp_rgb(r, g, b) {
    var c = new RGBColor();
    c.red = r;
    c.green = g;
    c.blue = b;
    return c;
}

function asp_maxLayerValue(layers, field, fallback) {
    var max = 0;
    var i;

    for (i = 0; i < layers.length; i += 1) {
        if (Number(layers[i][field]) > max) {
            max = Number(layers[i][field]);
        }
    }

    return max > 0 ? max : fallback;
}

function asp_totalThickness(layers) {
    var total = 0;
    var i;

    for (i = 0; i < layers.length; i += 1) {
        total += Number(layers[i].thickness || 0.125);
    }

    return total;
}

function asp_fraction(value) {
    var n = Number(value);
    if (Math.abs(n - 0.0625) < 0.0001) { return "1/16 in"; }
    if (Math.abs(n - 0.125) < 0.0001) { return "1/8 in"; }
    if (Math.abs(n - 0.25) < 0.0001) { return "1/4 in"; }
    if (Math.abs(n - 0.5) < 0.0001) { return "1/2 in"; }
    return String(n) + " in";
}

function asp_previewExportFile(doc, stack) {
    var baseName = stack.docName || doc.name || "AcrylicStackPreview";
    baseName = baseName.replace(/\.[^\.]+$/, "");
    baseName = baseName.replace(/[^A-Za-z0-9_-]+/g, "_");
    return new File(Folder.desktop.fsName + "/" + baseName + "_AcrylicStackPreview.png");
}

function asp_scanArtboards(doc) {
    var out = [];
    var i;

    for (i = 0; i < doc.artboards.length; i += 1) {
        var artboard = doc.artboards[i];
        var rect = artboard.artboardRect;
        var name = artboard.name || ("Artboard " + String(i + 1));
        // Skip Vectra's own generated artboards (alignment overlay, old preview)
        // so they're never counted as production sheets.
        if (String(name).indexOf(ASP_OVERLAY_ARTBOARD_NAME) === 0 ||
            String(name).indexOf(ASP_PREVIEW_ARTBOARD_NAME) === 0) { continue; }
        var hints = asp_parseNameHints(name);

        out.push(asp_makeLayer({
            id: "artboard-" + String(i + 1),
            index: i,
            stackNumber: i + 1,
            name: name,
            sourceRef: String(i + 1),
            sourceType: "artboard",
            widthPt: Math.abs(rect[2] - rect[0]),
            heightPt: Math.abs(rect[1] - rect[3]),
            bounds: {
                left: rect[0],
                top: rect[1],
                right: rect[2],
                bottom: rect[3]
            },
            itemCount: 0,
            visible: true,
            locked: false,
            hints: hints
        }));
    }

    return out;
}

function asp_scanLayers(doc) {
    var out = [];
    var canvasRect = doc.artboards[0].artboardRect;
    var stackNumber = 0;
    var i;

    for (i = 0; i < doc.layers.length; i += 1) {
        var layer = doc.layers[i];
        var name = layer.name || ("Layer " + String(i + 1));
        var hints;

        // Skip the generated preview layer (so re-scan doesn't treat it as a
        // sheet) and skip top-level guide layers that are themselves a
        // cutline/outline (they define shape, they are not their own sheet).
        if (name === ASP_PREVIEW_LAYER_NAME || name === ASP_OVERLAY_LAYER_NAME ||
            name === "Register" || name === "White" || asp_isNamedSilhouette(name)) {
            continue;
        }

        hints = asp_parseNameHints(name);
        // 1-based position among kept sheets (bottom sheet = doc.layers order).
        // Used to match a numbered cutline (e.g. "cutline-2") to its sheet.
        stackNumber += 1;

        out.push(asp_makeLayer({
            id: "layer-" + String(i + 1),
            index: i,
            stackNumber: stackNumber,
            name: name,
            sourceRef: String(i + 1),
            sourceType: "layer",
            widthPt: Math.abs(canvasRect[2] - canvasRect[0]),
            heightPt: Math.abs(canvasRect[1] - canvasRect[3]),
            bounds: {
                left: canvasRect[0],
                top: canvasRect[1],
                right: canvasRect[2],
                bottom: canvasRect[3]
            },
            itemCount: layer.pageItems.length,
            visible: layer.visible,
            locked: layer.locked,
            hints: hints
        }));
    }

    return out;
}

function asp_makeLayer(data) {
    var hints = data.hints || {};
    var substrate = hints.substrate || "clear";

    return {
        id: data.id,
        index: data.index,
        stackNumber: data.stackNumber,
        name: data.name,
        sourceRef: data.sourceRef,
        sourceType: data.sourceType,
        widthPt: data.widthPt,
        heightPt: data.heightPt,
        bounds: data.bounds,
        itemCount: data.itemCount,
        visible: data.visible,
        locked: data.locked,
        thickness: hints.thickness || 0.125,
        substrate: substrate
    };
}

function asp_countPageItemsOnArtboard(doc, artboardIndex) {
    var rect = doc.artboards[artboardIndex].artboardRect;
    var count = 0;
    var i;

    for (i = 0; i < doc.pageItems.length; i += 1) {
        try {
            if (asp_boundsTouchRect(doc.pageItems[i].visibleBounds, rect)) {
                count += 1;
            }
        } catch (e) {}
    }

    return count;
}

function asp_boundsTouchRect(bounds, rect) {
    var left = bounds[0];
    var top = bounds[1];
    var right = bounds[2];
    var bottom = bounds[3];
    var rLeft = rect[0];
    var rTop = rect[1];
    var rRight = rect[2];
    var rBottom = rect[3];

    return !(right < rLeft || left > rRight || bottom > rTop || top < rBottom);
}

function asp_parseNameHints(name) {
    var text = String(name).toLowerCase();
    var out = {};

    if (text.indexOf("1/16") >= 0 || text.indexOf("0.0625") >= 0 || text.indexOf(".0625") >= 0) {
        out.thickness = 0.0625;
    } else if (text.indexOf("1/8") >= 0 || text.indexOf("0.125") >= 0 || text.indexOf(".125") >= 0) {
        out.thickness = 0.125;
    } else if (text.indexOf("1/4") >= 0 || text.indexOf("0.25") >= 0 || text.indexOf(".25") >= 0) {
        out.thickness = 0.25;
    } else if (text.indexOf("1/2") >= 0 || text.indexOf("0.5") >= 0 || text.indexOf(".5") >= 0) {
        out.thickness = 0.5;
    }

    if (text.indexOf("frost") >= 0) {
        out.substrate = "frosted";
    } else if (text.indexOf("white") >= 0) {
        out.substrate = "white";
    } else if (text.indexOf("black") >= 0) {
        out.substrate = "black";
    } else if (text.indexOf("mirror") >= 0 || text.indexOf("metal") >= 0) {
        out.substrate = "mirror";
    } else if (text.indexOf("clear") >= 0) {
        out.substrate = "clear";
    }

    return out;
}

function asp_nowStamp() {
    var d = new Date();
    return d.getFullYear() + "-" +
        asp_pad2(d.getMonth() + 1) + "-" +
        asp_pad2(d.getDate()) + " " +
        asp_pad2(d.getHours()) + ":" +
        asp_pad2(d.getMinutes()) + ":" +
        asp_pad2(d.getSeconds());
}

function asp_pad2(n) {
    return n < 10 ? "0" + String(n) : String(n);
}

function asp_jsonSafe(text) {
    return String(text).replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
}
