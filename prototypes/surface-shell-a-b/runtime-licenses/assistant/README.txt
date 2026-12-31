Tafelraum macOS — assistant runtime notices

Codex 0.180.0 (Apache-2.0) is distributed as a separate program.
Original LICENSE, NOTICE and third_party/voice build scripts:
https://github.com/openai/codex/tree/cc8ab2ea5654c15673ca3095fee461c88429a0c3
voice-build.tar.gz contains the unmodified third_party/voice subtree.
To reproduce it with macOS tar, download the source archive at that commit
(SHA-256 d99c99c008e5d5614a81bc0495a4c80a97d1c1dc6ab884bf44245ea526756245)
and run tar -czf voice-build.tar.gz --include 'codex-*/third_party/voice/*' @codex.tar.gz
Read third_party/voice/README.md and NOTICE.md for build and replacement notes.
The voice directory contains the original manifest, library licences and
source pins. Extract the source archives in sources/ with tar -xf.
The supplied libraries remain dynamically linked. A replacement must have
a compatible interface and satisfy macOS signing requirements.
Ratatui https://github.com/ratatui/ratatui/blob/6db589aae4b03d43382bbebc1c85b706ca4a25a6/LICENSE
ripgrep https://github.com/BurntSushi/ripgrep/blob/16.0.0/LICENSE-MIT

CPython 3.12.16 for aarch64-apple-darwin, release 20261124
https://github.com/astral-sh/python-build-standalone/releases/tag/20261124
The helper uses install_only_stripped. Its Python licence is also next
to the executable. python/licenses contains the CPython text and the
extension dependency notices from python/licenses in the pgo+lto-full
archive (SHA-256 81b62b65b488903f24d434af2f36160f3c91e87a315dca89b2445ab0130d3705).
See build_info.extensions in that release's python/PYTHON.json. Inclusion
of a notice does not imply that every optional extension is enabled.
