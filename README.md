# Acrylic Stack Preview (CEP)

CEP extension for Adobe Illustrator that renders multi-layer acrylic plaques as
3D technical illustrations from your production files.

**Status:** v0.2.0 — CEP scaffold + working panel↔Illustrator bridge
(steps 1–2 of build plan). No scanner/renderer yet.

## Why CEP (not UXP)

As of 2026, Illustrator's UXP is internal to Adobe and not open to third-party
developers — UXP Developer Tool shows Illustrator as "App not supported." CEP is
the only public framework for third-party Illustrator panels today. It runs an
HTML/JS panel in an embedded Chromium webview that talks to Illustrator's
ExtendScript engine via the CSInterface bridge.

## What this version does

- Installs as a dockable panel: **Window → Extensions → Acrylic Stack Preview**
- "Ping Illustrator" button round-trips through the CSInterface bridge and
  returns the app name, version, active document, artboard count, layer count
- Proves the full pipeline works before we port the scanner/renderer logic

## Install (macOS, dev mode)

1. Unzip this folder somewhere stable (e.g. `~/dev/acrylic-stack-cep`).
   Don't run it from Downloads if you might delete it — the install symlinks
   to wherever it lives.
2. Open Terminal, `cd` into the folder, and run:

   ```bash
   ./install-macos.sh
   ```

   This:
   - Enables unsigned CEP extensions (`PlayerDebugMode` for CSXS 11 **and** 12 —
     Illustrator 29.5+/30.x uses CSXS.12)
   - Flushes the macOS preferences cache so it takes effect now
   - Symlinks this folder into `~/Library/Application Support/Adobe/CEP/extensions/`

3. **Fully quit** Illustrator (Cmd+Q) if it's open, then reopen it.
4. **Window → Extensions → Acrylic Stack Preview**
5. Click **Ping Illustrator**. You should see app/doc info appear.

## Troubleshooting

- **Panel not in the Extensions menu:** PlayerDebugMode didn't take. Re-run the
  install script and fully restart Illustrator. Confirm with:
  `defaults read com.adobe.CSXS.12 PlayerDebugMode` → should print `1`.
- **Panel loads but is blank / Ping does nothing:** open Chrome to
  <http://localhost:8088> to inspect the panel's console (the `.debug` file
  exposes it on port 8088). Check `~/Library/Logs/CSXS/` for load errors.
- **"Bridge error: host function not found":** host.jsx didn't load. The panel
  loads it on startup via `$.evalFile`; check the path in the debug console.

## Folder layout

```
acrylic-stack-cep/
├── CSXS/
│   └── manifest.xml      # host range [26.0,99.9], panel entry, CEF flags
├── index.html            # panel markup (bridge-test UI for now)
├── styles.css            # dark theme
├── js/
│   ├── CSInterface.js    # Adobe bridge library (v11, vendored)
│   └── main.js           # panel controller, evalScript calls
├── jsx/
│   ├── host.jsx          # ExtendScript — asp_ping() for now
│   └── json2.js          # JSON polyfill (used from step 3)
├── .debug                # remote-debug on port 8088
├── install-macos.sh      # debug mode + symlink installer
└── README.md
```

## Next steps (from build plan)

3. Port `scanDocument` into host.jsx, return stack model as JSON, list in panel
4. Per-layer config UI (thickness, substrate, 1st/2nd side, metallic, topcoat)
5. Renderer (iso / perspective / exploded) → new artboard
6. Persistence + PNG export

## Note on distribution

For shop-floor install on other Macs without Terminal steps, the production path
is packaging as a signed `.zxp` (via Adobe's ZXPSignCmd + a self-signed cert) and
installing with a tool like Anastasiy's Extension Manager / ZXPInstaller. We'll
tackle that after the tool works. This unresolved-distribution problem is the
same one you hit with JobFolderCreator — noted for later.
