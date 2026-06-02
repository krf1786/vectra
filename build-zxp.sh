#!/bin/bash
# build-zxp.sh - package Vectra into a signed .zxp for distribution (Win/Mac).
#
# Produces dist/vectra.zxp from a clean staging copy (only the files the
# extension needs — no .git, _stashed-render, build tooling, etc.).
#
# Requires Adobe's ZXPSignCmd and a signing cert. By default it looks for them
# under tools/ (gitignored). To (re)create a self-signed cert:
#   tools/ZXPSignCmd -selfSignedCert US Florida "Durante" "Vectra" \
#       vectra-signing-pass tools/vectra-cert.p12 -validityDays 3650
# Get ZXPSignCmd from: github.com/Adobe-CEP/CEP-Resources (ZXPSignCMD/4.1.3).

set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
TOOL="${ZXPSIGN:-$ROOT/tools/ZXPSignCmd}"
CERT="${ZXPCERT:-$ROOT/tools/vectra-cert.p12}"
PASS="${ZXPPASS:-vectra-signing-pass}"
STAGE="$ROOT/.zxp-stage"
OUT="$ROOT/dist/vectra.zxp"

if [ ! -x "$TOOL" ]; then echo "ZXPSignCmd not found at $TOOL" >&2; exit 1; fi
if [ ! -f "$CERT" ]; then echo "Signing cert not found at $CERT" >&2; exit 1; fi

echo "Staging files..."
rm -rf "$STAGE"
mkdir -p "$STAGE/CSXS" "$STAGE/js" "$STAGE/jsx" "$ROOT/dist"

cp "$ROOT/CSXS/manifest.xml" "$STAGE/CSXS/"
cp "$ROOT/index.html" "$ROOT/preflight.html" "$ROOT/styles.css" "$STAGE/"
cp "$ROOT/.debug" "$STAGE/" 2>/dev/null || true
cp "$ROOT/js/"*.js "$STAGE/js/"
cp "$ROOT/jsx/host.jsx" "$ROOT/jsx/json2.js" "$STAGE/jsx/"

echo "Signing..."
rm -f "$OUT"
"$TOOL" -sign "$STAGE" "$OUT" "$CERT" "$PASS" -tsa http://timestamp.digicert.com

rm -rf "$STAGE"
echo "Built: $OUT"
