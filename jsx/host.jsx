// host.jsx - Illustrator-side ExtendScript.
// ExtendScript is ES3-era. Keep this file free of const/let/arrow functions.

var ASP_HOST_FILE = new File($.fileName);
var ASP_HOST_DIR = ASP_HOST_FILE.parent;
var ASP_PREVIEW_ARTBOARD_NAME = "JPlak Preview";
var ASP_PREVIEW_LAYER_NAME = "JPlak Preview";
var ASP_LEGACY_PREVIEW_NAME = "Vectra Preview";

function asp_isPreviewName(name) {
    var n = String(name || "");
    return n === ASP_PREVIEW_LAYER_NAME || n === ASP_LEGACY_PREVIEW_NAME;
}

function asp_isPreviewPrefix(name) {
    var n = String(name || "");
    return n.indexOf(ASP_PREVIEW_ARTBOARD_NAME) === 0 ||
        n.indexOf(ASP_LEGACY_PREVIEW_NAME) === 0;
}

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
        var artboardIndex = asp_findPreviewArtboardIndex(doc);
        var stack = JSON.parse(stackJson);

        if (artboardIndex < 0) {
            var renderResult = JSON.parse(asp_renderStack(stackJson));
            if (!renderResult.ok) {
                return asp_reply(renderResult);
            }
            artboardIndex = asp_findPreviewArtboardIndex(doc);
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

function asp_createProductionLayers() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();

        var doc = app.activeDocument;
        var cutLayer = asp_getLayerByName(doc, "CutContour");
        var whiteLayer = asp_getLayerByName(doc, "White");
        var created = 0;

        if (!cutLayer) {
            cutLayer = doc.layers.add();
            cutLayer.name = "CutContour";
            created += 1;
        }
        if (!whiteLayer) {
            whiteLayer = doc.layers.add();
            whiteLayer.name = "White";
            created += 1;
        }

        try { cutLayer.visible = true; cutLayer.locked = false; } catch (eCut) {}
        try { whiteLayer.visible = true; whiteLayer.locked = false; } catch (eWhite) {}
        try { cutLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eFront) {}
        try { whiteLayer.zOrder(ZOrderMethod.SENDTOBACK); } catch (eBack) {}
        try { doc.activeLayer = cutLayer; } catch (eActive) {}
        try { app.redraw(); } catch (eRedraw) {}

        return asp_reply({ ok: true, created: created });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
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

// Return generated separation artboards in physical print order. Empty passes
// do not exist, so the returned list is numbered consecutively L1-L4.
function asp_separationPasses(doc) {
    var defs = [
        { name: ASP_SEP_PREFIX + "White", label: "White", ink: "White ink underbase" },
        { name: ASP_SEP_PREFIX + "Clear base", label: "Clear base", ink: "Clear ink base" },
        { name: ASP_SEP_PREFIX + "Color", label: "Color", ink: "CMYK / Gold color" },
        { name: ASP_SEP_PREFIX + "Clear top", label: "Clear top", ink: "Clear ink top coat" }
    ];
    var out = [];
    var d;
    var i;
    for (d = 0; d < defs.length; d += 1) {
        for (i = 0; i < doc.artboards.length; i += 1) {
            if (String(doc.artboards[i].name) === defs[d].name) {
                out.push({
                    level: out.length + 1,
                    artboardIndex: i,
                    name: defs[d].name,
                    label: defs[d].label,
                    ink: defs[d].ink,
                    rect: doc.artboards[i].artboardRect.slice(0)
                });
                break;
            }
        }
    }
    return out;
}

function asp_sourceArtboardIndex(doc) {
    var i;
    for (i = 0; i < doc.artboards.length; i += 1) {
        var n = String(doc.artboards[i].name);
        if (n.indexOf(ASP_SEP_PREFIX) !== 0 &&
            n.indexOf(ASP_OVERLAY_ARTBOARD_NAME) !== 0 &&
            !asp_isPreviewPrefix(n)) {
            return i;
        }
    }
    return 0;
}

function asp_documentFolder(doc) {
    try {
        var f = doc.fullName;
        if (f && f.parent) { return f.parent; }
    } catch (e) {}
    return null;
}

function asp_itemOnTopLevel(item) {
    try {
        return item.parent && item.parent.typename === "Layer";
    } catch (e) {
        return false;
    }
}

function asp_itemExcludedFromOutput(item) {
    try {
        var ln = String(item.layer.name);
        if (asp_isPreviewName(ln) || ln === ASP_OVERLAY_LAYER_NAME) { return true; }
    } catch (e1) {}
    return false;
}

// Copy top-level artwork intersecting one source artboard into another document,
// then fit it proportionally into targetRect. Clipboard copy preserves complex
// Illustrator appearance better than recursively rebuilding page items.
function asp_copyArtboardArtwork(sourceDoc, sourceRect, targetDoc, targetLayer, targetRect, sourceLayerName, materialStyle) {
    var selected = 0;
    var i;
    try {
        sourceDoc.activate();
        sourceDoc.selection = null;
        var items = sourceDoc.pageItems;
        if (sourceLayerName) {
            var sourceLayer = asp_getLayerByName(sourceDoc, sourceLayerName);
            if (sourceLayer) { items = sourceLayer.pageItems; }
        }
        for (i = 0; i < items.length; i += 1) {
            var it = items[i];
            if (!asp_itemOnTopLevel(it) || asp_itemExcludedFromOutput(it)) { continue; }
            try {
                if (it.hidden || it.locked || !asp_boundsTouchRect(it.visibleBounds, sourceRect)) { continue; }
                it.selected = true;
                selected += 1;
            } catch (eS) {}
        }
        if (selected === 0) { return 0; }

        app.executeMenuCommand("copy");
        sourceDoc.selection = null;
        targetDoc.activate();
        try { targetDoc.activeLayer = targetLayer; } catch (eAL) {}
        app.executeMenuCommand("pasteInPlace");
        if (!targetDoc.selection || targetDoc.selection.length === 0) { return 0; }

        var group = null;
        try {
            app.executeMenuCommand("group");
            group = targetDoc.selection[0];
        } catch (eG) {
            group = targetDoc.selection[0];
        }
        if (!group) { return 0; }

        var b = group.visibleBounds;
        var gw = Math.max(0.01, Math.abs(b[2] - b[0]));
        var gh = Math.max(0.01, Math.abs(b[1] - b[3]));
        var tw = Math.abs(targetRect[2] - targetRect[0]);
        var th = Math.abs(targetRect[1] - targetRect[3]);
        var scale = Math.min(tw / gw, th / gh) * 100;
        try { group.resize(scale, scale, true, true, true, true, 100, Transformation.CENTER); }
        catch (eR) { try { group.resize(scale, scale); } catch (eR2) {} }

        b = group.visibleBounds;
        var cx = (b[0] + b[2]) / 2;
        var cy = (b[1] + b[3]) / 2;
        var tx = (targetRect[0] + targetRect[2]) / 2;
        var ty = (targetRect[1] + targetRect[3]) / 2;
        try { group.translate(tx - cx, ty - cy); } catch (eT) {}
        if (materialStyle) {
            try { asp_reportStyleMaterialArtwork(group, materialStyle, targetRect); } catch (eStyle) {}
        }
        targetDoc.selection = null;
        return selected;
    } catch (e) {
        try { sourceDoc.selection = null; } catch (e2) {}
        return 0;
    }
}

function asp_exportArtboardAsPdf(sourceDoc, pass, dest) {
    var temp = null;
    try {
        var r = pass.rect;
        var w = Math.abs(r[2] - r[0]);
        var h = Math.abs(r[1] - r[3]);
        temp = app.documents.add(DocumentColorSpace.CMYK, w, h);
        temp.artboards[0].name = "L" + pass.level + " - " + pass.label;
        var targetRect = temp.artboards[0].artboardRect;
        var layer = temp.layers[0];
        layer.name = "L" + pass.level + " - " + pass.label;
        var copied = asp_copyArtboardArtwork(sourceDoc, r, temp, layer, targetRect, pass.name);
        if (copied === 0) { throw new Error("No artwork found on " + pass.name + "."); }

        temp.activate();
        var opts = new PDFSaveOptions();
        try { opts.viewAfterSaving = false; } catch (eV) {}
        temp.saveAs(dest, opts);
        temp.close(SaveOptions.DONOTSAVECHANGES);
        sourceDoc.activate();
        return copied;
    } catch (e) {
        try { if (temp) { temp.close(SaveOptions.DONOTSAVECHANGES); } } catch (eC) {}
        try { sourceDoc.activate(); } catch (eA) {}
        throw e;
    }
}

// Export each actual generated separation artboard as its own pass PDF:
// <base>~_L1.pdf through <base>~_L4.pdf as needed.
function asp_createLayerFiles(baseName) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        var folderObj = asp_documentFolder(doc);
        if (!folderObj) { return asp_reply({ ok: false, error: "Save or open the artwork from disk before exporting pass files." }); }
        var passes = asp_separationPasses(doc);
        if (passes.length === 0) {
            return asp_reply({ ok: false, error: "No generated Sep artboards found. Run 'Separate into print layers' first." });
        }

        var safeBase = asp_sanitizeFilename(baseName || "");
        if (!safeBase) { safeBase = String(doc.name).replace(/\.[^.]+$/, ""); }

        var created = [];
        var i;
        for (i = 0; i < passes.length; i += 1) {
            var dest = new File(folderObj.fsName + "/" + safeBase + "~_L" + (i + 1) + ".pdf");
            asp_exportArtboardAsPdf(doc, passes[i], dest);
            created.push({ file: dest.name, level: i + 1, pass: passes[i].label });
        }
        // Do not leave an obsolete higher-numbered pass beside a newly
        // exported shorter stack.
        for (i = passes.length + 1; i <= 4; i += 1) {
            var stale = new File(folderObj.fsName + "/" + safeBase + "~_L" + i + ".pdf");
            try { if (stale.exists) { stale.remove(); } } catch (eStale) {}
        }
        return asp_reply({ ok: true, created: created, folder: folderObj.fsName });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_reportLeafColorEntry(item) {
    var tn = "";
    try { tn = item.typename; } catch (e) { return null; }
    if (tn === "CompoundPathItem") {
        try { return item.pathItems.length ? asp_reportLeafColorEntry(item.pathItems[0]) : null; } catch (eC) { return null; }
    }
    if (tn === "TextFrame") {
        try {
            var tc = item.textRange.characterAttributes.fillColor;
            if (!asp_isNoColor(tc)) { return asp_colorEntry(tc); }
        } catch (eT) {}
        try {
            var ts = item.textRange.characterAttributes.strokeColor;
            if (!asp_isNoColor(ts)) { return asp_colorEntry(ts); }
        } catch (eTS) {}
        return null;
    }
    try { if (item.filled && !asp_isNoColor(item.fillColor)) { return asp_colorEntry(item.fillColor); } } catch (eF) {}
    try { if (item.stroked && !asp_isNoColor(item.strokeColor)) { return asp_colorEntry(item.strokeColor); } } catch (eS) {}
    return null;
}

function asp_reportLegendBadge(name) {
    var n = asp_normName(name);
    if (n.indexOf("mirror gold") !== -1 && n.indexOf("gloss") !== -1) { return "MGG"; }
    if (n.indexOf("mirror gold") !== -1) { return "MGM"; }
    if (n.indexOf("mirror silver") !== -1 && n.indexOf("gloss") !== -1) { return "MSG"; }
    if (n.indexOf("mirror silver") !== -1) { return "MSM"; }
    if (n === "acrylic gold") { return "AG"; }
    if (n === "black gloss") { return "BG"; }
    if (n === "black matt") { return "BM"; }
    if (n.indexOf("white") !== -1) { return "W"; }
    if (n.indexOf("clear") !== -1 || n === "gloss") { return "CL"; }
    return "4C";
}

function asp_reportLegendEntry(name, entry, detail) {
    entry = entry || { kind: "process", c: 0, m: 0, y: 0, k: 0 };
    return {
        name: name,
        detail: detail || (entry.kind === "spot" ? "Spot" : asp_cmykLabel(entry)),
        badge: asp_reportLegendBadge(name),
        c: Number(entry.c || 0),
        m: Number(entry.m || 0),
        y: Number(entry.y || 0),
        k: Number(entry.k || 0),
        locators: [],
        locatorKeys: {}
    };
}

function asp_reportItemPrints(item, ignoredLayer) {
    var node = item;
    while (node) {
        if (ignoredLayer && node === ignoredLayer) { break; }
        try { if (node.hidden === true) { return false; } } catch (eH) {}
        try { if (node.opacity !== undefined && Number(node.opacity) <= 0) { return false; } } catch (eO) {}
        try {
            if (node.typename === "Layer" && node.visible === false) { return false; }
        } catch (eV) {}
        try { node = node.parent; } catch (eP) { break; }
        try { if (node && node.typename === "Document") { break; } } catch (eD) {}
    }
    return true;
}

function asp_reportLocatorForItem(item, sourceRect) {
    var b;
    try { b = item.visibleBounds; } catch (e) { return null; }
    var width = Math.max(0.01, Math.abs(sourceRect[2] - sourceRect[0]));
    var height = Math.max(0.01, Math.abs(sourceRect[1] - sourceRect[3]));
    var left = Math.max(0, Math.min(1, (b[0] - sourceRect[0]) / width));
    var right = Math.max(0, Math.min(1, (b[2] - sourceRect[0]) / width));
    var top = Math.max(0, Math.min(1, (sourceRect[1] - b[1]) / height));
    var bottom = Math.max(0, Math.min(1, (sourceRect[1] - b[3]) / height));
    if (right <= left || bottom <= top) { return null; }
    return { left: left, top: top, right: right, bottom: bottom };
}

function asp_reportAddLocator(swatch, item, sourceRect) {
    if (!swatch || !item) { return; }
    var locator = asp_reportLocatorForItem(item, sourceRect);
    if (!locator) { return; }
    var key = Math.round(locator.left * 1000) + ":" + Math.round(locator.top * 1000) + ":" +
        Math.round(locator.right * 1000) + ":" + Math.round(locator.bottom * 1000);
    if (swatch.locatorKeys[key]) { return; }
    swatch.locatorKeys[key] = true;
    swatch.locators.push(locator);
}

function asp_reportColorSwatch(passData, name, entry) {
    var isSpot = entry && entry.kind === "spot";
    var key = isSpot ? ("spot:" + asp_normName(name)) : "process:4c";
    if (passData.swatchKeys[key] !== undefined) {
        return passData.swatches[passData.swatchKeys[key]];
    }
    var displayName = isSpot ? name : "CMYK artwork";
    var displayEntry = isSpot ? entry : { kind: "process", c: 65, m: 45, y: 35, k: 10 };
    var swatch = asp_reportLegendEntry(displayName, displayEntry,
        isSpot ? "Used spot color" : "All process-color artwork");
    passData.swatchKeys[key] = passData.swatches.length;
    passData.swatches.push(swatch);
    return swatch;
}

function asp_reportAddPassTag(passData, name, entry, item, sourceRect) {
    var key = asp_normName(name);
    if (key && !passData.tagKeys[key]) {
        passData.tagKeys[key] = true;
        passData.tags.push(name);
    }
    if (passData.label === "Color") {
        asp_reportAddLocator(asp_reportColorSwatch(passData, name, entry), item, sourceRect);
    } else if (passData.swatches.length > 0) {
        asp_reportAddLocator(passData.swatches[0], item, sourceRect);
    }
}

function asp_reportPassData(doc, sourceRect, passes) {
    var data = [];
    var byLabel = {};
    var i;
    for (i = 0; i < passes.length; i += 1) {
        var row = {
            label: passes[i].label,
            tags: [],
            tagKeys: {},
            swatchKeys: {},
            swatches: []
        };
        if (passes[i].label === "White") {
            row.swatches.push(asp_reportLegendEntry("White ink",
                { kind: "spot", c: 10, m: 0, y: 0, k: 0 }, "White spot"));
        } else if (passes[i].label === "Clear base" || passes[i].label === "Clear top") {
            row.swatches.push(asp_reportLegendEntry("Clear ink",
                { kind: "spot", c: 0, m: 0, y: 0, k: 20 }, "Clear spot"));
        }
        data.push(row);
        byLabel[row.label] = row;
    }

    for (i = 0; i < passes.length; i += 1) {
        var pass = passes[i];
        var passRow = byLabel[pass.label];
        var passLayer = asp_getLayerByName(doc, pass.name);
        if (!passRow || !passLayer) { continue; }
        var leaves = [];
        var j;
        try {
            for (j = 0; j < passLayer.pageItems.length; j += 1) {
                var rootItem = passLayer.pageItems[j];
                if (!asp_itemOnTopLevel(rootItem)) { continue; }
                try {
                    if (!asp_boundsTouchRect(rootItem.visibleBounds, pass.rect)) { continue; }
                } catch (eB) { continue; }
                asp_collectLeaves(rootItem, leaves);
            }
        } catch (eL) {}

        for (j = 0; j < leaves.length; j += 1) {
            var item = leaves[j];
            if (!asp_reportItemPrints(item, passLayer) || !asp_centerInRect(item, pass.rect) ||
                asp_itemIsCut(item)) { continue; }
            if (pass.label !== "Color") {
                if (passRow.swatches.length > 0) {
                    asp_reportAddLocator(passRow.swatches[0], item, pass.rect);
                }
                continue;
            }

            var rawName = asp_leafSpotName(item);
            var entry = asp_reportLeafColorEntry(item);
            var displayName = rawName;
            if (!displayName && entry) {
                displayName = entry.kind === "spot" ? entry.name : "CMYK artwork";
            }
            if (!displayName) { displayName = "CMYK artwork"; }
            asp_reportAddPassTag(passRow, displayName, entry, item, pass.rect);
        }
    }

    for (i = 0; i < data.length; i += 1) {
        delete data[i].tagKeys;
        delete data[i].swatchKeys;
        var swatchIndex;
        for (swatchIndex = 0; swatchIndex < data[i].swatches.length; swatchIndex += 1) {
            delete data[i].swatches[swatchIndex].locatorKeys;
        }
    }
    return data;
}

function asp_reportFindPassData(passData, label) {
    var i;
    for (i = 0; i < passData.length; i += 1) {
        if (passData[i].label === label) { return passData[i]; }
    }
    return { label: label, tags: [], swatches: [] };
}

function asp_promptMimakiJob() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        var doc = app.activeDocument;
        var passes = asp_separationPasses(doc);
        if (passes.length === 0) {
            return asp_reply({ ok: false, error: "No generated Sep artboards found. Run 'Separate into print layers' first." });
        }
        var base = String(doc.name).replace(/\.[^.]+$/, "");
        var sourceIndex = asp_sourceArtboardIndex(doc);
        var sourceRect = doc.artboards[sourceIndex].artboardRect.slice(0);
        var detected = asp_reportPassData(doc, sourceRect, passes);
        var dlg = new Window("dialog", "Mimaki Job Report");
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 8;
        dlg.margins = [14, 14, 14, 38];
        dlg.preferredSize.width = 680;

        var intro = dlg.add("statictext", undefined,
            "Enter the job details, optional supplied render, and the material/setup information for each generated pass.",
            { multiline: true });
        intro.preferredSize.width = 640;

        var navigation = dlg.add("group");
        navigation.orientation = "row";
        navigation.alignChildren = ["left", "center"];
        navigation.spacing = 4;
        var jobNav = navigation.add("button", undefined, "Job");
        jobNav.preferredSize = [52, 24];
        var componentNav = navigation.add("group");
        componentNav.orientation = "row";
        componentNav.spacing = 3;
        var navDivider = navigation.add("statictext", undefined, "|");
        navDivider.preferredSize.width = 8;
        var passNav = navigation.add("group");
        passNav.orientation = "row";
        passNav.spacing = 3;

        var contentDeck = dlg.add("group");
        contentDeck.orientation = "stack";
        contentDeck.alignChildren = ["fill", "fill"];
        contentDeck.preferredSize = [650, 378];
        var pageEntries = [];

        function showReportPage(entry) {
            var pageIndex;
            for (pageIndex = 0; pageIndex < pageEntries.length; pageIndex += 1) {
                pageEntries[pageIndex].page.visible = pageEntries[pageIndex] === entry;
                pageEntries[pageIndex].button.enabled = pageEntries[pageIndex] !== entry;
            }
            dlg.layout.layout(true);
        }

        function registerReportPage(page, button, helpTip) {
            var entry = { page: page, button: button };
            page.visible = false;
            button.helpTip = helpTip || button.text;
            button.onClick = function () { showReportPage(entry); };
            pageEntries.push(entry);
            return entry;
        }

        var jobTab = contentDeck.add("panel", undefined, "");
        jobTab.orientation = "column";
        jobTab.alignChildren = ["fill", "top"];
        jobTab.spacing = 4;
        jobTab.margins = 10;
        var jobPage = registerReportPage(jobTab, jobNav, "Job details and finished render");

        function addField(parent, label, value, width) {
            var row = parent.add("group");
            row.orientation = "row";
            row.alignChildren = ["left", "center"];
            var lab = row.add("statictext", undefined, label);
            lab.preferredSize.width = 130;
            var field = row.add("edittext", undefined, value || "");
            field.preferredSize.width = width || 440;
            return field;
        }

        function addChoiceField(parent, label, choices, defaultValue) {
            var row = parent.add("group");
            row.orientation = "row";
            row.alignChildren = ["left", "center"];
            var lab = row.add("statictext", undefined, label);
            lab.preferredSize.width = 130;
            var menu = row.add("dropdownlist", undefined, choices);
            menu.preferredSize.width = 245;
            var custom = row.add("edittext", undefined, "");
            custom.preferredSize.width = 190;
            custom.enabled = false;
            custom.helpTip = "Select Other / custom to enter a value.";
            var found = false;
            var choiceIndex;
            for (choiceIndex = 0; choiceIndex < choices.length; choiceIndex += 1) {
                if (choices[choiceIndex] === defaultValue) {
                    menu.selection = choiceIndex;
                    found = true;
                    break;
                }
            }
            if (!found) {
                menu.selection = choices.length - 1;
                custom.text = defaultValue || "";
                custom.enabled = true;
            }
            menu.onChange = function () {
                var isCustom = menu.selection && menu.selection.index === choices.length - 1;
                custom.enabled = isCustom;
                if (isCustom) { custom.active = true; }
            };
            return { menu: menu, custom: custom, choices: choices };
        }

        function choiceValue(field) {
            if (!field || !field.menu.selection) { return ""; }
            if (field.menu.selection.index === field.choices.length - 1) {
                return field.custom.text;
            }
            return field.menu.selection.text;
        }

        var thicknessChoices = [
            "1/32 in",
            "1/16 in",
            "1/8 in",
            "3/16 in",
            "1/4 in",
            "3/8 in",
            "1/2 in",
            "3/4 in",
            "1 in",
            "Other / custom"
        ];
        var acrylicColorChoices = [
            "Clear",
            "White",
            "Black",
            "Frosted clear",
            "Gray / smoke",
            "Red",
            "Blue",
            "Green",
            "Yellow",
            "Orange",
            "Mirror",
            "Other / custom"
        ];
        var jobNumber = addField(jobTab, "Job number", base);
        var customer = addField(jobTab, "Customer", "");
        var quantity = addField(jobTab, "Quantity", "1");

        var mirrorRow = jobTab.add("group");
        mirrorRow.orientation = "row";
        var mirrorLabel = mirrorRow.add("statictext", undefined, "Print side");
        mirrorLabel.preferredSize.width = 130;
        var mirror = mirrorRow.add("dropdownlist", undefined, [
            "Mirrored / second surface",
            "Not mirrored / first surface",
            "Confirm at RIP"
        ]);
        mirror.selection = 0;
        mirror.preferredSize.width = 440;

        var renderPath = addField(jobTab, "Supplied render", "");
        renderPath.enabled = false;
        var browseRow = jobTab.add("group");
        browseRow.orientation = "row";
        browseRow.add("statictext", undefined, "").preferredSize.width = 130;
        var browse = browseRow.add("button", undefined, "Choose PDF / image...");
        var clearRender = browseRow.add("button", undefined, "Clear");
        browse.onClick = function () {
            var chosen = File.openDialog("Choose supplied render (PDF, JPG, PNG, TIFF, PSD, or AI)", function (f) {
                return f instanceof Folder || /\.(pdf|jpe?g|png|tiff?|psd|ai)$/i.test(f.name);
            }, false);
            if (chosen) { renderPath.text = chosen.fsName; }
        };
        clearRender.onClick = function () { renderPath.text = ""; };

        var componentFields = [];
        var addComponentRow = jobTab.add("group");
        addComponentRow.orientation = "row";
        addComponentRow.add("statictext", undefined, "").preferredSize.width = 130;
        var addComponent = addComponentRow.add("button", undefined, "Add physical component");
        addComponentRow.add("statictext", undefined, "Stack order is back to front");

        function renumberComponentTabs() {
            var c;
            for (c = 0; c < componentFields.length; c += 1) {
                componentFields[c].navButton.text = "P" + (c + 1);
                componentFields[c].navButton.helpTip = "P" + (c + 1) + " " +
                    (componentFields[c].name.text || "Physical component");
            }
        }

        function addPhysicalComponent(includeAllPasses) {
            var componentNo = componentFields.length + 1;
            var tab = contentDeck.add("panel", undefined, "");
            tab.orientation = "column";
            tab.alignChildren = ["fill", "top"];
            tab.spacing = 4;
            tab.margins = 10;
            var componentNavButton = componentNav.add("button", undefined, "P" + componentNo);
            componentNavButton.preferredSize = [46, 24];
            var componentPage = registerReportPage(tab, componentNavButton,
                "P" + componentNo + " physical component");

            var status = tab.add("statictext", undefined,
                "One real physical piece. Select its print recipe below, or leave every pass unchecked for cut only.");
            status.preferredSize.width = 590;
            var order = addField(tab, "Stack order", String(componentNo));
            var name = addField(tab, "Component name",
                includeAllPasses ? "Printed face" : "Physical component " + componentNo);
            name.onChanging = renumberComponentTabs;
            var material = addField(tab, "Material", includeAllPasses ? "Clear acrylic" : "Acrylic");
            var thickness = addChoiceField(tab, "Thickness", thicknessChoices, "1/8 in");
            var acrylicColor = addChoiceField(tab, "Acrylic color", acrylicColorChoices, "Clear");
            var quantityField = addField(tab, "Quantity", "1");
            var visualPath = addField(tab, "Component visual", "");
            visualPath.enabled = false;
            var visualRow = tab.add("group");
            visualRow.orientation = "row";
            visualRow.add("statictext", undefined, "").preferredSize.width = 130;
            var chooseVisual = visualRow.add("button", undefined, "Choose PDF / image...");
            var clearVisual = visualRow.add("button", undefined, "Clear");
            chooseVisual.onClick = function () {
                var chosen = File.openDialog("Choose physical component visual (PDF, JPG, PNG, TIFF, PSD, or AI)", function (f) {
                    return f instanceof Folder || /\.(pdf|jpe?g|png|tiff?|psd|ai)$/i.test(f.name);
                }, false);
                if (chosen) { visualPath.text = chosen.fsName; }
            };
            clearVisual.onClick = function () { visualPath.text = ""; };

            var recipeRow = tab.add("group");
            recipeRow.orientation = "row";
            recipeRow.alignChildren = ["left", "center"];
            var recipeLabel = recipeRow.add("statictext", undefined, "Print recipe");
            recipeLabel.preferredSize.width = 130;
            var passChecks = [];
            var recipeIndex;
            for (recipeIndex = 0; recipeIndex < passes.length; recipeIndex += 1) {
                var check = recipeRow.add("checkbox", undefined,
                    "L" + (recipeIndex + 1) + " " + passes[recipeIndex].label);
                check.value = includeAllPasses ? true : false;
                passChecks.push(check);
            }

            tab.add("statictext", undefined, "Assembly / component notes");
            var componentNotes = tab.add("edittext", undefined, "", { multiline: true, scrolling: true });
            componentNotes.preferredSize = [575, 32];
            var componentButtons = tab.add("group");
            componentButtons.orientation = "row";
            componentButtons.alignment = "left";
            var addAnother = componentButtons.add("button", undefined, "Add another physical component");
            var remove = componentButtons.add("button", undefined, "Remove this component");

            var entry = {
                tab: tab,
                pageEntry: componentPage,
                navButton: componentNavButton,
                order: order,
                name: name,
                material: material,
                thickness: thickness,
                acrylicColor: acrylicColor,
                quantity: quantityField,
                visualPath: visualPath,
                passChecks: passChecks,
                notes: componentNotes
            };
            componentFields.push(entry);
            addAnother.onClick = function () { addPhysicalComponent(false); };
            remove.onClick = function () {
                var c;
                for (c = 0; c < componentFields.length; c += 1) {
                    if (componentFields[c] === entry) {
                        componentFields.splice(c, 1);
                        break;
                    }
                }
                contentDeck.remove(tab);
                componentNav.remove(componentNavButton);
                for (c = pageEntries.length - 1; c >= 0; c -= 1) {
                    if (pageEntries[c] === componentPage) {
                        pageEntries.splice(c, 1);
                        break;
                    }
                }
                renumberComponentTabs();
                showReportPage(jobPage);
            };
            renumberComponentTabs();
            showReportPage(componentPage);
        }
        addComponent.onClick = function () { addPhysicalComponent(false); };
        addPhysicalComponent(true);

        jobTab.add("statictext", undefined, "Job / operator notes");
        var notes = jobTab.add("edittext", undefined, "", { multiline: true, scrolling: true });
        notes.preferredSize = [575, 60];

        var passFields = [];
        var i;
        for (i = 0; i < passes.length; i += 1) {
            var pass = passes[i];
            var passInfo = asp_reportFindPassData(detected, pass.label);
            var tab = contentDeck.add("panel", undefined, "");
            tab.orientation = "column";
            tab.alignChildren = ["fill", "top"];
            tab.spacing = 4;
            tab.margins = 10;
            var passNavButton = passNav.add("button", undefined,
                "L" + (i + 1) + " " + pass.label);
            passNavButton.preferredSize.height = 24;
            passNavButton.helpTip = "Mimaki print pass L" + (i + 1) + ": " + pass.label;
            var passPage = registerReportPage(tab, passNavButton, passNavButton.helpTip);

            var detectedText = passInfo.tags.length ? passInfo.tags.join(", ") : "No source material tags detected";
            var detectedLabel = tab.add("statictext", undefined, "Detected source tags: " + detectedText, { multiline: true });
            detectedLabel.preferredSize = [590, 42];

            var componentHint = tab.add("statictext", undefined,
                "Physical material is defined once on the P component tab that owns this pass.");
            componentHint.preferredSize.width = 590;
            var preset = addField(tab, "RasterLink preset", "");
            var quality = addField(tab, "Quality / passes", "");
            var density = addField(tab, "Ink density", "100%");
            var colorNotes = addField(tab, "Color / finish notes", "");
            tab.add("statictext", undefined, "Pass-specific operator notes");
            var passNotes = tab.add("edittext", undefined, "", { multiline: true, scrolling: true });
            passNotes.preferredSize = [575, 60];

            passFields.push({
                label: pass.label,
                preset: preset,
                quality: quality,
                density: density,
                colorNotes: colorNotes,
                notes: passNotes,
                pageEntry: passPage
            });
        }
        showReportPage(jobPage);

        var buttons = dlg.add("group");
        buttons.alignment = "right";
        buttons.minimumSize.height = 30;
        buttons.add("button", undefined, "Cancel", { name: "cancel" });
        buttons.add("button", undefined, "Generate Report", { name: "ok" });

        if (dlg.show() !== 1) {
            return asp_reply({ ok: false, cancelled: true });
        }

        var details = [];
        for (i = 0; i < passFields.length; i += 1) {
            details.push({
                label: passFields[i].label,
                rasterLinkPreset: passFields[i].preset.text,
                printQuality: passFields[i].quality.text,
                density: passFields[i].density.text,
                colorNotes: passFields[i].colorNotes.text,
                notes: passFields[i].notes.text
            });
        }
        var physicalComponents = [];
        for (i = 0; i < componentFields.length; i += 1) {
            var selectedPasses = [];
            var passIndex;
            for (passIndex = 0; passIndex < componentFields[i].passChecks.length; passIndex += 1) {
                if (componentFields[i].passChecks[passIndex].value) {
                    selectedPasses.push(passes[passIndex].label);
                }
            }
            physicalComponents.push({
                order: Number(componentFields[i].order.text) || (i + 1),
                name: componentFields[i].name.text,
                material: componentFields[i].material.text,
                thickness: choiceValue(componentFields[i].thickness),
                acrylicColor: choiceValue(componentFields[i].acrylicColor),
                quantity: componentFields[i].quantity.text,
                visualPath: componentFields[i].visualPath.text,
                printPasses: selectedPasses,
                notes: componentFields[i].notes.text
            });
        }

        return asp_reply({
            ok: true,
            job: {
                jobNumber: jobNumber.text,
                customer: customer.text,
                quantity: quantity.text,
                printSide: mirror.selection ? mirror.selection.text : "Confirm at RIP",
                renderPath: renderPath.text,
                notes: notes.text,
                physicalComponents: physicalComponents,
                passDetails: details
            }
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_reportPageRect(doc, index) {
    var w = 792;
    var h = 612;
    var gap = 36;
    var left = index * (w + gap);
    var rect = [left, h, left + w, 0];
    if (index === 0) {
        doc.artboards[0].artboardRect = rect;
    } else {
        doc.artboards.add(rect);
    }
    doc.artboards[index].name = "Report page " + (index + 1);
    return rect;
}

function asp_reportText(layer, text, x, y, size, color) {
    return asp_addText(layer, text, x, y, size, color || asp_rgb(35, 39, 46));
}

function asp_reportWrapped(layer, text, x, y, size, color, maxChars, leading, maxLines) {
    var words = String(text || "").replace(/\r/g, " ").replace(/\n/g, " \n ").split(/\s+/);
    var lines = [];
    var line = "";
    var i;
    for (i = 0; i < words.length; i += 1) {
        if (words[i] === "\n") {
            if (line) { lines.push(line); line = ""; }
            continue;
        }
        var next = line ? (line + " " + words[i]) : words[i];
        if (next.length > maxChars && line) {
            lines.push(line);
            line = words[i];
        } else {
            line = next;
        }
    }
    if (line) { lines.push(line); }
    if (maxLines && lines.length > maxLines) {
        lines = lines.slice(0, maxLines);
        lines[maxLines - 1] = lines[maxLines - 1].replace(/[. ]+$/, "") + "...";
    }
    for (i = 0; i < lines.length; i += 1) {
        asp_reportText(layer, lines[i], x, y - i * leading, size, color);
    }
    return y - lines.length * leading;
}

function asp_reportCheckbox(layer, label, x, y) {
    var stroke = asp_rgb(75, 82, 92);
    asp_rect(layer, x, y, 11, 11, asp_rgb(255, 255, 255), stroke, 100);
    asp_reportText(layer, label, x + 18, y - 1, 9, asp_rgb(55, 61, 70));
}

function asp_reportHeader(layer, pageRect, title, subtitle, pageNo, pageCount) {
    var x = pageRect[0];
    asp_rect(layer, x, pageRect[1], 792, 52, asp_rgb(29, 34, 43), asp_rgb(29, 34, 43), 100);
    asp_reportText(layer, title, x + 34, pageRect[1] - 18, 20, asp_rgb(255, 255, 255));
    asp_reportText(layer, subtitle, x + 34, pageRect[1] - 40, 9, asp_rgb(192, 201, 214));
    asp_reportText(layer, "JPlak  |  Page " + pageNo + " of " + pageCount,
        x + 650, pageRect[1] - 34, 8, asp_rgb(192, 201, 214));
}

function asp_reportCard(layer, left, top, width, height, fill, stroke) {
    return asp_rect(layer, left, top, width, height, fill || asp_rgb(248, 249, 251),
        stroke || asp_rgb(215, 219, 226), 100);
}

function asp_reportPassAccent(label) {
    if (label === "White") { return asp_rgb(125, 198, 226); }
    if (label === "Clear base" || label === "Clear top") { return asp_rgb(155, 164, 178); }
    return asp_rgb(197, 148, 53);
}

function asp_reportPassInstruction(label) {
    if (label === "White") {
        return "Print the White spot plate as the underbase for CMYK, acrylic-gold, black, and white-design areas.";
    }
    if (label === "Clear base") {
        return "Print Clear beneath mirror-gold, mirror-silver, and clear-tagged areas before the color pass.";
    }
    if (label === "Color") {
        return "Print the CMYK artwork plus the Gold spot and Acrylic Gold process tint. Verify mirrored orientation before output.";
    }
    return "Print the Clear top coat only over artwork tagged Gloss. Confirm the clear density and curing settings.";
}

function asp_reportSourceColors(doc, sourceRect) {
    var result = { spots: [], process: [], spotKeys: {}, procKeys: {} };
    var i;
    var j;
    for (i = 0; i < doc.layers.length; i += 1) {
        var layer = doc.layers[i];
        var ln = String(layer.name);
        if (ln.indexOf(ASP_SEP_PREFIX) === 0 || ln === "Register" ||
            asp_isPreviewName(ln) || ln === ASP_OVERLAY_LAYER_NAME) { continue; }
        try { if (!layer.visible) { continue; } } catch (eV) {}
        for (j = 0; j < layer.pageItems.length; j += 1) {
            var item = layer.pageItems[j];
            if (!asp_itemOnTopLevel(item)) { continue; }
            if (asp_isGeneratedOrRegistrationItem(item)) { continue; }
            try { if (!asp_boundsTouchRect(item.visibleBounds, sourceRect)) { continue; } } catch (eB) { continue; }
            asp_collectColorsFromItem(item, result);
        }
    }
    return result;
}

function asp_reportMaterialLine(colors) {
    var names = [];
    var i;
    for (i = 0; i < colors.spots.length; i += 1) {
        var n = String(colors.spots[i].name);
        if (asp_isCutSpotName(n) || n === "Register" || n === "[Registration]") { continue; }
        names.push(n);
    }
    if (colors.process.length) { names.push("CMYK artwork"); }
    return names.length ? names.join(", ") : "No named material swatches detected";
}

function asp_reportDetailRows(layer, left, top, rows, labelWidth, lineGap) {
    var i;
    for (i = 0; i < rows.length; i += 1) {
        asp_reportText(layer, rows[i][0], left, top - i * lineGap, 7, asp_rgb(105, 112, 123));
        asp_reportText(layer, rows[i][1] || "-", left + labelWidth, top - i * lineGap, 8, asp_rgb(35, 39, 46));
    }
}

function asp_reportGlossOverlay(layer, targetRect) {
    var l = targetRect[0], t = targetRect[1], r = targetRect[2], b = targetRect[3];
    var h = Math.abs(t - b);
    asp_poly(layer, [
        [l + 8, t - h * 0.12],
        [r - 8, t - h * 0.28],
        [r - 8, t - h * 0.38],
        [l + 8, t - h * 0.22]
    ], asp_rgb(255, 255, 255), null, 18);
}

function asp_reportPassDetail(job, label) {
    var details = job.passDetails || [];
    var i;
    for (i = 0; i < details.length; i += 1) {
        if (String(details[i].label) === label) { return details[i]; }
    }
    return {
        label: label,
        material: "",
        thickness: "",
        acrylicColor: "",
        rasterLinkPreset: "",
        printQuality: "",
        density: "",
        colorNotes: "",
        notes: ""
    };
}

function asp_reportArrayContains(values, target) {
    var i;
    for (i = 0; i < values.length; i += 1) {
        if (String(values[i]) === String(target)) { return true; }
    }
    return false;
}

function asp_reportPhysicalComponents(job, passes) {
    var components = [];
    var supplied = job.physicalComponents || [];
    var i;
    var p;
    if (supplied.length > 0) {
        for (i = 0; i < supplied.length; i += 1) {
            components.push({
                order: Number(supplied[i].order) || (i + 1),
                name: supplied[i].name || ("Physical component " + (i + 1)),
                material: supplied[i].material || "Acrylic",
                thickness: supplied[i].thickness || "",
                acrylicColor: supplied[i].acrylicColor || "Clear",
                quantity: supplied[i].quantity || "1",
                visualPath: supplied[i].visualPath || "",
                printPasses: supplied[i].printPasses || [],
                notes: supplied[i].notes || ""
            });
        }
    } else {
        // Backward compatibility for v0.38 and earlier reports.
        var legacyCuts = job.cutOnlyLayers || [];
        var legacyBack = [];
        var legacyFront = [];
        for (i = 0; i < legacyCuts.length; i += 1) {
            var legacy = {
                order: i + 1,
                name: legacyCuts[i].name || ("Cut-only layer " + (i + 1)),
                material: legacyCuts[i].material || "Acrylic",
                thickness: legacyCuts[i].thickness || "",
                acrylicColor: legacyCuts[i].acrylicColor || "Clear",
                quantity: legacyCuts[i].quantity || "1",
                visualPath: legacyCuts[i].visualPath || "",
                printPasses: [],
                notes: legacyCuts[i].notes || ""
            };
            if (Number(legacyCuts[i].afterPass || 0) > 0) { legacyFront.push(legacy); }
            else { legacyBack.push(legacy); }
        }
        for (i = 0; i < legacyBack.length; i += 1) { components.push(legacyBack[i]); }
        var allPasses = [];
        for (p = 0; p < passes.length; p += 1) { allPasses.push(passes[p].label); }
        var firstDetail = asp_reportPassDetail(job, passes[0].label);
        components.push({
            order: components.length + 1,
            name: "Printed face",
            material: firstDetail.material || "Clear acrylic",
            thickness: firstDetail.thickness || "1/8 in",
            acrylicColor: firstDetail.acrylicColor || "Clear",
            quantity: job.quantity || "1",
            visualPath: "",
            printPasses: allPasses,
            notes: ""
        });
        for (i = 0; i < legacyFront.length; i += 1) {
            legacyFront[i].order = components.length + 1;
            components.push(legacyFront[i]);
        }
    }
    components.sort(function (a, b) {
        return Number(a.order || 0) - Number(b.order || 0);
    });
    for (i = 0; i < components.length; i += 1) {
        components[i].displayNumber = i + 1;
    }
    return components;
}

function asp_reportComponentPasses(component, passes) {
    var result = [];
    var selected = component.printPasses || [];
    var i;
    for (i = 0; i < passes.length; i += 1) {
        if (asp_reportArrayContains(selected, passes[i].label)) {
            result.push({ pass: passes[i], passIndex: i });
        }
    }
    return result;
}

function asp_reportPassKeysText(passData) {
    var swatches = passData.swatches || [];
    var parts = [];
    var max = Math.min(swatches.length, 3);
    var i;
    for (i = 0; i < max; i += 1) {
        parts.push(String(swatches[i].badge || "") + " " + String(swatches[i].name || ""));
    }
    if (swatches.length > max) { parts.push("+" + (swatches.length - max) + " more"); }
    return parts.length ? parts.join(" | ") : "No ink key detected";
}

function asp_reportCmykRgb(entry) {
    var c = Math.max(0, Math.min(100, Number(entry.c || 0))) / 100;
    var m = Math.max(0, Math.min(100, Number(entry.m || 0))) / 100;
    var y = Math.max(0, Math.min(100, Number(entry.y || 0))) / 100;
    var k = Math.max(0, Math.min(100, Number(entry.k || 0))) / 100;
    return asp_rgb(
        Math.round(255 * (1 - c) * (1 - k)),
        Math.round(255 * (1 - m) * (1 - k)),
        Math.round(255 * (1 - y) * (1 - k))
    );
}

function asp_reportSwatchChip(layer, swatch, left, top, width) {
    var border = asp_rgb(115, 121, 130);
    var fill = asp_reportCmykRgb(swatch);
    var badge = String(swatch.badge || "");
    var n = asp_normName(swatch.name);
    if (badge === "CL") {
        asp_rect(layer, left, top, 22, 22, asp_rgb(226, 229, 233), border, 100);
        asp_rect(layer, left, top, 11, 11, asp_rgb(255, 255, 255), asp_rgb(255, 255, 255), 100);
        asp_rect(layer, left + 11, top - 11, 11, 11, asp_rgb(255, 255, 255), asp_rgb(255, 255, 255), 100);
    } else {
        asp_rect(layer, left, top, 22, 22, fill, border, 100);
    }
    if (n.indexOf("mirror") !== -1) {
        asp_poly(layer, [
            [left + 2, top - 3],
            [left + 20, top - 10],
            [left + 20, top - 15],
            [left + 2, top - 8]
        ], asp_rgb(255, 255, 255), null, 42);
    }
    var textColor = Number(swatch.k || 0) > 45 ? asp_rgb(255, 255, 255) : asp_rgb(35, 39, 46);
    asp_reportText(layer, badge, left + 3, top - 7, badge.length > 2 ? 5 : 6, textColor);
    asp_reportWrapped(layer, swatch.name, left + 28, top - 2, 7, asp_rgb(35, 39, 46),
        Math.max(12, Math.floor((width - 30) / 4.2)), 8, 2);
}

function asp_reportPassSwatches(layer, passData, left, top, width, maxItems) {
    var swatches = passData.swatches || [];
    var max = Math.min(swatches.length, maxItems || 6);
    var colWidth = width / 2;
    var i;
    for (i = 0; i < max; i += 1) {
        var col = i % 2;
        var row = Math.floor(i / 2);
        asp_reportSwatchChip(layer, swatches[i], left + col * colWidth, top - row * 27, colWidth - 4);
    }
    if (swatches.length > max) {
        asp_reportText(layer, "+" + (swatches.length - max) + " more detected",
            left + colWidth, top - 2 * 27 - 20, 7, asp_rgb(100, 108, 120));
    }
}

function asp_reportLocatorColor(index) {
    var colors = [
        asp_rgb(31, 119, 180),
        asp_rgb(214, 39, 40),
        asp_rgb(44, 160, 44),
        asp_rgb(255, 127, 14),
        asp_rgb(148, 103, 189),
        asp_rgb(23, 190, 207),
        asp_rgb(227, 119, 194),
        asp_rgb(127, 127, 127)
    ];
    return colors[index % colors.length];
}

function asp_reportOutlineRect(layer, left, top, width, height, color, strokeWidth) {
    var item = layer.pathItems.rectangle(top, left, width, height);
    item.filled = false;
    item.stroked = true;
    item.strokeColor = color;
    item.strokeWidth = strokeWidth || 0.75;
    return item;
}

function asp_reportSmallSwatch(layer, swatch, left, top, size) {
    var border = asp_rgb(105, 111, 120);
    var badge = String(swatch.badge || "");
    var n = asp_normName(swatch.name);
    if (badge === "CL") {
        asp_rect(layer, left, top, size, size, asp_rgb(225, 229, 233), border, 100);
        asp_rect(layer, left, top, size / 2, size / 2,
            asp_rgb(255, 255, 255), asp_rgb(255, 255, 255), 100);
        asp_rect(layer, left + size / 2, top - size / 2, size / 2, size / 2,
            asp_rgb(255, 255, 255), asp_rgb(255, 255, 255), 100);
    } else if (badge === "4C") {
        var half = size / 2;
        asp_rect(layer, left, top, half, half, asp_rgb(0, 174, 239), border, 100);
        asp_rect(layer, left + half, top, half, half, asp_rgb(236, 0, 140), border, 100);
        asp_rect(layer, left, top - half, half, half, asp_rgb(255, 242, 0), border, 100);
        asp_rect(layer, left + half, top - half, half, half, asp_rgb(35, 31, 32), border, 100);
    } else {
        asp_rect(layer, left, top, size, size, asp_reportCmykRgb(swatch), border, 100);
    }
    if (n.indexOf("mirror") !== -1) {
        asp_poly(layer, [
            [left + 1, top - 2],
            [left + size - 1, top - size * 0.42],
            [left + size - 1, top - size * 0.68],
            [left + 1, top - size * 0.34]
        ], asp_rgb(255, 255, 255), null, 48);
    }
}

function asp_reportCompactUsedSwatches(layer, passData, left, top, width, height, dark) {
    var swatches = passData.swatches || [];
    if (swatches.length === 0) {
        asp_reportText(layer, "No used swatches", left, top - 4, 5, asp_rgb(125, 131, 140));
        return;
    }
    var columns = swatches.length > 4 ? 2 : 1;
    var rows = Math.ceil(swatches.length / columns);
    var rowH = Math.max(9, Math.min(12, height / Math.max(1, rows)));
    var colW = width / columns;
    var i;
    for (i = 0; i < swatches.length; i += 1) {
        var col = columns === 1 ? 0 : Math.floor(i / rows);
        var row = columns === 1 ? i : (i % rows);
        var x = left + col * colW;
        var y = top - row * rowH;
        var mapColor = asp_reportLocatorColor(i);
        asp_rect(layer, x, y, 9, 9, mapColor, mapColor, 100);
        asp_reportText(layer, String(i + 1), x + 2.2, y - 1.4, 5,
            i === 3 ? asp_rgb(35, 39, 46) : asp_rgb(255, 255, 255));
        asp_reportSmallSwatch(layer, swatches[i], x + 12, y, 9);
        var label = String(swatches[i].badge || "") + " " + String(swatches[i].name || "");
        asp_reportText(layer, label, x + 24, y - 1, columns === 1 ? 5.5 : 5, dark);
    }
}

function asp_reportUsedSwatchesList(layer, passData, left, top, width, height, dark, muted) {
    var swatches = passData.swatches || [];
    if (swatches.length === 0) {
        asp_reportText(layer, "No used swatches detected", left, top - 4, 7, muted);
        return;
    }
    var columns = swatches.length > 5 ? 2 : 1;
    var rows = Math.ceil(swatches.length / columns);
    var rowH = Math.max(15, Math.min(19, height / Math.max(1, rows)));
    var colW = width / columns;
    var i;
    for (i = 0; i < swatches.length; i += 1) {
        var col = columns === 1 ? 0 : Math.floor(i / rows);
        var row = columns === 1 ? i : (i % rows);
        var x = left + col * colW;
        var y = top - row * rowH;
        var mapColor = asp_reportLocatorColor(i);
        asp_rect(layer, x, y, 13, 13, mapColor, mapColor, 100);
        asp_reportText(layer, String(i + 1), x + 3.2, y - 2, 7,
            i === 3 ? asp_rgb(35, 39, 46) : asp_rgb(255, 255, 255));
        asp_reportSmallSwatch(layer, swatches[i], x + 17, y, 13);
        var label = String(swatches[i].badge || "") + " " + String(swatches[i].name || "");
        asp_reportWrapped(layer, label, x + 35, y - 1, columns === 1 ? 7 : 6.2,
            dark, Math.max(15, Math.floor((colW - 38) / 3.8)), 8, 2);
    }
}

function asp_reportDrawObjectMap(reportDoc, layer, passData, sourceRect, targetRect,
    border, muted, previewPath) {
    var left = targetRect[0];
    var top = targetRect[1];
    var right = targetRect[2];
    var bottom = targetRect[3];
    var width = Math.abs(right - left);
    var height = Math.abs(top - bottom);
    asp_rect(layer, left, top, width, height, asp_rgb(255, 255, 255), border, 100);
    asp_reportPlaceFile(reportDoc, layer, previewPath || "", targetRect);

    var sourceW = Math.max(0.01, Math.abs(sourceRect[2] - sourceRect[0]));
    var sourceH = Math.max(0.01, Math.abs(sourceRect[1] - sourceRect[3]));
    var innerW = Math.max(1, width - 8);
    var innerH = Math.max(1, height - 8);
    var scale = Math.min(innerW / sourceW, innerH / sourceH);
    var artW = sourceW * scale;
    var artH = sourceH * scale;
    var artLeft = left + (width - artW) / 2;
    var artTop = top - (height - artH) / 2;
    asp_reportOutlineRect(layer, artLeft, artTop, artW, artH, asp_rgb(185, 191, 200), 0.5);

    var swatches = passData.swatches || [];
    var i;
    var j;
    for (i = 0; i < swatches.length; i += 1) {
        var color = asp_reportLocatorColor(i);
        var locators = swatches[i].locators || [];
        var union = null;
        for (j = 0; j < locators.length; j += 1) {
            var loc = locators[j];
            var x = artLeft + loc.left * artW;
            var y = artTop - loc.top * artH;
            var w = Math.max(1.5, (loc.right - loc.left) * artW);
            var h = Math.max(1.5, (loc.bottom - loc.top) * artH);
            asp_reportOutlineRect(layer, x, y, w, h, color, 0.8);
            if (!union) {
                union = { left: x, top: y, right: x + w, bottom: y - h };
            } else {
                if (x < union.left) { union.left = x; }
                if (y > union.top) { union.top = y; }
                if (x + w > union.right) { union.right = x + w; }
                if (y - h < union.bottom) { union.bottom = y - h; }
            }
        }
        if (union) {
            var badgeX = Math.max(left + 1, Math.min(right - 9, union.left));
            var badgeY = Math.min(top - 1, Math.max(bottom + 9, union.top));
            asp_rect(layer, badgeX, badgeY, 8, 8, color, color, 100);
            asp_reportText(layer, String(i + 1), badgeX + 2, badgeY - 1.2, 4.5,
                i === 3 ? asp_rgb(35, 39, 46) : asp_rgb(255, 255, 255));
        }
    }
    if (swatches.length === 0) {
        asp_reportText(layer, "-", left + width / 2 - 2, top - height / 2 + 2, 6, muted);
    }
}

function asp_reportExportPassPreview(sourceDoc, pass, suffix) {
    var passLayer = null;
    var wasVisible = true;
    var wasLocked = false;
    try {
        sourceDoc.activate();
        sourceDoc.artboards.setActiveArtboardIndex(pass.artboardIndex);
        passLayer = asp_getLayerByName(sourceDoc, pass.name);
        if (passLayer) {
            try { wasVisible = passLayer.visible; } catch (eV) {}
            try { wasLocked = passLayer.locked; } catch (eL) {}
            try { passLayer.visible = true; } catch (eShow) {}
            try { passLayer.locked = false; } catch (eUnlock) {}
        }
        var file = new File(Folder.temp.fsName + "/jplak-report-pass-" +
            (new Date().getTime()) + "-" + suffix + ".png");
        var options = new ExportOptionsPNG24();
        options.artBoardClipping = true;
        options.antiAliasing = true;
        options.transparency = true;
        options.horizontalScale = 60;
        options.verticalScale = 60;
        sourceDoc.exportFile(file, ExportType.PNG24, options);
        if (passLayer) {
            try { passLayer.visible = wasVisible; } catch (eRestoreV) {}
            try { passLayer.locked = wasLocked; } catch (eRestoreL) {}
        }
        return file.exists ? file : null;
    } catch (e) {
        if (passLayer) {
            try { passLayer.visible = wasVisible; } catch (eRestoreV2) {}
            try { passLayer.locked = wasLocked; } catch (eRestoreL2) {}
        }
        return null;
    }
}

function asp_reportMaterialStyle(colorName) {
    var n = asp_normName(colorName || "clear");
    var style = {
        fill: asp_rgb(222, 235, 241),
        stroke: asp_rgb(55, 67, 76),
        background: asp_rgb(238, 246, 249),
        opacity: 58,
        clear: true,
        mirror: false
    };
    if (n.indexOf("frost") !== -1) {
        style.fill = asp_rgb(222, 229, 233);
        style.background = asp_rgb(242, 245, 247);
        style.opacity = 82;
        style.clear = true;
    } else if (n.indexOf("black") !== -1) {
        style.fill = asp_rgb(38, 41, 47);
        style.stroke = asp_rgb(238, 241, 245);
        style.background = asp_rgb(58, 62, 70);
        style.opacity = 100;
        style.clear = false;
    } else if (n.indexOf("white") !== -1) {
        style.fill = asp_rgb(252, 252, 250);
        style.stroke = asp_rgb(82, 89, 98);
        style.background = asp_rgb(225, 229, 234);
        style.opacity = 100;
        style.clear = false;
    } else if (n.indexOf("gray") !== -1 || n.indexOf("grey") !== -1 || n.indexOf("smoke") !== -1) {
        style.fill = asp_rgb(92, 101, 111);
        style.stroke = asp_rgb(238, 241, 245);
        style.background = asp_rgb(173, 181, 190);
        style.opacity = 82;
        style.clear = false;
    } else if (n.indexOf("mirror") !== -1 || n.indexOf("silver") !== -1) {
        style.fill = asp_rgb(191, 198, 207);
        style.stroke = asp_rgb(67, 74, 84);
        style.background = asp_rgb(217, 222, 229);
        style.opacity = 100;
        style.clear = false;
        style.mirror = true;
    } else if (n.indexOf("red") !== -1) {
        style.fill = asp_rgb(178, 45, 50);
        style.stroke = asp_rgb(83, 22, 26);
        style.background = asp_rgb(225, 146, 150);
        style.opacity = 92;
        style.clear = false;
    } else if (n.indexOf("blue") !== -1) {
        style.fill = asp_rgb(45, 102, 178);
        style.stroke = asp_rgb(24, 55, 98);
        style.background = asp_rgb(151, 184, 226);
        style.opacity = 92;
        style.clear = false;
    } else if (n.indexOf("green") !== -1) {
        style.fill = asp_rgb(48, 137, 89);
        style.stroke = asp_rgb(22, 76, 47);
        style.background = asp_rgb(155, 207, 177);
        style.opacity = 92;
        style.clear = false;
    } else if (n.indexOf("yellow") !== -1) {
        style.fill = asp_rgb(235, 198, 47);
        style.stroke = asp_rgb(108, 88, 14);
        style.background = asp_rgb(248, 226, 139);
        style.opacity = 94;
        style.clear = false;
    } else if (n.indexOf("orange") !== -1) {
        style.fill = asp_rgb(224, 126, 39);
        style.stroke = asp_rgb(105, 56, 13);
        style.background = asp_rgb(242, 184, 127);
        style.opacity = 94;
        style.clear = false;
    } else if (n.indexOf("gold") !== -1) {
        style.fill = asp_rgb(198, 156, 43);
        style.stroke = asp_rgb(92, 69, 13);
        style.background = asp_rgb(231, 207, 132);
        style.opacity = 100;
        style.clear = false;
        style.mirror = n.indexOf("mirror") !== -1;
    } else if (n.indexOf("purple") !== -1 || n.indexOf("violet") !== -1) {
        style.fill = asp_rgb(117, 72, 154);
        style.stroke = asp_rgb(57, 32, 79);
        style.background = asp_rgb(191, 162, 213);
        style.opacity = 92;
        style.clear = false;
    }
    return style;
}

function asp_reportMaterialBackdrop(layer, targetRect, style, border) {
    var left = targetRect[0];
    var top = targetRect[1];
    var width = Math.abs(targetRect[2] - targetRect[0]);
    var height = Math.abs(targetRect[1] - targetRect[3]);
    asp_rect(layer, left, top, width, height, style.background, border, 100);
    if (style.clear) {
        var cell = 7;
        var col;
        var row;
        for (row = 0; row * cell < height; row += 1) {
            for (col = 0; col * cell < width; col += 1) {
                if ((row + col) % 2 === 0) {
                    asp_rect(layer, left + col * cell, top - row * cell,
                        Math.min(cell, width - col * cell), Math.min(cell, height - row * cell),
                        asp_rgb(207, 219, 225), asp_rgb(207, 219, 225), 100);
                }
            }
        }
    }
    if (style.mirror) {
        asp_poly(layer, [
            [left + 3, top - height * 0.20],
            [left + width - 3, top - height * 0.38],
            [left + width - 3, top - height * 0.53],
            [left + 3, top - height * 0.35]
        ], asp_rgb(255, 255, 255), null, 52);
    }
}

function asp_reportStyleMaterialArtwork(item, style, targetRect) {
    var tn = "";
    try { tn = item.typename; } catch (eType) { return; }
    if (tn === "GroupItem") {
        var g;
        try {
            for (g = 0; g < item.pageItems.length; g += 1) {
                asp_reportStyleMaterialArtwork(item.pageItems[g], style, targetRect);
            }
        } catch (eGroup) {}
        return;
    }
    if (tn === "CompoundPathItem") {
        var cp;
        try {
            for (cp = 0; cp < item.pathItems.length; cp += 1) {
                asp_reportStyleMaterialArtwork(item.pathItems[cp], style, targetRect);
            }
        } catch (eCompound) {}
        return;
    }
    if (tn === "PathItem") {
        try { if (item.clipping) { return; } } catch (eClip) {}
        var b = null;
        try { b = item.visibleBounds; } catch (eBounds) {}
        if (b) {
            var targetW = Math.abs(targetRect[2] - targetRect[0]);
            var targetH = Math.abs(targetRect[1] - targetRect[3]);
            var itemW = Math.abs(b[2] - b[0]);
            var itemH = Math.abs(b[1] - b[3]);
            if (itemW > targetW * 0.92 && itemH > targetH * 0.92) {
                try { item.opacity = 0; } catch (eBg) {}
                return;
            }
        }
        var closed = false;
        try { closed = item.closed; } catch (eClosed) {}
        if (closed) {
            try { item.filled = true; item.fillColor = style.fill; } catch (eFill) {}
        }
        try {
            item.stroked = true;
            item.strokeColor = style.stroke;
            item.strokeWidth = 0.55;
        } catch (eStroke) {}
        try { item.opacity = style.opacity; } catch (eOpacity) {}
        return;
    }
    if (tn === "PlacedItem" || tn === "RasterItem") {
        try { item.blendingMode = BlendModes.MULTIPLY; } catch (eBlend) {}
        try { item.opacity = style.clear ? 88 : 100; } catch (eRasterOpacity) {}
    }
}

function asp_reportCutOnlyCard(doc, layer, item, cutNumber, pageLeft, top, cardH, dark, muted, border) {
    var left = pageLeft + 32;
    var cardW = 728;
    asp_reportCard(layer, left, top, cardW, cardH, asp_rgb(248, 249, 251), border);
    asp_rect(layer, left, top, 7, cardH, asp_rgb(76, 82, 92), asp_rgb(76, 82, 92), 100);

    var visualW = cardH >= 44 ? 58 : 36;
    var visualTarget = [left + 14, top - 6, left + 14 + visualW, top - cardH + 6];
    var materialStyle = asp_reportMaterialStyle(item.acrylicColor || "");
    asp_reportMaterialBackdrop(layer, visualTarget, materialStyle, border);
    if (!asp_reportPlaceFile(doc, layer, item.visualPath || "", visualTarget, materialStyle)) {
        asp_reportText(layer, "NO VISUAL", left + 17, top - Math.max(18, cardH / 2), 5, muted);
    }

    var textLeft = left + 24 + visualW;
    asp_reportText(layer, "C" + cutNumber, textLeft, top - 10, cardH < 40 ? 8 : 11, asp_rgb(76, 82, 92));
    asp_reportText(layer, item.name || ("Cut-only layer " + cutNumber),
        textLeft + 36, top - 9, cardH < 40 ? 7 : 9, dark);
    asp_reportText(layer, "CUT ONLY / NO PRINT", left + 590, top - 9, 7, asp_rgb(156, 64, 54));

    var buildLine = (item.material || "Acrylic") + " | " + (item.thickness || "-") +
        " | " + (item.acrylicColor || "-") + " | Qty " + (item.quantity || "1");
    asp_reportText(layer, buildLine, textLeft, top - (cardH < 40 ? 23 : 29), 7, muted);
    if (cardH >= 44) {
        asp_reportText(layer, "Position", left + 400, top - 29, 6, muted);
        asp_reportWrapped(layer, item.stackPosition || "Back-to-front position selected in job setup",
            left + 444, top - 29, 6, dark, 41, 7, 2);
    }
    if (cardH >= 50 && item.notes) {
        var notesY = top - cardH + 16;
        asp_reportText(layer, "Notes", textLeft, notesY, 6, muted);
        asp_reportWrapped(layer, item.notes, textLeft + 32, notesY, 6, dark, 48, 7, 1);
    }
}

function asp_reportPlaceFile(doc, layer, path, targetRect, materialStyle) {
    if (!path) { return false; }
    var file = new File(path);
    if (!file.exists) { return false; }
    if (/\.pdf$/i.test(file.name)) {
        var pdfDoc = null;
        try {
            app.preferences.PDFFileOptions.pageToOpen = 1;
            try { app.preferences.PDFFileOptions.pDFCropToBox = PDFBoxType.PDFARTBOX; } catch (eBox) {}
            pdfDoc = app.open(file);
            var pdfRect = pdfDoc.artboards[0].artboardRect.slice(0);
            var copied = asp_copyArtboardArtwork(pdfDoc, pdfRect, doc, layer, targetRect, null, materialStyle);
            pdfDoc.close(SaveOptions.DONOTSAVECHANGES);
            doc.activate();
            return copied > 0;
        } catch (ePdf) {
            try { if (pdfDoc) { pdfDoc.close(SaveOptions.DONOTSAVECHANGES); } } catch (eClose) {}
            try { doc.activate(); } catch (eActivate) {}
            return false;
        }
    }
    try {
        doc.activate();
        var placed = doc.placedItems.add();
        placed.file = file;
        try { placed.move(layer, ElementPlacement.PLACEATEND); } catch (eM) {}
        app.redraw();
        var b = placed.visibleBounds;
        var pw = Math.max(0.01, Math.abs(b[2] - b[0]));
        var ph = Math.max(0.01, Math.abs(b[1] - b[3]));
        var tw = Math.abs(targetRect[2] - targetRect[0]);
        var th = Math.abs(targetRect[1] - targetRect[3]);
        var scale = Math.min(tw / pw, th / ph) * 100;
        try { placed.resize(scale, scale, true, true, true, true, 100, Transformation.CENTER); }
        catch (eR) { placed.resize(scale, scale); }
        b = placed.visibleBounds;
        placed.translate(
            ((targetRect[0] + targetRect[2]) / 2) - ((b[0] + b[2]) / 2),
            ((targetRect[1] + targetRect[3]) / 2) - ((b[1] + b[3]) / 2)
        );
        if (materialStyle) {
            try { placed.blendingMode = BlendModes.MULTIPLY; } catch (eBlend) {}
            try { placed.opacity = materialStyle.clear ? 88 : 100; } catch (eOpacity) {}
        }
        try { placed.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {}
        return true;
    } catch (e) {
        return false;
    }
}

function asp_reportDrawComponentVisual(reportDoc, layer, component, sourceDoc, sourceRect, targetRect, border) {
    var style = asp_reportMaterialStyle(component.acrylicColor || "");
    var printed = component.printPasses && component.printPasses.length > 0;
    asp_reportMaterialBackdrop(layer, targetRect, style, border);
    if (component.visualPath) {
        return asp_reportPlaceFile(reportDoc, layer, component.visualPath, targetRect, printed ? null : style);
    }
    if (printed) {
        return asp_copyArtboardArtwork(sourceDoc, sourceRect, reportDoc, layer, targetRect, null) > 0;
    }
    return false;
}

function asp_reportExplodedAssembly(reportDoc, layer, components, sourceDoc, sourceRect, panelRect, dark, muted, border) {
    var left = panelRect[0];
    var top = panelRect[1];
    var right = panelRect[2];
    var bottom = panelRect[3];
    var width = Math.abs(right - left);
    var height = Math.abs(top - bottom);
    var count = Math.max(1, components.length);
    var gap = count > 4 ? 5 : 10;
    var slotW = Math.min(92, (width - 16 - gap * (count - 1)) / count);
    var usedW = slotW * count + gap * (count - 1);
    var startX = left + (width - usedW) / 2;
    var visualTop = top - 17;
    var visualBottom = bottom + 43;
    var i;
    for (i = 0; i < components.length; i += 1) {
        var x = startX + i * (slotW + gap);
        var cardFill = i % 2 === 0 ? asp_rgb(246, 248, 250) : asp_rgb(238, 241, 245);
        asp_reportCard(layer, x, visualTop, slotW, Math.abs(visualTop - visualBottom), cardFill, border);
        var visualRect = [x + 6, visualTop - 6, x + slotW - 6, visualBottom + 6];
        if (!asp_reportDrawComponentVisual(reportDoc, layer, components[i], sourceDoc, sourceRect, visualRect, border)) {
            asp_reportText(layer, "NO VISUAL", x + 10, visualTop - 42, 5, muted);
        }
        asp_reportText(layer, "P" + (i + 1), x + 4, bottom + 33, 9, asp_rgb(76, 82, 92));
        asp_reportWrapped(layer, components[i].name || ("Component " + (i + 1)),
            x + 20, bottom + 33, count > 4 ? 5 : 6, dark,
            Math.max(7, Math.floor((slotW - 22) / 3.8)), 7, 2);
        asp_reportWrapped(layer,
            (components[i].acrylicColor || "-") + " | " + (components[i].thickness || "-"),
            x + 4, bottom + 12, 5, muted, Math.max(10, Math.floor(slotW / 3.4)), 6, 1);
        if (i < components.length - 1) {
            asp_reportText(layer, ">", x + slotW + 1, top - height / 2, 12, muted);
        }
    }
    asp_reportText(layer, "BACK", left + 4, bottom + 2, 6, muted);
    asp_reportText(layer, "FRONT", right - 30, bottom + 2, 6, muted);
}

function asp_reportRecipePageLabel(component) {
    if (!component || !component.recipePageStart) { return ""; }
    if (component.recipePageStart === component.recipePageEnd) {
        return "Page " + component.recipePageStart;
    }
    return "Pages " + component.recipePageStart + "-" + component.recipePageEnd;
}

function asp_reportPhysicalSummaryCard(reportDoc, layer, component, componentIndex,
    sourceDoc, sourceRect, pageLeft, top, cardH, dark, muted, border) {
    var left = pageLeft + 32;
    var width = 728;
    var printed = component.recipePageStart ? true : false;
    var style = asp_reportMaterialStyle(component.acrylicColor || "");
    asp_reportCard(layer, left, top, width, cardH, asp_rgb(249, 250, 252), border);
    asp_rect(layer, left, top, 7, cardH, style.fill, style.stroke, 100);

    var textLeft = left + 30;
    if (!printed) {
        var visualRect = [left + 14, top - 8, left + 92, top - cardH + 8];
        if (!asp_reportDrawComponentVisual(reportDoc, layer, component, sourceDoc, sourceRect, visualRect, border)) {
            asp_reportText(layer, "NO VISUAL", left + 30, top - Math.max(26, cardH / 2), 6, muted);
        }
        textLeft = left + 106;
    }

    asp_reportText(layer, "P" + (componentIndex + 1), textLeft, top - 15, 14, dark);
    asp_reportText(layer, component.name || ("Physical component " + (componentIndex + 1)),
        textLeft + 36, top - 14, 10, dark);
    asp_reportText(layer, printed ? "PRINTED COMPONENT" : "CUT ONLY / NO PRINT",
        left + 580, top - 14, 7, printed ? asp_rgb(54, 105, 132) : asp_rgb(156, 64, 54));
    asp_reportText(layer,
        (component.material || "Acrylic") + " | " + (component.thickness || "-") +
        " | " + (component.acrylicColor || "-") + " | Qty " + (component.quantity || "1"),
        textLeft, top - 34, 7, muted);

    if (printed) {
        asp_reportText(layer, "Mimaki print recipe: " + asp_reportRecipePageLabel(component),
            textLeft, top - 51, 7, asp_rgb(54, 105, 132));
    } else {
        asp_reportWrapped(layer,
            component.notes ? "Assembly: " + component.notes : "Cut and assemble; no Mimaki print pass.",
            textLeft, top - 51, 7, dark, 90, 8, 2);
    }
}

function asp_reportPrintRecipePage(reportDoc, layer, pageRect, component, componentIndex,
    assigned, passData, job, dark, muted, border, pageNo, pageCount) {
    var px = pageRect[0];
    asp_reportHeader(layer, pageRect, "Print Recipe - P" + (componentIndex + 1),
        (component.name || "Printed component") + " | Mimaki pass details", pageNo, pageCount);

    asp_reportCard(layer, px + 36, 535, 720, 60, asp_rgb(247, 248, 250), border);
    asp_reportText(layer, component.name || ("Physical component " + (componentIndex + 1)),
        px + 52, 512, 12, dark);
    asp_reportText(layer,
        (component.material || "Acrylic") + " | " + (component.thickness || "-") +
        " | " + (component.acrylicColor || "-") + " | Qty " + (component.quantity || "1"),
        px + 52, 492, 8, muted);
    if (component.notes) {
        asp_reportWrapped(layer, "Assembly note: " + component.notes,
            px + 398, 512, 8, dark, 47, 10, 3);
    }

    var count = Math.max(1, assigned.length);
    var top = 455;
    var bottom = 42;
    var gap = 10;
    var rowH = (top - bottom - gap * Math.max(0, count - 1)) / count;
    var i;
    for (i = 0; i < assigned.length; i += 1) {
        var pass = assigned[i].pass;
        var passIndex = assigned[i].passIndex;
        var detail = asp_reportPassDetail(job, pass.label);
        var detected = asp_reportFindPassData(passData, pass.label);
        var y = top - i * (rowH + gap);
        var left = px + 36;
        var accent = asp_reportPassAccent(pass.label);

        asp_reportCard(layer, left, y, 720, rowH, asp_rgb(249, 250, 252), border);
        asp_rect(layer, left, y, 7, rowH, accent, accent, 100);
        asp_reportText(layer, "L" + (passIndex + 1) + " " + pass.label,
            left + 18, y - 18, 12, dark);
        var setupLine = (detail.rasterLinkPreset || "-") + " | " + (detail.printQuality || "-") +
            " | " + (detail.density || "-");
        if (detail.colorNotes) { setupLine += " | " + detail.colorNotes; }
        if (detail.notes) { setupLine += " | " + detail.notes; }
        asp_reportWrapped(layer, setupLine, left + 18, y - 43, 8, muted, 36, 10, 7);

        asp_reportText(layer, "USED SWATCHES", left + 220, y - 18, 6, muted);
        asp_reportUsedSwatchesList(layer, detected, left + 220, y - 40,
            215, Math.max(40, rowH - 58), dark, muted);

        asp_reportText(layer, "OBJECT MAP", left + 465, y - 18, 6, muted);
        asp_reportDrawObjectMap(reportDoc, layer, detected, pass.rect,
            [left + 465, y - 40, left + 700, y - rowH + 18], border, muted,
            pass.reportPreviewPath || "");
    }
}

function asp_generateMimakiReport(jobJson) {
    var reportDoc = null;
    var sourceDoc = null;
    var passPreviewFiles = [];
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        sourceDoc = app.activeDocument;
        var folder = asp_documentFolder(sourceDoc);
        if (!folder) {
            return asp_reply({ ok: false, error: "Save or open the artwork from disk before generating the report." });
        }
        var job = JSON.parse(jobJson || "{}");
        var passes = asp_separationPasses(sourceDoc);
        if (passes.length === 0) {
            return asp_reply({ ok: false, error: "No generated Sep artboards found. Run 'Separate into print layers' first." });
        }

        var sourceIndex = asp_sourceArtboardIndex(sourceDoc);
        var sourceRect = sourceDoc.artboards[sourceIndex].artboardRect.slice(0);
        var artBounds = asp_registrationArtBounds(sourceDoc, sourceRect) || sourceRect;
        var artW = Math.abs(artBounds[2] - artBounds[0]) / 72;
        var artH = Math.abs(artBounds[1] - artBounds[3]) / 72;
        var passData = asp_reportPassData(sourceDoc, sourceRect, passes);
        var physicalComponents = asp_reportPhysicalComponents(job, passes);
        var summaryCardH = 72;
        var summaryGap = 8;
        var summaryTop = 518;
        var summaryBottom = 52;
        var summaryPerPage = Math.max(1,
            Math.floor((summaryTop - summaryBottom + summaryGap) / (summaryCardH + summaryGap)));
        var summaryPageCount = Math.max(1,
            Math.ceil(physicalComponents.length / summaryPerPage));
        var recipePages = [];
        var componentIndex;
        for (componentIndex = 0; componentIndex < physicalComponents.length; componentIndex += 1) {
            var assignedForComponent = asp_reportComponentPasses(physicalComponents[componentIndex], passes);
            if (assignedForComponent.length === 0) { continue; }
            physicalComponents[componentIndex].recipePageStart =
                2 + summaryPageCount + recipePages.length;
            var assignedOffset;
            for (assignedOffset = 0; assignedOffset < assignedForComponent.length; assignedOffset += 2) {
                recipePages.push({
                    component: physicalComponents[componentIndex],
                    componentIndex: componentIndex,
                    assigned: assignedForComponent.slice(assignedOffset, assignedOffset + 2)
                });
            }
            physicalComponents[componentIndex].recipePageEnd =
                1 + summaryPageCount + recipePages.length;
        }
        var pageCount = 1 + summaryPageCount + recipePages.length;
        var p;
        for (p = 0; p < passes.length; p += 1) {
            var passPreviewFile = asp_reportExportPassPreview(sourceDoc, passes[p], p + 1);
            if (passPreviewFile) {
                passPreviewFiles.push(passPreviewFile);
                passes[p].reportPreviewPath = passPreviewFile.fsName;
            }
        }

        reportDoc = app.documents.add(DocumentColorSpace.RGB, 792, 612);
        var layer = reportDoc.layers[0];
        layer.name = "Mimaki Job Report";
        var dark = asp_rgb(35, 39, 46);
        var muted = asp_rgb(100, 108, 120);
        var light = asp_rgb(247, 248, 250);
        var border = asp_rgb(214, 219, 227);

        // Page 1: finished piece + job setup.
        var page = asp_reportPageRect(reportDoc, 0);
        asp_reportHeader(layer, page, "Mimaki Job Report",
            String(job.jobNumber || sourceDoc.name) + "  |  Finished piece and setup", 1, pageCount);
        var px = page[0];
        asp_reportCard(layer, px + 32, 535, 728, 68, light, border);
        asp_reportText(layer, "Finished size", px + 48, 512, 8, muted);
        asp_reportText(layer, asp_fmtIn(artW) + " x " + asp_fmtIn(artH) + " in  (" +
            Math.round(artW * 25.4) + " x " + Math.round(artH * 25.4) + " mm)", px + 48, 490, 13, dark);
        asp_reportText(layer, "Generated print order", px + 330, 512, 8, muted);
        var orderNames = [];
        for (p = 0; p < passes.length; p += 1) { orderNames.push("L" + (p + 1) + " " + passes[p].label); }
        asp_reportText(layer, orderNames.join("  >  "), px + 330, 490, 10, dark);
        var componentNames = [];
        var componentIndex;
        for (componentIndex = 0; componentIndex < physicalComponents.length; componentIndex += 1) {
            componentNames.push("P" + (componentIndex + 1));
        }

        asp_reportText(layer, "Exploded physical assembly", px + 38, 447, 11, dark);
        asp_reportCard(layer, px + 36, 426, 350, 255, asp_rgb(235, 238, 242), border);
        asp_reportExplodedAssembly(reportDoc, layer, physicalComponents, sourceDoc, sourceRect,
            [px + 46, 416, px + 376, 181], dark, muted, border);
        asp_reportText(layer, "P components are shown back to front.", px + 52, 164, 7, muted);

        asp_reportText(layer, "Finished piece", px + 408, 447, 11, dark);
        asp_reportCard(layer, px + 406, 426, 350, 255, asp_rgb(250, 250, 251), border);
        var finishedTarget = [px + 422, 410, px + 740, 188];
        if (!asp_reportPlaceFile(reportDoc, layer, job.renderPath || "", finishedTarget)) {
            asp_copyArtboardArtwork(sourceDoc, sourceRect, reportDoc, layer, finishedTarget, null);
            asp_reportGlossOverlay(layer, finishedTarget);
            asp_reportText(layer, "JPlak assembled preview", px + 422, 176, 7, muted);
        } else {
            asp_reportText(layer, "Supplied finished render", px + 422, 176, 7, muted);
        }

        asp_reportCard(layer, px + 36, 145, 720, 105, light, border);
        asp_reportText(layer, "Job setup", px + 52, 123, 11, dark);
        asp_reportDetailRows(layer, px + 52, 102, [
            ["Job", job.jobNumber || ""],
            ["Customer", job.customer || ""],
            ["Quantity", job.quantity || ""]
        ], 62, 18);
        asp_reportDetailRows(layer, px + 270, 102, [
            ["Print side", job.printSide || ""],
            ["Print passes", String(passes.length)],
            ["Components", String(physicalComponents.length)],
            ["Physical stack", componentNames.join(" > ")]
        ], 72, 16);
        asp_reportText(layer, "Job notes", px + 505, 102, 7, muted);
        asp_reportWrapped(layer, job.notes || "None", px + 505, 84, 8, dark, 37, 11, 5);

        // Page 2+: physical stack summary. Printed components point to their
        // expanded recipe pages instead of carrying tiny mockups here.
        var summaryPageIndex;
        for (summaryPageIndex = 0; summaryPageIndex < summaryPageCount; summaryPageIndex += 1) {
            page = asp_reportPageRect(reportDoc, 1 + summaryPageIndex);
            px = page[0];
            var summaryPageNo = 2 + summaryPageIndex;
            asp_reportHeader(layer, page, summaryPageIndex === 0 ?
                "Physical Production Stack" : "Physical Production Stack",
                summaryPageIndex === 0 ?
                    "Real components first; print recipes are expanded on following pages" :
                    "Physical stack continued", summaryPageNo, pageCount);
            asp_reportText(layer, "Build P1 to P" + physicalComponents.length +
                " from back to front. Printed components reference their recipe page.",
                px + 36, 535, 10, dark);
            var startComponent = summaryPageIndex * summaryPerPage;
            var endComponent = Math.min(physicalComponents.length, startComponent + summaryPerPage);
            for (componentIndex = startComponent; componentIndex < endComponent; componentIndex += 1) {
                var localIndex = componentIndex - startComponent;
                var summaryY = summaryTop - localIndex * (summaryCardH + summaryGap);
                asp_reportPhysicalSummaryCard(reportDoc, layer, physicalComponents[componentIndex],
                    componentIndex, sourceDoc, sourceRect, px, summaryY, summaryCardH,
                    dark, muted, border);
                if (componentIndex < physicalComponents.length - 1) {
                    asp_reportText(layer, "NEXT PHYSICAL COMPONENT", px + 620,
                        summaryY - summaryCardH + 13, 6, muted);
                }
            }
        }

        var recipePageIndex;
        for (recipePageIndex = 0; recipePageIndex < recipePages.length; recipePageIndex += 1) {
            var reportPageIndex = 1 + summaryPageCount + recipePageIndex;
            page = asp_reportPageRect(reportDoc, reportPageIndex);
            asp_reportPrintRecipePage(reportDoc, layer, page,
                recipePages[recipePageIndex].component,
                recipePages[recipePageIndex].componentIndex,
                recipePages[recipePageIndex].assigned,
                passData, job, dark, muted, border,
                reportPageIndex + 1, pageCount);
        }

        var sourceBase = String(sourceDoc.name).replace(/\.[^.]+$/, "");
        var base = asp_sanitizeFilename(job.jobNumber || sourceBase);
        if (!base) { base = asp_sanitizeFilename(sourceBase); }
        var outFile = new File(folder.fsName + "/" + base + " - Mimaki Job Report.pdf");
        reportDoc.activate();
        var opts = new PDFSaveOptions();
        opts.artboardRange = "1-" + pageCount;
        try { opts.preserveEditability = false; } catch (ePE) {}
        try { opts.viewAfterSaving = false; } catch (eVS) {}
        reportDoc.saveAs(outFile, opts);
        reportDoc.close(SaveOptions.DONOTSAVECHANGES);
        sourceDoc.activate();
        for (p = 0; p < passPreviewFiles.length; p += 1) {
            try { passPreviewFiles[p].remove(); } catch (eRemove) {}
        }
        return asp_reply({ ok: true, path: outFile.fsName, pages: pageCount, passes: passes.length });
    } catch (e) {
        try { if (reportDoc) { reportDoc.close(SaveOptions.DONOTSAVECHANGES); } } catch (eC) {}
        try { if (sourceDoc) { sourceDoc.activate(); } } catch (eA) {}
        var previewIndex;
        for (previewIndex = 0; previewIndex < passPreviewFiles.length; previewIndex += 1) {
            try { passPreviewFiles[previewIndex].remove(); } catch (eRemove2) {}
        }
        return asp_reply({ ok: false, error: e.toString() });
    }
}

// ─────────────────────────────────────────────────────────────────────────
// Layer separation
//
// Reads the tagged artwork on the source artboard and builds review artboards
// (one per print layer) to the right of the existing art, so the operator can
// review the separation before exporting the isolated RasterLink pass PDFs.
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
            if (asp_isGeneratedOrRegistrationItem(it)) { continue; }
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
        result.registration = asp_syncRegistrationMarksToSeparations(doc, rect);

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

function asp_activeDocumentPdfSourceInfo() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();

        var doc = app.activeDocument;
        var path = "";
        try {
            if (doc.fullName && doc.fullName.fsName) { path = doc.fullName.fsName; }
        } catch (ePath) {}

        return asp_reply({
            ok: true,
            name: String(doc.name || ""),
            path: path,
            artboards: doc.artboards.length
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_renameArtboardsFromNames(namesJson) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();

        var names = JSON.parse(namesJson || "[]");
        if (!names || !names.length) {
            return asp_reply({ ok: false, error: "No PDF source names were supplied." });
        }

        var doc = app.activeDocument;
        var used = {};
        var renamed = 0;
        var skipped = 0;
        var details = [];
        var i;

        for (i = 0; i < doc.artboards.length; i += 1) {
            var original = String(doc.artboards[i].name);
            if (i >= names.length) {
                skipped += 1;
                details.push({ index: i + 1, from: original, to: "", skipped: true });
                continue;
            }

            var baseName = asp_cleanArtboardName(names[i]);
            if (!baseName) {
                skipped += 1;
                details.push({ index: i + 1, from: original, to: "", skipped: true });
                continue;
            }

            var nextName = asp_uniqueArtboardName(baseName, used);
            doc.artboards[i].name = nextName;
            used[nextName] = true;
            renamed += 1;
            details.push({ index: i + 1, from: original, to: nextName, skipped: false });
        }

        try { app.redraw(); } catch (eR) {}

        return asp_reply({
            ok: true,
            renamed: renamed,
            skipped: skipped,
            details: details
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_cleanArtboardName(name) {
    var clean = String(name || "");
    clean = clean.replace(/[\r\n\t]/g, " ").replace(/^\s+|\s+$/g, "");
    return clean || "PDF Page";
}

// Rename each artboard from the linked PDF placed on it. Matching is based on
// the placed item's overlap area with the artboard, so files do not need to be
// perfectly centered.
function asp_renameArtboardsFromPlacedPDFs() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();

        var doc = app.activeDocument;
        var used = {};
        var renamed = 0;
        var skipped = 0;
        var details = [];
        var i;

        for (i = 0; i < doc.artboards.length; i += 1) {
            var original = String(doc.artboards[i].name);
            var baseName = asp_pdfNameForArtboard(doc, doc.artboards[i].artboardRect);
            if (!baseName) {
                skipped += 1;
                details.push({ index: i + 1, from: original, to: "", skipped: true });
                continue;
            }

            var nextName = asp_uniqueArtboardName(baseName, used);
            doc.artboards[i].name = nextName;
            used[nextName] = true;
            renamed += 1;
            details.push({ index: i + 1, from: original, to: nextName, skipped: false });
        }

        try { app.redraw(); } catch (eR) {}

        return asp_reply({
            ok: true,
            renamed: renamed,
            skipped: skipped,
            details: details
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_pdfNameForArtboard(doc, artboardRect) {
    var artboardBounds = asp_normalizeRect(artboardRect);
    var bestName = "";
    var bestArea = 0;
    var i;

    for (i = 0; i < doc.placedItems.length; i += 1) {
        var item = doc.placedItems[i];
        var fileName = asp_pdfPlacedItemName(item);
        if (!fileName) { continue; }

        var itemBounds;
        try {
            itemBounds = asp_normalizeRect(item.geometricBounds);
        } catch (eB) {
            continue;
        }

        var area = asp_rectOverlapArea(artboardBounds, itemBounds);
        if (area > bestArea) {
            bestArea = area;
            bestName = fileName;
        }
    }

    return bestName;
}

function asp_pdfPlacedItemName(item) {
    try {
        if (!item.file) { return ""; }
        var name = decodeURI(String(item.file.name || ""));
        if (!asp_endsWithPdf(name)) { return ""; }
        name = name.replace(/\.pdf$/i, "");
        name = name.replace(/[\r\n\t]/g, " ").replace(/^\s+|\s+$/g, "");
        return name || "Placed PDF";
    } catch (e) {
        return "";
    }
}

function asp_endsWithPdf(name) {
    return /\.pdf$/i.test(String(name || ""));
}

function asp_uniqueArtboardName(baseName, used) {
    var name = String(baseName || "Placed PDF");
    var candidate = name;
    var suffix = 2;
    while (used[candidate]) {
        candidate = name + " " + suffix;
        suffix += 1;
    }
    return candidate;
}

function asp_normalizeRect(rect) {
    return {
        left: Math.min(rect[0], rect[2]),
        right: Math.max(rect[0], rect[2]),
        top: Math.max(rect[1], rect[3]),
        bottom: Math.min(rect[1], rect[3])
    };
}

function asp_rectOverlapArea(a, b) {
    var w = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    var h = Math.max(0, Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom));
    return w * h;
}

// Group the top-level artwork assigned to each artboard. Items are assigned by
// greatest overlap so artwork crossing an artboard edge is never grouped twice.
function asp_groupEachArtboard() {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();

        var doc = app.activeDocument;
        var buckets = [];
        var groups = [];
        var grouped = 0;
        var alreadyGrouped = 0;
        var skipped = 0;
        var itemCount = 0;
        var i;
        var j;

        for (i = 0; i < doc.artboards.length; i += 1) { buckets.push([]); }

        for (i = 0; i < doc.pageItems.length; i += 1) {
            var item = doc.pageItems[i];
            if (!asp_isGroupableTopLevelItem(item)) { continue; }

            var artboardIndex = asp_bestArtboardForItem(doc, item);
            if (artboardIndex >= 0) {
                buckets[artboardIndex].push(item);
            }
        }

        doc.selection = null;
        for (i = 0; i < buckets.length; i += 1) {
            var items = buckets[i];
            if (items.length < 1) {
                skipped += 1;
                continue;
            }

            if (items.length === 1 && items[0].typename === "GroupItem") {
                try {
                    items[0].name = String(doc.artboards[i].name || ("Artboard " + (i + 1)));
                    groups.push(items[0]);
                    alreadyGrouped += 1;
                    itemCount += 1;
                    continue;
                } catch (eExisting) {}
            }

            doc.selection = null;
            var selected = 0;
            for (j = 0; j < items.length; j += 1) {
                try {
                    items[j].selected = true;
                    selected += 1;
                } catch (eSelect) {}
            }

            if (selected < 1) {
                skipped += 1;
                continue;
            }

            if (selected === 1 && doc.selection[0].typename !== "GroupItem") {
                var singleItem = doc.selection[0];
                var parentLayer = singleItem.parent;
                var singleGroup = parentLayer.groupItems.add();
                singleItem.move(singleGroup, ElementPlacement.PLACEATEND);
                doc.selection = null;
                singleGroup.selected = true;
            } else {
                app.executeMenuCommand("group");
            }

            if (doc.selection && doc.selection.length === 1 &&
                doc.selection[0].typename === "GroupItem") {
                var group = doc.selection[0];
                try { group.name = String(doc.artboards[i].name || ("Artboard " + (i + 1))); } catch (eName) {}
                groups.push(group);
                grouped += 1;
                itemCount += selected;
            } else {
                doc.selection = null;
                return asp_reply({
                    ok: false,
                    error: "Illustrator could not group the artwork on artboard " + (i + 1) + "."
                });
            }
        }

        doc.selection = null;
        for (i = 0; i < groups.length; i += 1) {
            try { groups[i].selected = true; } catch (eFinalSelect) {}
        }
        try { app.redraw(); } catch (eRedraw) {}

        return asp_reply({
            ok: true,
            grouped: grouped,
            alreadyGrouped: alreadyGrouped,
            skipped: skipped,
            items: itemCount
        });
    } catch (e) {
        return asp_reply({ ok: false, error: e.toString() });
    }
}

function asp_isGroupableTopLevelItem(item) {
    try {
        if (!item || item.locked || item.hidden) { return false; }
        if (item.guides === true) { return false; }

        var parent = item.parent;
        if (!parent) { return false; }
        if (parent.typename !== "Layer" && parent.typename !== "Document") { return false; }

        while (parent && parent.typename !== "Document") {
            if (parent.locked || parent.visible === false) { return false; }
            parent = parent.parent;
        }
        return true;
    } catch (e) {
        return false;
    }
}

function asp_bestArtboardForItem(doc, item) {
    var itemBounds;
    try {
        itemBounds = asp_normalizeRect(item.visibleBounds);
    } catch (eBounds) {
        return -1;
    }

    var bestIndex = -1;
    var bestArea = 0;
    var i;
    for (i = 0; i < doc.artboards.length; i += 1) {
        var artboardBounds = asp_normalizeRect(doc.artboards[i].artboardRect);
        var area = asp_rectOverlapArea(artboardBounds, itemBounds);
        if (area > bestArea) {
            bestArea = area;
            bestIndex = i;
        }
    }

    if (bestIndex < 0) {
        var centerX = (itemBounds.left + itemBounds.right) / 2;
        var centerY = (itemBounds.top + itemBounds.bottom) / 2;
        for (i = 0; i < doc.artboards.length; i += 1) {
            var bounds = asp_normalizeRect(doc.artboards[i].artboardRect);
            if (centerX >= bounds.left && centerX <= bounds.right &&
                centerY >= bounds.bottom && centerY <= bounds.top) {
                return i;
            }
        }
    }
    return bestIndex;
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

function asp_itemOrCompoundUsesSpot(item, name) {
    if (asp_itemUsesSpot(item, name)) { return true; }
    try {
        if (item.typename === "CompoundPathItem") {
            var i;
            for (i = 0; i < item.pathItems.length; i += 1) {
                if (asp_itemUsesSpot(item.pathItems[i], name)) { return true; }
            }
        }
    } catch (e) {}
    return false;
}

function asp_collectLaserItems(doc, kind) {
    var out = [];
    var i;
    for (i = 0; i < doc.compoundPathItems.length; i += 1) {
        var compound = doc.compoundPathItems[i];
        try {
            if ((kind === "cut" && (asp_itemIsCut(compound) || asp_itemOnNamedLayer(compound, "CutContour"))) ||
                (kind === "register" && asp_itemOrCompoundUsesSpot(compound, "Register"))) {
                out.push(compound);
            }
        } catch (eCompound) {}
    }

    for (i = 0; i < doc.pathItems.length; i += 1) {
        var path = doc.pathItems[i];
        try {
            if (path.parent && path.parent.typename === "CompoundPathItem") { continue; }
            if ((kind === "cut" && (asp_itemIsCut(path) || asp_itemOnNamedLayer(path, "CutContour"))) ||
                (kind === "register" && asp_itemUsesSpot(path, "Register"))) {
                out.push(path);
            }
        } catch (ePath) {}
    }
    return out;
}

function asp_itemOnNamedLayer(item, name) {
    try { return String(item.layer.name) === String(name); } catch (e) { return false; }
}

function asp_makeLayersEditable(layers, states) {
    var i;
    for (i = 0; i < layers.length; i += 1) {
        var layer = layers[i];
        var visible = true;
        var locked = false;
        try { visible = layer.visible; } catch (eVisible) {}
        try { locked = layer.locked; } catch (eLocked) {}
        states.push({ layer: layer, visible: visible, locked: locked });
        try { layer.visible = true; layer.locked = false; } catch (eEdit) {}
    }
}

function asp_restoreLayerStates(states) {
    var i;
    for (i = states.length - 1; i >= 0; i -= 1) {
        try {
            states[i].layer.locked = false;
            states[i].layer.visible = states[i].visible;
            states[i].layer.locked = states[i].locked;
        } catch (e) {}
    }
}

function asp_copyItemsToLaserDocument(sourceDoc, items, targetDoc, targetLayer) {
    sourceDoc.activate();
    sourceDoc.selection = null;
    var states = [];
    var selected = 0;
    var i;

    try {
        for (i = 0; i < items.length; i += 1) {
            var hidden = false;
            var locked = false;
            try { hidden = items[i].hidden; } catch (eHidden) {}
            try { locked = items[i].locked; } catch (eLocked) {}
            states.push({ item: items[i], hidden: hidden, locked: locked });
            try {
                items[i].hidden = false;
                items[i].locked = false;
                items[i].selected = true;
                if (items[i].selected) { selected += 1; }
            } catch (eSelect) {}
        }

        if (selected < 1) { throw new Error("Illustrator could not select the source artwork."); }
        app.executeMenuCommand("copy");
        sourceDoc.selection = null;
        targetDoc.activate();
        try { targetDoc.activeLayer = targetLayer; } catch (eActive) {}
        app.executeMenuCommand("pasteInPlace");
        var pasted = targetDoc.selection ? targetDoc.selection.length : 0;
        targetDoc.selection = null;
        if (pasted < 1) { throw new Error("Illustrator could not paste the source artwork."); }
        return selected;
    } finally {
        try { sourceDoc.selection = null; } catch (eClear) {}
        for (i = 0; i < states.length; i += 1) {
            try {
                states[i].item.locked = false;
                states[i].item.hidden = states[i].hidden;
                states[i].item.locked = states[i].locked;
            } catch (eRestore) {}
        }
    }
}

// Create an unsaved laser document from the currently active Illustrator
// document. Only CutContour vectors and black Register marks are copied. White
// registration rings remain in the print document, whose black marks are hidden.
function asp_createLaserDocument() {
    var sourceDoc = null;
    var targetDoc = null;
    var layerStates = [];
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        sourceDoc = app.activeDocument;

        var cutItems = asp_collectLaserItems(sourceDoc, "cut");
        var registerItems = asp_collectLaserItems(sourceDoc, "register");
        if (cutItems.length < 1) {
            return asp_reply({
                ok: false,
                error: "No CutContour artwork was found. Apply the CutContour spot swatch or move the cut paths onto a layer named CutContour."
            });
        }
        if (registerItems.length < 1) {
            return asp_reply({
                ok: false,
                error: "No black Register marks were found. Add registration marks using Black dots only or White rings + black dots."
            });
        }

        asp_makeLayersEditable(sourceDoc.layers, layerStates);

        var firstRect = sourceDoc.artboards[0].artboardRect;
        var width = Math.max(1, Math.abs(firstRect[2] - firstRect[0]));
        var height = Math.max(1, Math.abs(firstRect[1] - firstRect[3]));
        var colorSpace = DocumentColorSpace.CMYK;
        try { colorSpace = sourceDoc.documentColorSpace; } catch (eColor) {}
        targetDoc = app.documents.add(colorSpace, width, height);
        targetDoc.artboards[0].artboardRect = firstRect;
        targetDoc.artboards[0].name = String(sourceDoc.artboards[0].name);

        var i;
        for (i = 1; i < sourceDoc.artboards.length; i += 1) {
            var targetArtboard = targetDoc.artboards.add(sourceDoc.artboards[i].artboardRect);
            targetArtboard.name = String(sourceDoc.artboards[i].name);
        }
        try {
            targetDoc.artboards.setActiveArtboardIndex(sourceDoc.artboards.getActiveArtboardIndex());
        } catch (eActiveArtboard) {}

        var cutLayer = targetDoc.layers[0];
        cutLayer.name = "CutContour";
        var registerLayer = targetDoc.layers.add();
        registerLayer.name = "Register";

        var registerCount = asp_copyItemsToLaserDocument(
            sourceDoc, registerItems, targetDoc, registerLayer
        );
        var cutCount = asp_copyItemsToLaserDocument(
            sourceDoc, cutItems, targetDoc, cutLayer
        );

        sourceDoc.activate();
        var hiddenCount = 0;
        for (i = 0; i < registerItems.length; i += 1) {
            try {
                var wasLocked = registerItems[i].locked;
                registerItems[i].locked = false;
                registerItems[i].hidden = true;
                registerItems[i].locked = wasLocked;
                hiddenCount += 1;
            } catch (eHide) {}
        }
        asp_restoreLayerStates(layerStates);
        layerStates = [];
        var sourceRegisterLayer = asp_getLayerByName(sourceDoc, "Register");
        if (sourceRegisterLayer) {
            try { sourceRegisterLayer.visible = false; } catch (eHideLayer) {}
        }
        sourceDoc.selection = null;

        targetDoc.activate();
        try { registerLayer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eFront) {}
        try { targetDoc.activeLayer = cutLayer; } catch (eTargetLayer) {}
        targetDoc.selection = null;
        try { app.redraw(); } catch (eRedraw) {}

        return asp_reply({
            ok: true,
            sourceName: String(sourceDoc.name),
            documentName: String(targetDoc.name),
            artboards: targetDoc.artboards.length,
            registerCount: registerCount,
            cutCount: cutCount,
            hiddenCount: hiddenCount
        });
    } catch (e) {
        if (layerStates.length > 0) {
            try { asp_restoreLayerStates(layerStates); } catch (eRestoreLayers) {}
        }
        if (targetDoc) {
            try { targetDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (eClose) {}
        }
        if (sourceDoc) {
            try { sourceDoc.activate(); } catch (eActivate) {}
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
            // Don't export JPlak's own generated artboards as sheets.
            if (rawName.indexOf(ASP_OVERLAY_ARTBOARD_NAME) === 0 ||
                asp_isPreviewPrefix(rawName) ||
                rawName.indexOf(ASP_SEP_PREFIX) === 0) { continue; }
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

function asp_unionBounds(acc, b) {
    if (!b || b.length < 4) { return acc; }
    if (!acc) { return [b[0], b[1], b[2], b[3]]; }
    if (b[0] < acc[0]) { acc[0] = b[0]; }
    if (b[1] > acc[1]) { acc[1] = b[1]; }
    if (b[2] > acc[2]) { acc[2] = b[2]; }
    if (b[3] < acc[3]) { acc[3] = b[3]; }
    return acc;
}

function asp_isGeneratedOrRegistrationItem(item) {
    try {
        var ln = String(item.layer.name);
        if (ln === "Register" || asp_isPreviewName(ln) || ln === ASP_OVERLAY_LAYER_NAME ||
            ln.indexOf(ASP_SEP_PREFIX) === 0) { return true; }
    } catch (e1) {}
    try {
        var nm = String(item.name);
        if (nm.indexOf("Register ") === 0 || nm.indexOf("Reg white") === 0) { return true; }
    } catch (e2) {}
    return false;
}

// Prefer the CutContour footprint. If no cut path exists, use all visible
// production artwork intersecting the active artboard.
function asp_registrationArtBounds(doc, artboardRect) {
    var bounds = null;
    var i;
    for (i = 0; i < doc.pathItems.length; i += 1) {
        var p = doc.pathItems[i];
        if (asp_isGeneratedOrRegistrationItem(p) || !asp_itemIsCut(p)) { continue; }
        try {
            if (p.hidden || !asp_boundsTouchRect(p.visibleBounds, artboardRect)) { continue; }
            bounds = asp_unionBounds(bounds, p.visibleBounds);
        } catch (eP) {}
    }
    if (bounds) { return bounds; }

    for (i = 0; i < doc.pageItems.length; i += 1) {
        var it = doc.pageItems[i];
        if (asp_isGeneratedOrRegistrationItem(it)) { continue; }
        try {
            if (it.hidden || !asp_boundsTouchRect(it.visibleBounds, artboardRect)) { continue; }
            bounds = asp_unionBounds(bounds, it.visibleBounds);
        } catch (eI) {}
    }
    return bounds;
}

function asp_evenPositions(start, end, maxGap) {
    var span = Math.abs(end - start);
    var intervals = Math.max(1, Math.ceil(span / maxGap));
    var out = [];
    var i;
    for (i = 0; i <= intervals; i += 1) {
        out.push(start + ((end - start) * i / intervals));
    }
    return out;
}

function asp_removeNamedRegistrationItems(layer) {
    var i;
    for (i = layer.pageItems.length - 1; i >= 0; i -= 1) {
        try {
            var n = String(layer.pageItems[i].name);
            if (n.indexOf("Register ") === 0 || n.indexOf("Reg white") === 0) {
                layer.pageItems[i].remove();
            }
        } catch (e) {}
    }
}

function asp_duplicateRegistrationItems(sourceLayer, targetLayer, sourceRect, targetRect, prefix, selectionRect) {
    if (!sourceLayer || !targetLayer) { return 0; }
    selectionRect = selectionRect || sourceRect;
    var dx = targetRect[0] - sourceRect[0];
    var dy = targetRect[1] - sourceRect[1];
    var count = 0;
    var i;
    for (i = 0; i < sourceLayer.pageItems.length; i += 1) {
        var item = sourceLayer.pageItems[i];
        try {
            if (String(item.name).indexOf(prefix) !== 0 || !asp_centerInRect(item, selectionRect)) { continue; }
            var dup = item.duplicate(targetLayer, ElementPlacement.PLACEATEND);
            dup.translate(dx, dy);
            count += 1;
        } catch (eD) {}
    }
    return count;
}

// Put black Register dots on every generated print pass and the White rings on
// the White pass. This keeps report thumbnails and L1-L4 exports
// aligned even when registration marks are added after separation.
function asp_syncRegistrationMarksToSeparations(doc, sourceRect, selectionRect) {
    var registerLayer = asp_getLayerByName(doc, "Register");
    var whiteLayer = asp_getLayerByName(doc, "White");
    if (!registerLayer && !whiteLayer) { return 0; }
    selectionRect = selectionRect || sourceRect;
    var passes = asp_separationPasses(doc);
    var total = 0;
    var i;
    for (i = 0; i < passes.length; i += 1) {
        var pass = passes[i];
        var targetLayer = asp_getLayerByName(doc, pass.name);
        if (!targetLayer) { continue; }
        asp_removeNamedRegistrationItems(targetLayer);
        if (registerLayer) {
            total += asp_duplicateRegistrationItems(registerLayer, targetLayer, sourceRect, pass.rect, "Register ", selectionRect);
        }
        if (pass.label === "White") {
            total += asp_duplicateRegistrationItems(whiteLayer, targetLayer, sourceRect, pass.rect, "Reg white", selectionRect);
        }

        // Expand the pass artboard if a translated mark falls outside it.
        var expanded = pass.rect.slice(0);
        var j;
        for (j = 0; j < targetLayer.pageItems.length; j += 1) {
            try {
                var nm = String(targetLayer.pageItems[j].name);
                if (nm.indexOf("Register ") === 0 || nm.indexOf("Reg white") === 0) {
                    expanded = asp_unionBounds(expanded, targetLayer.pageItems[j].visibleBounds);
                }
            } catch (eB) {}
        }
        doc.artboards[pass.artboardIndex].artboardRect = [
            expanded[0] - 3, expanded[1] + 3, expanded[2] + 3, expanded[3] - 3
        ];
    }
    return total;
}

function asp_createWhiteRegistrationRing(layer, cx, cy, outerD, innerD, fill, name) {
    var ring = layer.compoundPathItems.add();
    var outer = ring.pathItems.ellipse(cy + outerD / 2, cx - outerD / 2, outerD, outerD, false);
    var inner = ring.pathItems.ellipse(cy + innerD / 2, cx - innerD / 2, innerD, innerD, true);
    outer.stroked = false;
    outer.filled = true;
    outer.fillColor = fill;
    inner.stroked = false;
    inner.filled = true;
    inner.fillColor = fill;
    try { outer.evenodd = true; inner.evenodd = true; } catch (eRule) {}
    ring.name = name;
    return ring;
}

// Add registration marks around the ACTIVE artboard's artwork. The selected
// mode creates 0.25" black dots, 0.5" White rings with matching 0.25" center
// knockouts, or both. No gap between mark centers exceeds 12".
function asp_addRegistrationMarks(mode) {
    try {
        if (app.documents.length < 1) {
            return asp_reply({ ok: false, error: "No Illustrator document is open." });
        }
        asp_ensureJSON();
        var doc = app.activeDocument;
        mode = String(mode || "both").toLowerCase();
        if (mode !== "white" && mode !== "black" && mode !== "both") { mode = "both"; }
        var addWhite = mode === "white" || mode === "both";
        var addBlack = mode === "black" || mode === "both";

        var spot = null;
        if (addBlack) {
            spot = asp_findSpotByName(doc, "Register");
            if (!spot) {
                spot = doc.spots.add();
                spot.name = "Register";
                try { spot.colorType = ColorModel.SPOT; } catch (eT) {}
            }
            spot.color = asp_makeCmyk(0, 0, 0, 100);
        }

        var i;
        var layer = asp_getLayerByName(doc, "Register");
        var whiteLayer = asp_getLayerByName(doc, "White");
        if (addBlack && !layer) { layer = asp_getOrCreateLayer(doc, "Register"); }
        if (addWhite && !whiteLayer) { whiteLayer = asp_getOrCreateLayer(doc, "White"); }
        if (layer) { try { layer.visible = true; layer.locked = false; } catch (eL) {} }
        if (whiteLayer) { try { whiteLayer.visible = true; whiteLayer.locked = false; } catch (eW) {} }

        // Active artboard bounds.
        var idx = doc.artboards.getActiveArtboardIndex();
        var r = doc.artboards[idx].artboardRect; // [L, T, R, B], y-up
        var artBounds = asp_registrationArtBounds(doc, r);
        if (!artBounds) {
            return asp_reply({ ok: false, error: "No visible artwork or CutContour found on the active artboard." });
        }

        // Clear existing marks on this artboard (dots + their white backings).
        if (layer) {
            for (i = layer.pageItems.length - 1; i >= 0; i -= 1) {
                try { if (asp_centerInRect(layer.pageItems[i], r)) { layer.pageItems[i].remove(); } } catch (eR) {}
            }
        }
        if (whiteLayer) {
            for (i = whiteLayer.pageItems.length - 1; i >= 0; i -= 1) {
                try {
                    var wi = whiteLayer.pageItems[i];
                    if (String(wi.name).indexOf("Reg white") === 0 && asp_centerInRect(wi, r)) { wi.remove(); }
                } catch (eRW) {}
            }
        }

        var whiteFill = null;
        if (addWhite) {
            var whiteSpot = asp_findSpotByName(doc, "White");
            if (!whiteSpot) {
                whiteSpot = doc.spots.add();
                whiteSpot.name = "White";
                try { whiteSpot.colorType = ColorModel.SPOT; } catch (eST) {}
            }
            try { whiteSpot.colorType = ColorModel.SPOT; } catch (eST2) {}
            whiteSpot.color = asp_makeCmyk(10, 0, 0, 0);
            whiteFill = new SpotColor();
            whiteFill.spot = whiteSpot;
            whiteFill.tint = 100;
        }

        var offset = 0.5 * 72;
        var maxGap = 12 * 72;
        var d = 0.25 * 72;        // black dot diameter
        var dW = 0.5 * 72;        // white ring outer diameter
        var outerL = artBounds[0] - offset;
        var outerT = artBounds[1] + offset;
        var outerR = artBounds[2] + offset;
        var outerB = artBounds[3] - offset;
        var xs = asp_evenPositions(outerL, outerR, maxGap);
        var ys = asp_evenPositions(outerT, outerB, maxGap);
        var centers = [];
        for (i = 0; i < xs.length; i += 1) {
            centers.push([xs[i], outerT]);
            centers.push([xs[i], outerB]);
        }
        for (i = 1; i < ys.length - 1; i += 1) {
            centers.push([outerL, ys[i]]);
            centers.push([outerR, ys[i]]);
        }

        // Include the complete selected mark plus a small safety margin.
        var edge = (addWhite ? dW : d) / 2 + 3;
        var expandedSourceRect = [outerL - edge, outerT + edge, outerR + edge, outerB - edge];
        doc.artboards[idx].artboardRect = expandedSourceRect;

        var j;
        for (j = 0; j < centers.length; j += 1) {
            var cx = centers[j][0];
            var cy = centers[j][1];
            if (addWhite) {
                asp_createWhiteRegistrationRing(
                    whiteLayer, cx, cy, dW, d, whiteFill, "Reg white ring " + (j + 1)
                );
            }
            if (addBlack) {
                var c = layer.pathItems.ellipse(cy + d / 2, cx - d / 2, d, d);
                c.stroked = false;
                c.filled = true;
                var sc = new SpotColor();
                sc.spot = spot;
                sc.tint = 100;
                c.fillColor = sc;
                c.name = "Register " + (j + 1);
            }
        }

        // White plate behind, Register dots in front.
        if (whiteLayer) { try { whiteLayer.zOrder(ZOrderMethod.SENDTOBACK); } catch (eZW) {} }
        if (layer) { try { layer.zOrder(ZOrderMethod.BRINGTOFRONT); } catch (eZ) {} }
        var synced = asp_syncRegistrationMarksToSeparations(doc, r, expandedSourceRect);

        return asp_reply({
            ok: true,
            count: centers.length,
            mode: mode,
            modeLabel: mode === "white" ? "white registration ring(s)" :
                (mode === "black" ? "black registration dot(s)" : "white ring + black dot pair(s)"),
            synced: synced,
            artboard: idx + 1,
            artWidthIn: Math.round(Math.abs(artBounds[2] - artBounds[0]) / 72 * 100) / 100,
            artHeightIn: Math.round(Math.abs(artBounds[1] - artBounds[3]) / 72 * 100) / 100
        });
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
    var existing = asp_findPreviewArtboardIndex(doc);
    var baseRect = doc.artboards[0].artboardRect;
    var width = 720;
    var height = 520;
    var gap = 80;
    var rect;

    if (existing >= 0) {
        doc.artboards[existing].name = ASP_PREVIEW_ARTBOARD_NAME;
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

function asp_findPreviewArtboardIndex(doc) {
    var index = asp_findArtboardIndex(doc, ASP_PREVIEW_ARTBOARD_NAME);
    if (index < 0) {
        index = asp_findArtboardIndex(doc, ASP_LEGACY_PREVIEW_NAME);
    }
    return index;
}

function asp_preparePreviewLayer(doc) {
    var layer = asp_getLayerByName(doc, ASP_PREVIEW_LAYER_NAME);
    if (!layer) {
        layer = asp_getLayerByName(doc, ASP_LEGACY_PREVIEW_NAME);
    }

    if (!layer) {
        layer = doc.layers.add();
    }
    layer.name = ASP_PREVIEW_LAYER_NAME;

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

    asp_addText(targetLayer, "JPlak Preview", artRect[0] + 30, artRect[1] - 28, 18, asp_rgb(236, 236, 236));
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
        if (item.layer && asp_isPreviewName(item.layer.name)) {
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
            if (asp_isPreviewName(doc.layers[i].name)) {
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
    try { if (item.layer && asp_isPreviewName(item.layer.name)) { return; } } catch (le) {}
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
// eyeball the ink stack-up without JPlak asserting a fixed convention.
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
    try { if (item.layer && asp_isPreviewName(item.layer.name)) { return; } } catch (le) {}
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

    try { if (item.layer && asp_isPreviewName(item.layer.name)) { return; } } catch (le) {}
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
        // Skip JPlak's own generated artboards (alignment overlay, old preview)
        // so they're never counted as production sheets.
        if (String(name).indexOf(ASP_OVERLAY_ARTBOARD_NAME) === 0 ||
            asp_isPreviewPrefix(name) ||
            String(name).indexOf(ASP_SEP_PREFIX) === 0) { continue; }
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
        if (asp_isPreviewName(name) || name === ASP_OVERLAY_LAYER_NAME ||
            name === "Register" || name === "White" ||
            String(name).indexOf(ASP_SEP_PREFIX) === 0 || asp_isNamedSilhouette(name)) {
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
