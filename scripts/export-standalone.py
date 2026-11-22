#!/usr/bin/env python3
"""Export the current prototype and its assets as one offline HTML file."""
from pathlib import Path
import base64
import json
import re

root = Path(__file__).resolve().parents[1]
source = (root / 'index.html').read_text()
assets = {}
for kind, folder, extension, mime in [
    ('fabric', 'fabrics', 'webp', 'image/webp'),
    ('supplier', 'suppliers', 'svg', 'image/svg+xml'),
]:
    for path in sorted((root / 'assets' / folder).glob(f'*.{extension}')):
        assets[f'{kind}:{path.stem}'] = f'data:{mime};base64,' + base64.b64encode(path.read_bytes()).decode()

replacements = {
    'src="assets/fabrics/${f.cat}.webp"': 'src="${standaloneAsset("fabric",f.cat)}"',
    'src="assets/fabrics/${c.id}.webp"': 'src="${standaloneAsset("fabric",c.id)}"',
    'src="assets/suppliers/${id}.svg"': 'src="${standaloneAsset("supplier",id)}"',
    'src="assets/suppliers/${scope.sup}.svg"': 'src="${standaloneAsset("supplier",scope.sup)}"',
}
for old, new in replacements.items():
    if old not in source:
        raise RuntimeError(f'Expected image reference is missing: {old}')
    source = source.replace(old, new)
if re.search(r'(?:src|href)=["\']assets/', source):
    raise RuntimeError('An external project asset still needs embedding')

helper = 'const STANDALONE_ASSETS=' + json.dumps(assets, separators=(',', ':')) + ';\n'
helper += 'function standaloneAsset(kind,id){const value=STANDALONE_ASSETS[kind+":"+id];if(!value)throw new Error("Missing embedded asset: "+kind+":"+id);return value}\n'
source = source.replace('<script>', '<script>\n' + helper, 1)
source = re.sub(r'<link\b[^>]*href="https://fonts\.[^"]+"[^>]*>\n?', '', source)
font = base64.b64encode((root / 'assets/fonts/Geist-Variable.woff2').read_bytes()).decode()
font_css = '@font-face{font-family:"Geist";src:url(data:font/woff2;base64,' + font + ') format("woff2");font-weight:100 900;font-style:normal;font-display:swap}\n'
source = source.replace('<style>', '<style>\n' + font_css, 1)
license_text = (root / 'assets/fonts/Geist-LICENSE.txt').read_text()
source = source.replace('</body>', '<script type="text/plain" id="embedded-font-license">\n' + license_text + '\n</script>\n</body>')
output = root / 'share/Venduo-Fabric-Market.html'
output.parent.mkdir(exist_ok=True)
output.write_text(source)
print(f'Created {output.name}: {output.stat().st_size / 1024 / 1024:.1f} MB; {len(assets)} images/logos and the font embedded.')
