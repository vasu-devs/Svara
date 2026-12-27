#!/usr/bin/env bash
# Package the same tested payload. System installs do not depend on FUSE.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
work=$(dirname "$(realpath "$1")")
version=$(python3 -B -c 'from mywhisper import __version__; print(__version__)')
sed "s/@version@/$version/" desktop/linux/nfpm.yaml > "$work/nfpm.yaml"
sed 's|^Exec=AppRun|Exec=/opt/svara/AppRun|' desktop/linux/svara.desktop > "$work/svara.desktop"
desktop-file-validate "$work/svara.desktop"
cd "$work"
for format in deb rpm archlinux; do
    ext=$format
    if [ "$format" = archlinux ]; then ext=pkg.tar.zst; fi
    GOMAXPROCS=2 nfpm package --packager "$format" --config nfpm.yaml \
        --target "$root/dist/Svara-Linux-x64.$ext"
done
(cd "$root/dist" && sha256sum Svara-Linux-x64.{AppImage,deb,rpm,pkg.tar.zst})
