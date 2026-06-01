#!/bin/bash
# install-macos.sh - set CEP debug mode and copy this extension for development.
# Safe to re-run. Requires no sudo.

set -e

EXT_ID="com.durante.acrylic-stack-cep"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
CEP_DIR="$HOME/Library/Application Support/Adobe/CEP/extensions"
INSTALL_DIR="$CEP_DIR/$EXT_ID"

case "$SRC_DIR" in
  /Users/*) ;;
  *) echo "Refusing unexpected source path: $SRC_DIR" >&2; exit 1 ;;
esac

case "$INSTALL_DIR" in
  /Users/*/Library/Application\ Support/Adobe/CEP/extensions/com.durante.acrylic-stack-cep) ;;
  *) echo "Refusing unexpected install path: $INSTALL_DIR" >&2; exit 1 ;;
esac

if [ -z "$SRC_DIR" ] || [ "$SRC_DIR" = "/" ] || [ "$SRC_DIR" = "$HOME" ]; then
  echo "Refusing unsafe source path: $SRC_DIR" >&2
  exit 1
fi

if [ -z "$INSTALL_DIR" ] || [ "$INSTALL_DIR" = "/" ] || [ "$INSTALL_DIR" = "$HOME" ]; then
  echo "Refusing unsafe install path: $INSTALL_DIR" >&2
  exit 1
fi

echo "Acrylic Stack Preview - CEP dev install"
echo "Source: $SRC_DIR"
echo

# 1) Enable unsigned/dev extensions. Illustrator 29.5+ uses CSXS.12;
#    older builds use CSXS.11. Set both so this works regardless.
echo "Enabling PlayerDebugMode (CSXS.11 and CSXS.12)..."
defaults write com.adobe.CSXS.12 PlayerDebugMode 1
defaults write com.adobe.CSXS.11 PlayerDebugMode 1

# Optional: bump log level to Info to aid debugging (comment out if noisy).
defaults write com.adobe.CSXS.12 LogLevel 4 2>/dev/null || true

# 2) Flush the preferences cache so the change takes effect immediately.
echo "Flushing preferences cache..."
killall -u "$(whoami)" cfprefsd 2>/dev/null || true

# 3) Copy the extension into the user CEP extensions folder. Recent macOS/CEP
#    combinations can fail to follow symlinked extensions reliably.
echo "Copying extension..."

# Final guard immediately before any destructive op: INSTALL_DIR must be a
# non-empty path that ends in the exact extension id and is not / or $HOME.
INSTALL_BASENAME="$(basename "$INSTALL_DIR")"
if [ -z "$INSTALL_DIR" ] || [ "$INSTALL_DIR" = "/" ] || [ "$INSTALL_DIR" = "$HOME" ] || [ "$INSTALL_BASENAME" != "$EXT_ID" ]; then
  echo "Refusing to remove/copy unsafe install path: '$INSTALL_DIR'" >&2
  exit 1
fi
if [ -z "$SRC_DIR" ] || [ "$SRC_DIR" = "/" ] || [ "$SRC_DIR" = "$HOME" ]; then
  echo "Refusing to copy from unsafe source path: '$SRC_DIR'" >&2
  exit 1
fi

mkdir -p "$CEP_DIR"
if [ -L "$INSTALL_DIR" ]; then
  echo "  Existing symlink found — removing the link (not its target)."
  rm "$INSTALL_DIR"
elif [ -d "$INSTALL_DIR" ]; then
  echo "  Existing install found — removing it first."
  rm -rf "$INSTALL_DIR"
elif [ -e "$INSTALL_DIR" ]; then
  echo "  Existing file at install path — removing it first."
  rm "$INSTALL_DIR"
fi
mkdir -p "$INSTALL_DIR"
# Copy contents including dotfiles (e.g. .debug). The /. suffix copies the
# directory's contents rather than nesting the directory.
cp -R "$SRC_DIR"/. "$INSTALL_DIR"/
xattr -dr com.apple.quarantine "$INSTALL_DIR" 2>/dev/null || true
echo "  Installed: $INSTALL_DIR"

echo
echo "Done."
echo "Next:"
echo "  1) Fully quit Illustrator if it's running (Cmd+Q)."
echo "  2) Reopen Illustrator."
echo "  3) Window > Extensions > Acrylic Stack Preview"
echo
echo "If the panel is blank, open http://localhost:8088 in Chrome to debug,"
echo "or check logs in ~/Library/Logs/CSXS/."
