"""Create the static browser TeX distribution from the pinned upstream release.

Usage: python3 scripts/prepare_tikz_engine.py mp-tikz-wasm-0.5.1.tar.gz
Release URL and corresponding source are documented in tikz/tex-engine/SOURCE.md.
"""
import gzip
import hashlib
import json
import shutil
import struct
import sys
import tarfile
import tempfile
from pathlib import Path

archive = Path(sys.argv[1])
expected = 'af79f8cab30248a36e0ac88a859a8f733d8eb02443c7f66d75a716fd08cdb077'
if hashlib.sha256(archive.read_bytes()).hexdigest() != expected:
    sys.exit('Unexpected release checksum')
dest = Path(__file__).resolve().parents[1] / 'tikz/tex-engine'
dest.mkdir(exist_ok=True)
with tempfile.TemporaryDirectory() as temp:
    with tarfile.open(archive) as tar:
        tar.extractall(temp, filter='data')
    release = Path(temp) / 'mp-tikz-wasm-0.5.1'
    dist = release / 'dist'
    for name in ['LICENSE', 'NOTICE.md']:
        shutil.copyfile(release / name, dest / name)
    shutil.copytree(release / 'licenses', dest / 'licenses', dirs_exist_ok=True)
    for path in dist.rglob('*.js'):
        if 'bundles' in path.parts or path.name in {'cli.js','auto.js','prerender.js'}:
            continue
        target = dest / path.relative_to(dist)
        target.parent.mkdir(exist_ok=True)
        shutil.copyfile(path, target)
    for module in ['mplib','tex','dvisvgm']:
        for suffix in ['mjs','wasm']:
            name = f'{module}.{suffix}'
            shutil.copyfile(dist / name, dest / name)
    # One compressed download avoids thousands of tiny network requests, works in
    # offline caches and keeps TeX assets outside the static site's template parser.
    records, payload = {}, bytearray()
    for name in ['core','cm-tfm','cm-type1','tex-plain','latex-core','latex-extra','lm-fonts','ps-fonts']:
        for path in sorted((dist / 'bundles' / name).rglob('*')):
            if path.is_file():
                data = path.read_bytes()
                records[str(path.relative_to(dist / 'bundles'))] = [len(payload),len(data)]
                payload.extend(data)
    header = json.dumps(records, separators=(',',':')).encode()
    with (dest / 'texmf.pack.gz').open('wb') as target, gzip.GzipFile(fileobj=target,mode='wb',mtime=0) as packed:
        packed.write(struct.pack('<I',len(header))); packed.write(header); packed.write(payload)
