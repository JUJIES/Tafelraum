# Local Mac library checks

Use a trusted [Development build](DEVELOPMENT_MAC.md) on Apple Silicon with
Xcode tools. Run the blocks in order in a fresh Bash shell at the repository
root. Set `APP` to the absolute path of the Development app. Only the copy
will be modified. Keep it private and discard the scratch directory afterwards.

```bash
set -eu
root=$PWD
node scripts/check-distribution.mjs public
codesign --verify --deep --strict "${APP:?}"
cd "$(mktemp -d /private/tmp/tr-check.XXXXXX)"
mkdir home
cp -R "$APP" Copy.app
res="$PWD/Copy.app/Contents/Resources/desktop-resources"
rt="$res/experiments/agent-integration/runtime"
v="$rt/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-resources/voice"
src="$res/runtime/licenses/assistant/sources"
f="$res/runtime/licenses/ffmpeg"
shasum -a 256 "$src"/{proxy-libintl,glib}-*.tar.* "$f"/*.tar.*
```

Compare the digests with `$v/sources.json` and `$f/README.txt` before extraction.

## Voice host

Build proxy-libintl using the stub mode and Darwin versions from its
meson.build. A constructor proves that the host loads the replacement.
Ad hoc signing the copied host replaces its original hardened signature.

```bash
tar xf "$src/proxy-libintl-0.5.tar.gz"
cat > probe.c <<'EOF'
#include <stdio.h>
__attribute__((constructor)) static void proof(void){fputs("relinked proxy loaded\n", stderr);}
EOF
clang -dynamiclib -DSTUB_ONLY proxy-libintl-0.5/libintl.c probe.c \
  -install_name @rpath/libintl.8.dylib -compatibility_version 10 \
  -current_version 10.5 -o libintl.8.dylib
cp libintl.8.dylib "$v/lib/"
codesign --force -s - "$v/lib/libintl.8.dylib"
codesign --force -s - "$v/bin/codex-voice-host"
HOME="$PWD/home" "$v/bin/codex-voice-host" </dev/null 2>voice.log
grep 'relinked proxy loaded' voice.log
```

## Static MP3 encoder

Rebuild both programs, add a diagnostic constructor to LAME and force a
fresh link. The existing loopback test uses synthetic PCM and a mock server.

```bash
tar xf "$f/ffmpeg-9.1.tar.xz"
tar xf "$f/lame-3.100.tar.gz"
(cd ffmpeg-9.1 && sh "$f/build-chat-ffmpeg.sh")
printf '\n' >> lame-3.100/libmp3lame/lame.c
sed 's/relinked proxy/relinked LAME/' probe.c >> lame-3.100/libmp3lame/lame.c
(
  export PATH=/usr/bin:/bin MACOSX_DEPLOYMENT_TARGET=12.0
  (cd lame-3.100 && make -j4 && make install)
  (cd ffmpeg-9.1 && rm ffmpeg_g && make -j4 ffmpeg)
)
cp ffmpeg-9.1/{ffmpeg,ffprobe} "$rt/media/"
"$rt/media/ffmpeg" -version >version.log 2>&1
grep 'relinked LAME loaded' version.log
"$res/runtime/node" "$root/scripts/check-chat-ffmpeg.mjs" "$res"
```

## Liberation Sans

The optional verifier checks hashes before parsing the Debian binary package.
Use a temporary Python environment with fontTools 4.60.1 and Brotli.
The expected result is 675 glyphs with zero outline or hint differences.

```bash
/usr/bin/python3 -m venv py
py/bin/pip install fonttools==4.60.1 brotli
font="$res/web/fonts/Liberation/LiberationSans-Regular.woff2"
evidence="$res/web/licenses/excalidraw/fonts/Liberation/source/SOURCE_EVIDENCE.json"
curl -fsSL "$(node -p 'require(process.argv[1]).binaryPackage.url' "$evidence")" -o font.deb
py/bin/python "$root/scripts/verify-liberation-source.py" \
  --font "$font" --evidence "$evidence" --debian-package font.deb
```

Optional local replacement test with the project's Playwright and WebKit
installed. Read the WOFF2 directly from the copied resources before and
after changing the advance width of A. Ten As at 100 px should go from
about 667 to 1000 px. Never distribute this modified font.

```bash
measure() {
  node - "$root" "$font" <<'JS'
const {webkit} = require(process.argv[2]+'/prototypes/surface-shell-a-b/node_modules/playwright');
(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    const data = require('fs').readFileSync(process.argv[3]).toString('base64');
    console.log(await page.evaluate(async bytes => {
      const font = await new FontFace('Proof', 'url(data:font/woff2;base64,'+bytes+')').load();
      document.fonts.add(font);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = '100px Proof';
      return ctx.measureText('AAAAAAAAAA').width;
    }, data));
  } finally { await browser.close(); }
})();
JS
}
measure
py/bin/python - "$font" <<'PY'
from fontTools.ttLib import TTFont
import sys
font = TTFont(sys.argv[1])
font["hmtx"]["A"] = (2048, 0)
font.save("proof.woff2")
PY
cp proof.woff2 "$font"
measure
```

## Additional GLib replacement and final verification

Use pkg-config with PCRE2 and libffi available. Meson takes the bundled
proxy-libintl as a local subproject. Only GModule replaces a library in
this step. It continues to use the original GLib core in the copy.

```bash
py/bin/pip install meson==1.11.2 ninja==1.13.2
tar xf "$src/glib-2.88.3.tar.xz"
cp -R proxy-libintl-0.5 glib-2.88.3/subprojects/
sed 's/relinked proxy/relinked GModule/' probe.c >> glib-2.88.3/gmodule/gmodule.c
(
  export PATH="$PWD/py/bin:$PATH"
  meson setup gb glib-2.88.3 --wrap-mode=nodownload -Dtests=false \
    -Dinstalled_tests=false -Dnls=disabled -Ddocumentation=false \
    -Dintrospection=disabled -Dlibmount=disabled -Dselinux=disabled -Dxattr=false
  ninja -C gb -j4 gmodule/libgmodule-2.0.0.dylib
)
m="$v/lib/libgmodule-2.0.0.dylib"
cp gb/gmodule/libgmodule-2.0.0.dylib "$m"
install_name_tool -change @rpath/libglib-2.0.0.dylib @loader_path/libglib-2.0.0.dylib "$m"
codesign --force -s - "$m"
HOME="$PWD/home" "$v/bin/codex-voice-host" </dev/null 2>voice.log
grep 'relinked proxy loaded' voice.log
grep 'relinked GModule loaded' voice.log
codesign --force -s - Copy.app
codesign --verify --deep --strict Copy.app
codesign --verify --deep --strict "$APP"
```

These checks cover direct host loading at EOF, a local media round trip,
WebKit font metrics and ad hoc signature verification. They leave live
voice, other libraries and plugins, full app startup, FontForge reproduction,
PGP verification, notarized builds and legal approval open. Keep original
manifests for reference. Modified copies no longer match their release hashes.
