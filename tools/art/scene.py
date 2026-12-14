import json, random, sys, os, subprocess
sys.path.insert(0, os.path.dirname(__file__))
import build as B
from textpath import text_path
OUT = B.OUT
T = json.load(open(f'{OUT}/_text.json'))
CIN = B.CIN

def card_back():
    return f'''<rect x="0" y="0" width="200" height="280" rx="14" fill="url(#goldR)" stroke="#2a1606" stroke-width="3"/>
<rect x="9" y="9" width="182" height="262" rx="9" fill="url(#cardBack)"/>
<rect x="18" y="18" width="164" height="244" rx="6" fill="none" stroke="#f2c75c" stroke-opacity=".55" stroke-width="2"/>
<path d="M100 40 L160 140 L100 240 L40 140Z" fill="none" stroke="#43e3d0" stroke-opacity=".45" stroke-width="2"/>
<circle cx="100" cy="140" r="46" fill="url(#glow)"/>
<path d="{B.star(100,140,58,28,.12)}" fill="url(#gold)" stroke="#3a2008" stroke-width="2.5"/>
<path d="{B.star(100,140,22,11,.15)}" fill="#fffbe8"/>'''

def card_face(title, art, pips):
    td, tw = text_path(CIN, title, 15, 1.2)
    s = 112/tw if tw > 112 else 1
    gems = ''.join(f'<path d="M{176-i*16} 20 l6 8 -6 8 -6 -8z" fill="{c}" stroke="#2a1606" stroke-width="1.2"/>' for i, c in enumerate(pips))
    return f'''<rect x="0" y="0" width="200" height="280" rx="14" fill="url(#goldR)" stroke="#2a1606" stroke-width="3"/>
<rect x="9" y="9" width="182" height="262" rx="9" fill="#efe6cf"/>
<rect x="15" y="15" width="170" height="26" rx="5" fill="#2b2470"/>
<g transform="translate(22 34) scale({s})"><path d="{td}" fill="#f6e7b8"/></g>
{gems}
<clipPath id="art{abs(hash(title))}"><rect x="15" y="46" width="170" height="122" rx="4"/></clipPath>
<g clip-path="url(#art{abs(hash(title))})">{art}</g>
<rect x="15" y="46" width="170" height="122" rx="4" fill="none" stroke="#2a1606" stroke-width="2"/>
<rect x="15" y="176" width="170" height="84" rx="5" fill="#f8f2e2" stroke="#c9b98f"/>
<rect x="24" y="188" width="132" height="6" rx="3" fill="#9c8f74"/><rect x="24" y="202" width="150" height="6" rx="3" fill="#9c8f74"/>
<rect x="24" y="216" width="112" height="6" rx="3" fill="#9c8f74"/>
<path d="M150 236 h30 a4 4 0 0 1 4 4 v14 a4 4 0 0 1 -4 4 h-30 a4 4 0 0 1 -4 -4 v-14 a4 4 0 0 1 4 -4z" fill="#2b2470" stroke="#f2c75c" stroke-width="1.5"/>'''

ART_STAR = f'''<rect x="15" y="46" width="170" height="122" fill="url(#night)"/>
<ellipse cx="100" cy="150" rx="90" ry="22" fill="url(#tealGlow)"/>
<ellipse cx="100" cy="150" rx="62" ry="12" fill="none" stroke="#43e3d0" stroke-width="3"/>
<ellipse cx="100" cy="150" rx="36" ry="7" fill="none" stroke="#43e3d0" stroke-width="2.5" stroke-opacity=".7"/>
<circle cx="100" cy="100" r="44" fill="url(#glow)"/>
<path d="{B.star(100,100,50,24,.12)}" fill="url(#gold)" stroke="#3a2008" stroke-width="2"/>'''
ART_EMBER = '''<rect x="15" y="46" width="170" height="122" fill="#3a1420"/>
<circle cx="100" cy="112" r="60" fill="#ff7a3c" opacity=".35"/>
<path d="M100 62 C122 92 136 106 128 132 C122 150 108 158 100 158 C86 158 70 146 70 126 C70 104 90 96 100 62Z" fill="#ff9a3c" stroke="#5a1a0a" stroke-width="2.5"/>
<path d="M100 98 C112 114 118 124 112 138 C108 146 104 148 100 148 C92 148 86 142 86 132 C86 118 96 112 100 98Z" fill="#ffe08a"/>
<path d="M15 168 L60 136 L90 160 L130 128 L185 168Z" fill="#1c0a10"/>'''
ART_GROVE = '''<rect x="15" y="46" width="170" height="122" fill="#173d34"/>
<circle cx="140" cy="78" r="18" fill="#e9f5c8" opacity=".85"/>
<path d="M30 168 L60 96 L90 168Z" fill="#0f2a22"/><path d="M80 168 L112 84 L144 168Z" fill="#12352b"/><path d="M128 168 L156 104 L184 168Z" fill="#0f2a22"/>
<path d="M15 168 Q100 140 185 168Z" fill="#2d6b4f"/>'''
ART_TIDE = '''<rect x="15" y="46" width="170" height="122" fill="#0f2c4a"/>
<path d="M15 120 Q55 96 95 120 T185 120 V168 H15Z" fill="#1d5f8a"/>
<path d="M15 138 Q55 116 95 138 T185 138 V168 H15Z" fill="#2a86b0"/>
<path d="M120 60 l10 22 22 4 -16 16 4 22 -20 -10 -20 10 4 -22 -16 -16 22 -4z" fill="#bfe8ff" opacity=".9"/>'''

def fan(cx, cy, scale):
    cards = [(-30, card_back()), (-15, card_face('EMBERHORN', ART_EMBER, ['#ff7a3c','#ff7a3c'])),
             (15, card_face('TIDE ORACLE', ART_TIDE, ['#4fb6e8'])), (30, card_back()),
             (0, card_face('STARWAKE ADEPT', ART_STAR, ['#f2c75c', '#43e3d0', '#43e3d0']))]
    g = []
    for rot, body in cards:
        g.append(f'<g transform="rotate({rot} 100 520)"><g filter="url(#shadow)">{body}</g></g>')
    return f'<g transform="translate({cx-100*scale} {cy-160*scale}) scale({scale})">{"".join(g)}</g>'

def bg(w, h, horizon, seed=3):
    random.seed(seed)
    stars = ''.join(f'<circle cx="{random.uniform(0,w):.0f}" cy="{random.uniform(0,horizon*0.95):.0f}" r="{random.choice([1,1.3,1.8,2.4])}" fill="#fff" opacity="{random.uniform(.25,.9):.2f}"/>' for _ in range(int(w*h/4200)))
    return f'''<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#080920"/><stop offset=".55" stop-color="#211a5a"/><stop offset="1" stop-color="#3a2a7a"/></linearGradient>
<linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#123a55"/><stop offset="1" stop-color="#070b1c"/></linearGradient>
<filter id="shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000" flood-opacity=".55"/></filter>
<filter id="blur40" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="40"/></filter>''', f'''
<rect width="{w}" height="{h}" fill="url(#sky)"/>{stars}
<rect y="{horizon}" width="{w}" height="{h-horizon}" fill="url(#sea)"/>
<rect y="{horizon-2}" width="{w}" height="4" fill="#9ff2e6" opacity=".55"/>'''

def wake(cx, cy, s):
    return ''.join(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx*s}" ry="{rx*s*.16}" fill="none" stroke="#43e3d0" stroke-width="{wd}" stroke-opacity="{o}"/>'
                   for rx, wd, o in [(560, 3, .25), (430, 4, .4), (310, 5, .6), (200, 6, .8)])

def words(x, y, width):
    s = width / T['ww']
    ts = s * 1.0
    return f'''<g transform="translate({x} {y}) scale({s})">
<path d="{T['wd']}" fill="#000" opacity=".5" transform="translate(0 10)"/>
<path d="{T['wd']}" fill="url(#gold)" stroke="#2a1606" stroke-width="8" paint-order="stroke" stroke-linejoin="round"/></g>
<g transform="translate({x + (T['ww']-T['tw'])/2*s} {y + 95*s}) scale({s})"><path d="{T['td']}" fill="#9ff2e6"/></g>'''

def page(w, h, inner, extra):
    s = B.svg(inner, w, h, extra)
    return f'<html><body style="margin:0;background:#000">{s}</body></html>'

def cover():
    w, h = 1600, 900; extra, back = bg(w, h, 610)
    inner = back + f'''<ellipse cx="1130" cy="620" rx="520" ry="120" fill="#43e3d0" opacity=".18" filter="url(#blur40)"/>
{wake(1130, 640, 1)}
<circle cx="1130" cy="380" r="300" fill="url(#glow)" opacity=".55"/>
{fan(1130, 470, 1.25)}
<g transform="translate(226 100) scale(.68)">{B.mark_crest()}</g>
{words(80, 640, 640)}'''
    return page(w, h, inner, extra)

def banner():
    w, h = 2400, 700; extra, back = bg(w, h, 470, 5)
    inner = back + f'''<ellipse cx="2080" cy="485" rx="520" ry="110" fill="#43e3d0" opacity=".18" filter="url(#blur40)"/>
{wake(2080, 505, .9)}
<circle cx="2080" cy="310" r="280" fill="url(#glow)" opacity=".55"/>
{fan(2080, 370, 1.0)}
<g transform="translate(120 70) scale(1.09)">{B.mark_crest()}</g>
{words(700, 370, 880)}'''
    return page(w, h, inner, extra)

def icon():
    return f'<html><body style="margin:0;background:transparent">{open(f"{OUT}/icon.svg").read()}</body></html>'

def sheet():
    w, h = 1800, 1000
    lbl = lambda t, x: f'<text x="{x}" y="560" fill="#cfd6f5" font-family="sans-serif" font-size="30" text-anchor="middle">{t}</text>'
    inner = f'''<rect width="{w}" height="{h}" fill="#14152e"/>
<g transform="translate(120 80) scale(.85)">{B.mark_crest()}</g>{lbl('A  Wake Crest (used)', 338)}
<g transform="translate(680 80) scale(.85)">{B.mark_card()}</g>{lbl('B  Sigil Card', 898)}
<g transform="translate(1240 80) scale(.85)">{B.mark_mono()}</g>{lbl('C  S Monogram', 1458)}
{words(350, 780, 1100)}'''
    return page(w, h, inner, '')

if __name__ == '__main__':
    for name, fn, w, h, out in [('cover', cover, 1600, 900, 'library-cover.jpg'), ('banner', banner, 2400, 700, 'banner-wide.jpg'),
                                ('icon', icon, 512, 512, 'icon-512.png'), ('sheet', sheet, 1800, 1000, 'logo-sheet.png')]:
        p = f'{OUT}/_{name}.html'; open(p, 'w').write(fn())
        subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shot.js'), p, str(w), str(h), f'{OUT}/{out}', '84'], check=True)
    print('done')

def repo_icons(pub):
    """App icons for packages/client/public."""
    crest = B.mark_crest()
    full = lambda pad: f'<html><body style="margin:0;background:transparent">{B.svg(f"<rect width=\'512\' height=\'512\' fill=\'#0b0c22\'/><g transform=\'translate({pad} {pad}) scale({(512-2*pad)/512})\'>{crest}</g>")}</body></html>'
    jobs = [('icon-512.png', 512, OUT + '/_icon.html'), ('icon-192.png', 192, OUT + '/_icon.html'),
            ('apple-touch-icon.png', 180, None), ('favicon.png', 64, OUT + '/_icon.html'), ('icon-maskable-512.png', 512, None)]
    open(f'{OUT}/_full.html', 'w').write(full(28))
    open(f'{OUT}/_mask.html', 'w').write(full(86))
    for name, size, src in jobs:
        src = src or (OUT + ('/_mask.html' if 'maskable' in name else '/_full.html'))
        subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shot.js'), src, '512', '512', f'{OUT}/_tmp.png'], check=True)
        from PIL import Image
        Image.open(f'{OUT}/_tmp.png').resize((size, size), Image.LANCZOS).save(f'{pub}/{name}')
    subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'shot.js'), OUT + '/_cover.html', '1600', '900', f'{pub}/hero.jpg', '82'], check=True)
    import shutil
    shutil.copy(f'{OUT}/logo.svg', f'{pub}/logo.svg')
    shutil.copy(f'{OUT}/mark-crest.svg', f'{pub}/logo-mark.svg')
    shutil.copy(f'{OUT}/icon.svg', f'{pub}/icon.svg')
