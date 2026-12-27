#!/usr/bin/env bash
# Build with a managed, relocatable CPython. Never copy an existing virtualenv,
# user settings, speech recordings or model weights into the image.
set -euo pipefail
cd "$(dirname "$0")/../.."
root=$PWD
test "$(uname -sm)" = "Linux x86_64"
node -e 'let [a,b]=process.versions.node.split(".").map(Number); if(a!==22 || b<15) throw Error("Use Node 22.15 or newer in the 22.x series")'
out=${SVARA_BUILD_DIR:-$root/build/appimage}
mkdir -p "$out/tools" "$root/dist"
out=$(realpath "$out")
work=$(mktemp -d "$out/stage.XXXXXXXX")
app=$work/Svara.AppDir
usr=$app/usr
pkg=$usr/svara
tools=$out/tools
mkdir -p "$usr/bin" "$pkg/desktop" "$pkg/notices" "$work/src"
echo "Staging $work"
export UV_CONCURRENT_BUILDS=1 MAKEFLAGS=-j2 NODE_OPTIONS=--max-old-space-size=4096
fetch() {
    local file="$tools/$1"
    if [[ ! -f "$file" ]]; then
        curl -fLsS --retry 2 "$2" -o "$file.part"
        mv "$file.part" "$file"
    fi
    printf '%s  %s\n' "$3" "$file" | sha256sum --check
}
fetch appimagetool https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-x86_64.AppImage \
    e8c1169c4af66c3184d7ee110713d4be04befe671fa358e2c1591ee840553b03
fetch runtime https://github.com/AppImage/type2-runtime/releases/download/continuous/runtime-x86_64 \
    617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46
fetch portaudio.tgz https://files.portaudio.com/archives/pa_stable_v190700_20210406.tgz \
    47efbf42c77c19a05d22e627d42873e991ec0c1357219c0d74ce6a2948cb2def
fetch wl-clipboard.tgz https://github.com/bugaevc/wl-clipboard/archive/refs/tags/v2.2.1.tar.gz \
    6eb8081207fb5581d1d82c4bcd9587205a31a3d47bea3ebeb7f41aa1143783eb
fetch nfpm.tgz https://github.com/goreleaser/nfpm/releases/download/v2.49.2/nfpm_2.49.2_Linux_x86_64.tar.gz \
    494554fc9105c0bcea5c5e8e6cb9b4ac155ff5b22f27501c9e9e8d8803ca1c15
tar -xzf "$tools/nfpm.tgz" -C "$tools" nfpm
chmod +x "$tools/appimagetool"

# Only use the standard library from uv's standalone CPython distribution.
uv python install --no-bin --install-dir "$tools/python" 3.12.15
py=$tools/python/cpython-3.12.15-linux-x86_64-gnu
install -m755 "$py/bin/python3.12" "$usr/bin/"
rsync -a --exclude=site-packages --exclude=__pycache__ --exclude='*.pyc' "$py/lib/" "$usr/lib/"
site=$usr/lib/python3.12/site-packages
uv pip install --python "$py/bin/python3.12" --target "$site" \
    --link-mode copy -r desktop/linux/requirements.txt

# Build the ALSA backend without a JACK daemon dependency. Load this exact
# library even on systems without an ldconfig entry or C compiler.
tar -xzf "$tools/portaudio.tgz" -C "$work/src"
(
    cd "$work/src/portaudio"
    CFLAGS="-O2 -std=gnu11" ./configure --disable-static --without-jack --without-oss --with-alsa
    make -j2 lib/libportaudio.la
    install -m755 lib/.libs/libportaudio.so.2 "$site/"
    cp LICENSE.txt "$pkg/notices/PortAudio-LICENSE"
)
sed -i 's|_libname = _find_library(_libname)|_libname = _os.path.join(_os.path.dirname(__file__), "libportaudio.so.2")|' "$site/sounddevice.py"
grep -q 'libportaudio.so.2' "$site/sounddevice.py"
# Build-time console scripts include absolute interpreter paths.
mv "$site/bin" "$work/python-tools"

tar -xzf "$tools/wl-clipboard.tgz" -C "$work/src"
(
    cd "$work/src/wl-clipboard-2.2.1"
    uvx --from meson==1.9.2 meson setup out --buildtype=release
    ninja -C out -j2
    install -m755 out/src/wl-copy out/src/wl-paste "$usr/bin/"
    cp COPYING "$pkg/notices/wl-clipboard-COPYING"
    cp "$tools/wl-clipboard.tgz" "$pkg/notices/"
)

# The Python live backend resolves engine/ relative to the packaged source.
git ls-files -z -- mywhisper engine | tar -cf - --null -T - | tar -xf - -C "$pkg"
cp desktop/launch.py desktop/prepare.py "$pkg/desktop/"
cp desktop/linux/entry.py desktop/linux/window.py desktop/linux/config-linux.yaml "$pkg/"
cp LICENSE "$pkg/notices/"
cp engine/NOTICE.md "$pkg/notices/engine-NOTICE.md"
cp engine/vendor/t3code/LICENSE "$pkg/notices/T3-LICENSE"
cp engine/vendor/hex/LICENSE "$pkg/notices/Hex-LICENSE"
node=$(node -p process.execPath)
install -m755 "$node" "$usr/bin/node"
cp "$(dirname "$node")/../LICENSE" "$pkg/notices/Node-LICENSE"
(
    cd "$pkg/engine"
    export ONNXRUNTIME_NODE_INSTALL=skip
    npm ci --no-audit --no-fund --include=dev
    npm run build
    for module in effect @effect/platform-node yauzl pend; do
        for license in node_modules/"$module"/LICENSE*; do
            cp "$license" "$pkg/notices/${module//\//-}-$(basename "$license")"
        done
    done
    npm prune --omit=dev --no-save --no-audit --no-fund
    # Keep only the native ONNX binaries for this target in the AppDir.
    mv node_modules/onnxruntime-node/bin/napi-v6 "$work/onnx"
    mkdir -p node_modules/onnxruntime-node/bin/napi-v6/linux
    mv "$work/onnx/linux/x64" node_modules/onnxruntime-node/bin/napi-v6/linux/
)
install -m755 desktop/linux/AppRun "$app/"
cp desktop/linux/svara.desktop "$app/"
cp assets/icon.png "$app/svara.png"
ln -s svara.png "$app/.DirIcon"
image=$work/Svara-Linux-x64.AppImage
ARCH=x86_64 "$tools/appimagetool" --appimage-extract-and-run --runtime-file "$tools/runtime" \
    --mksquashfs-opt=-processors --mksquashfs-opt=2 "$app" "$image"
# Exercise the actual artifact in the same path a non-FUSE system can use.
"$py/bin/python3.12" desktop/verify.py "$image" --appimage-extract-and-run
cp "$image" "$root/dist/"
(cd "$root/dist" && sha256sum Svara-Linux-x64.AppImage | tee Svara-Linux-x64.AppImage.sha256)
PATH="$tools:$PATH" bash desktop/linux/packages.sh "$app"
