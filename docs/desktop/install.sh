#!/bin/bash
# Installs or updates Tinker. Run it again at any time to get the newest version.
# It downloads Electron (the engine VS Code also uses) from its official GitHub page, checks it, and adds Tinker to it.
set -euo pipefail
main() {
  local from="${TINKER_FROM:-https://carlos98-1.github.io/tinker/desktop}" electron="45.8.3" app_sum="a2334fed09dfa8114822c827de546dda12a6c7e2721e3647d536706689e41104" sum arch major
  stop() { echo; echo "Tinker was not installed: $1" >&2; exit 1; }
  [ "$(uname)" = Darwin ] || stop "this installer is for Macs."
  major="$(sw_vers -productVersion | cut -d. -f1)"; [ "$major" -ge 13 ] || stop "it needs macOS 13 or newer."
  if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = 1 ]; then arch=arm64 sum="84f1ec67f762bcdefc201c230cbbf289259e9e095ff7327094f6a3c9776a9cb2"; else arch=x64 sum="f95e531c5e2c6ecc4f867b9b8f3e5d636115e4f4cd55b34acc74ff43e6119a5b"; fi

  local dest=/Applications; [ -w "$dest" ] || { dest="$HOME/Applications"; mkdir -p "$dest"; }
  local app="$dest/Tinker.app"
  if [ -e "$app" ] && [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Contents/Info.plist" 2>/dev/null)" != io.github.carlos98-1.tinker ]; then
    stop "there is already a different app called Tinker in $dest. Rename or remove it, then try again."
  fi
  # When Tinker updates itself, it stays open until everything is ready. TINKER_PID is the copy to wait for.
  if [ -z "${TINKER_PID:-}" ] && pgrep -f "$app/Contents/MacOS/Tinker" >/dev/null; then stop "Tinker is open. Quit it with Cmd+Q, then try again."; fi

  work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
  # The engine rarely changes, so an update reuses the one in the installed app if it is the right one and undamaged.
  local reuse="" have="$app/Contents/Frameworks/Electron Framework.framework/Resources/Info.plist"
  if [ "$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$have" 2>/dev/null)" = "$electron" ] && file "$app/Contents/MacOS/Tinker" | grep -q "${arch/x64/x86_64}" && codesign --verify --deep --strict "$app" 2>/dev/null; then reuse=1; fi
  if [ -n "$reuse" ]; then echo "Downloading the new version..."; else echo "Downloading Tinker (about 130 MB)..."; fi
  curl -fsSL "$from/tinker-app.tar.gz?v=${app_sum:0:12}" -o "$work/app.tar.gz" || stop "the download failed. Check your internet connection."
  [ -n "$reuse" ] || curl -fL --progress-bar "https://github.com/electron/electron/releases/download/v$electron/electron-v$electron-darwin-$arch.zip" -o "$work/electron.zip" || stop "the download failed. Check your internet connection."
  echo "$app_sum  $work/app.tar.gz" | shasum -a 256 -c - >/dev/null 2>&1 || stop "a download was damaged. Wait a few minutes and try again."
  [ -n "$reuse" ] || echo "$sum  $work/electron.zip" | shasum -a 256 -c - >/dev/null 2>&1 || stop "a download was damaged. Try again."

  echo "Setting it up..."
  if [ -n "$reuse" ]; then ditto "$app" "$work/out/Electron.app"; rm -rf "$work/out/Electron.app/Contents/Resources/app"; else ditto -x -k "$work/electron.zip" "$work/out"; fi
  local new="$work/out/Electron.app" plist="$work/out/Electron.app/Contents/Info.plist"
  mkdir "$new/Contents/Resources/app"
  tar -xzf "$work/app.tar.gz" -C "$new/Contents/Resources/app"
  rm -f "$new/Contents/Resources/default_app.asar" "$new/Contents/Resources/electron.icns"
  mv "$new/Contents/Resources/app/icon.icns" "$new/Contents/Resources/tinker.icns"
  [ -n "$reuse" ] || mv "$new/Contents/MacOS/Electron" "$new/Contents/MacOS/Tinker"
  set_key() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$plist" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$plist"; }
  set_key CFBundleName Tinker; set_key CFBundleDisplayName Tinker; set_key CFBundleExecutable Tinker
  set_key CFBundleIconFile tinker.icns; set_key CFBundleIdentifier io.github.carlos98-1.tinker
  set_key CFBundleShortVersionString 1.10.0; set_key CFBundleVersion 1.10.0
  /usr/libexec/PlistBuddy -c "Delete :ElectronAsarIntegrity" "$plist" 2>/dev/null || true
  # A signature made on this Mac. Apple silicon won't start an app without one.
  codesign --force --deep --sign - "$new" 2>/dev/null || stop "your Mac could not sign the app."
  if [ -n "${TINKER_PID:-}" ]; then
    echo READY
    while kill -0 "$TINKER_PID" 2>/dev/null; do sleep 0.3; done
  fi
  # The old copy is only removed once the new one is in place.
  local old="$dest/.Tinker-old.app" next="$dest/.Tinker-new.app"
  rm -rf "$old" "$next"
  ditto "$new" "$next" || stop "there was no room or no permission to write to $dest."
  if [ -e "$app" ]; then mv "$app" "$old" || { rm -rf "$next"; stop "your Mac didn't allow the old copy to be replaced."; }; fi
  mv "$next" "$app" || { [ ! -e "$old" ] || mv "$old" "$app"; stop "the new copy could not be put in place."; }
  rm -rf "$old"
  # Make the Finder and the Dock notice a new icon.
  touch "$app"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app" 2>/dev/null || true
  echo "Done. Tinker is in $dest."
  [ -n "${TINKER_NO_OPEN:-}" ] || open "$app"
}
main
