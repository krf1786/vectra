# Installing Vectra on Windows (or Mac)

You received a file named **`vectra.zxp`**. That's the whole plugin in one
signed package. Install it with a free installer — no folder hunting, no
registry edits.

## Easiest: run the installer script (no extra tools)

1. Put **`install-windows.bat`** in the **same folder** as **`vectra.zxp`**.
2. **Double-click `install-windows.bat`.** It installs Vectra for your user and
   enables the setting Illustrator needs. (No admin rights required. If Windows
   SmartScreen warns about the .bat, choose "More info → Run anyway".)
3. **Quit and reopen Illustrator** → **Window → Extensions → Vectra**.

## Or: use a ZXP installer

Use **Anastasiy's Extension Manager** — https://install.anastasiy.com/
(reliable with this package). Install it, then drag `vectra.zxp` onto it.

> Avoid the "ZXP Installer" by Elements — it's known to reject valid `.zxp`
> files with "could not parse the .zxp file." Anastasiy's manager works.

If it warns the publisher is **unverified / self-signed**, that's expected —
install anyway. (The package is signed, just not by a paid certificate
authority.) Then **Window → Extensions → Vectra**.

There's also a standalone **Window → Extensions → Vectra Preflight** panel.

## Requirements
- Adobe Illustrator **2022 or newer** (CC).
- Works the same on Windows and macOS.

## Troubleshooting
- **Panel is blank or "not loaded":** fully quit Illustrator (not just close the
  panel) and reopen. If it persists, reinstall the .zxp.
- **"Ping" works but Scan errors:** tell the developer the exact message — the
  panel reports specific paths/causes so it's quick to diagnose.
- **Can't find it in the Extensions menu:** make sure the install reported
  success and that you restarted Illustrator.

## Uninstall
Use the same ZXP installer's "Remove/Uninstall" list, or delete the
`com.durante.acrylic-stack-cep` folder from:
`C:\Users\<you>\AppData\Roaming\Adobe\CEP\extensions\`
