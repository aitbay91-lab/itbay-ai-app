#!/usr/bin/env bash
set -euo pipefail
out="${1:-_site}"
mkdir -p "$out/runtime/wllama" "$out/runtime/wllama-compat"
for f in recovery.css recovery.html recovery-app.js recovery-crypto.js recovery-storage.js recovery.webmanifest index.html style.css app.js core.js model-local.js sw.js manifest.webmanifest icon.png icon-512.png; do cp "$f" "$out/$f"; done
touch "$out/.nojekyll"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fLSs --retry 2 --connect-timeout 20 --max-time 100 https://registry.npmjs.org/@wllama/wllama/-/wllama-4.1.0.tgz -o "$tmp/main.tgz"
curl -fLSs --retry 2 --connect-timeout 20 --max-time 100 https://registry.npmjs.org/@wllama/wllama-compat/-/wllama-compat-4.1.0.tgz -o "$tmp/compat.tgz"
printf '%s  %s\n' df8a6c894a2584247534c8a83f92a8b4e0633ad290c84964c4577caac3de366f "$tmp/main.tgz" 9a487cb990da45084a835a871cb8860f87858b0876e55aef06138d6b369a8da2 "$tmp/compat.tgz" | sha256sum -c -
mkdir "$tmp/main" "$tmp/compat"
tar -xzf "$tmp/main.tgz" -C "$tmp/main"
tar -xzf "$tmp/compat.tgz" -C "$tmp/compat"
cp "$tmp/main/package/esm/index.js" "$out/runtime/wllama/index.js"
cp "$tmp/main/package/esm/wasm/wllama.wasm" "$out/runtime/wllama/wllama.wasm"
cp "$tmp/compat/package/wasm/wllama.wasm" "$out/runtime/wllama-compat/wllama.wasm"
# Preserve upstream license notices, if present.
for x in "$tmp/main/package/LICENSE" "$tmp/compat/package/LICENSE"; do if [ -f "$x" ]; then cat "$x" >> "$out/runtime/WLLAMA-LICENSE.txt"; fi; done
base='https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/12145bd1d629190a4d44254073650877954d02c9'
sha='7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed'
curl -fLSs --retry 1 --connect-timeout 20 --max-time 240 "$base/qwen2.5-0.5b-instruct-q4_0.gguf" -o "$tmp/qwen.gguf"
printf '%s  %s\n' "$sha" "$tmp/qwen.gguf" | sha256sum -c -
mv "$tmp/qwen.gguf" "$out/runtime/qwen-q4.gguf"
curl -fLSs --connect-timeout 15 --max-time 45 "$base/LICENSE" -o "$out/runtime/QWEN-LICENSE.txt"
python - "$out/runtime" "$sha" <<'PY'
from pathlib import Path
import sys,json,hashlib
p=Path(sys.argv[1])
m={'runtime':'4.1.0','modelAvailable':True,'sha256':sys.argv[2],'bytes':(p/'qwen-q4.gguf').stat().st_size,'model':'Qwen2.5-0.5B-Instruct Q4_0','license':'Apache-2.0'}
parts=p/'parts'
parts.mkdir(exist_ok=True)
m['parts']=[]
with (p/'qwen-q4.gguf').open('rb') as f:
    i=0
    while data:=f.read(8*1024*1024):
        name=f'part-{i:03}.bin'
        (parts/name).write_bytes(data)
        m['parts'].append({'name':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
        i+=1
assert sum(x['bytes'] for x in m['parts'])==m['bytes']
(p/'model-manifest.json').write_text(json.dumps(m))
PY
du -sh "$out"
