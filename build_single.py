#!/usr/bin/env python3
"""Собирает одиночный game.html: инлайнит CSS, JS, three.js и постобработку."""
import re, pathlib, sys

ROOT = pathlib.Path(__file__).parent
html = (ROOT / 'index.html').read_text(encoding='utf-8')

def read(p):
    return (ROOT / p).read_text(encoding='utf-8')

# CSS
html = html.replace('<link rel="stylesheet" href="styles.css">',
                    '<style>\n' + read('styles.css') + '\n</style>')

# three.js и постобработка (локальные копии вместо CDN)
vendor = ['vendor/three.min.js', 'vendor/CopyShader.js', 'vendor/LuminosityHighPassShader.js',
          'vendor/EffectComposer.js', 'vendor/RenderPass.js', 'vendor/ShaderPass.js',
          'vendor/UnrealBloomPass.js']
# убираем внешние ссылки: CDN и локальные vendor/* (их вставим инлайном ниже)
ext_re = re.compile(r'<script src="(https://[^"]+|vendor/[^"]+)"></script>\s*')
html = ext_re.sub('', html)
inline_vendor = '\n'.join('<script>\n' + read(p) + '\n</script>' for p in vendor)
html = html.replace('<script src="js/config.js"></script>', inline_vendor + '\n<script src="js/config.js"></script>')

# игровые скрипты
def inline_js(m):
    return '<script>\n' + read(m.group(1)) + '\n</script>'
html = re.sub(r'<script src="(js/[^"]+)"></script>', inline_js, html)

# версия для апдейтера (единый источник — js/ui.js)
VER = re.search(r"const VERSION = '([\d.]+)'", read('js/ui.js')).group(1)
html = html.replace('<title>', '<meta name="game-version" content="' + VER + '">\n<title>')

out = ROOT / 'game.html'

# --check: убедиться, что game.html соответствует исходникам (для CI и релиза)
if '--check' in sys.argv:
    cur = out.read_text(encoding='utf-8') if out.exists() else ''
    if cur != html:
        print('game.html устарел: пересоберите python3 build_single.py')
        sys.exit(1)
    print('game.html актуален · game-version', VER)
    sys.exit(0)

out.write_text(html, encoding='utf-8')
print('game.html:', round(out.stat().st_size / 1024), 'KB', '· game-version', VER)
