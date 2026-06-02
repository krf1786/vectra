# Installing Vectra on Windows (or Mac)

You received a file named **`vectra.zxp`**. That's the whole plugin in one
signed package. Install it with a free installer — no folder hunting, no
registry edits.

## Steps

1. **Download a ZXP installer** (either works, both free):
   - **ZXP/UXP Installer** — https://aescripts.com/learn/zxp-installer/  (or search "ZXP Installer")
   - or **Anastasiy's Extension Manager** — https://install.anastasiy.com/

2. **Quit Illustrator** if it's open.

3. **Open the installer** and **drag `vectra.zxp` onto it** (or use its
   "Install" button and pick the file).
   - If it warns that the publisher is **unverified / self-signed**, that's
     expected — choose to install anyway. (The package is signed, just not by a
     paid certificate authority.)

4. **Open Illustrator** → menu **Window → Extensions → Vectra**.
   (There's also **Window → Extensions → Vectra Preflight**, a standalone
   preflight-only panel.)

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
