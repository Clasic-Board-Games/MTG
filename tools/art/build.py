import json, random, os, subprocess, sys
sys.path.insert(0, os.path.dirname(__file__))
from textpath import text_path
HERE = os.path.dirname(os.path.abspath(__file__))
F = os.environ.get('FONTS', os.path.join(HERE, 'fonts')); OUT = os.environ.get('OUT', os.path.join(HERE, 'out')); os.makedirs(OUT, exist_ok=True)
DEC = f'{F}/Cinzel-Black.ttf'; CIN = f'{F}/Cinzel-Bold.ttf'

def star(cx, cy, h, w, pinch=0.1):
    # four-point spark: h = half height, w = half width
    p = pinch
    return (f'M{cx} {cy-h} Q{cx+w*p} {cy-h*p} {cx+w} {cy} Q{cx+w*p} {cy+h*p} {cx} {cy+h} '
            f'Q{cx-w*p} {cy+h*p} {cx-w} {cy} Q{cx-w*p} {cy-h*p} {cx} {cy-h}Z')

DEFS = '''
<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".45" stop-color="#f2c75c"/><stop offset="1" stop-color="#b9781f"/></linearGradient>
<linearGradient id="goldR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe9a3"/><stop offset=".5" stop-color="#d9a03a"/><stop offset="1" stop-color="#8f5a17"/></linearGradient>
<radialGradient id="night" cx=".5" cy=".42" r=".7"><stop offset="0" stop-color="#3b2d86"/><stop offset=".55" stop-color="#1c1850"/><stop offset="1" stop-color="#0b0c22"/></radialGradient>
<radialGradient id="glow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff2c0" stop-opacity=".95"/><stop offset=".35" stop-color="#f6c35a" stop-opacity=".45"/><stop offset="1" stop-color="#f6c35a" stop-opacity="0"/></radialGradient>
<radialGradient id="tealGlow" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#43e3d0" stop-opacity=".55"/><stop offset="1" stop-color="#43e3d0" stop-opacity="0"/></radialGradient>
<linearGradient id="cardBack" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b2470"/><stop offset="1" stop-color="#121238"/></linearGradient>
'''

def ripples(cx, cy, scale=1.0, sw=1.0):
    out = []
    for rx, ry, w, o in [(140, 32, 9, .95), (102, 23, 8, .8), (64, 14, 7, .65)]:
        out.append(f'<ellipse cx="{cx}" cy="{cy}" rx="{rx*scale}" ry="{ry*scale}" fill="none" stroke="#43e3d0" stroke-width="{w*sw}" stroke-opacity="{o}"/>')
    return ''.join(out)

ARCH = 'M256 22 C366 66 446 150 446 262 L446 462 Q446 490 418 490 L94 490 Q66 490 66 462 L66 262 C66 150 146 66 256 22Z'
ARCH_IN = 'M256 52 C350 92 418 164 418 262 L418 452 Q418 462 408 462 L104 462 Q94 462 94 452 L94 262 C94 164 162 92 256 52Z'

def mark_crest():
    random.seed(7)
    stars = ''.join(f'<circle cx="{random.randint(120,392)}" cy="{random.randint(110,300)}" r="{random.choice([1.6,2.2,2.8])}" fill="#fff" opacity="{random.choice([.5,.7,.9])}"/>' for _ in range(16))
    return f'''
<path d="{ARCH}" fill="url(#goldR)"/>
<path d="{ARCH}" fill="none" stroke="#2a1606" stroke-width="6" stroke-opacity=".55"/>
<path d="{ARCH_IN}" fill="url(#night)"/>
<clipPath id="archClip"><path d="{ARCH_IN}"/></clipPath>
<g clip-path="url(#archClip)">
  {stars}
  <rect x="94" y="372" width="324" height="100" fill="#0d1b3a" opacity=".8"/>
  <ellipse cx="256" cy="392" rx="190" ry="70" fill="url(#tealGlow)"/>
  {ripples(256, 396)}
</g>
<circle cx="256" cy="238" r="128" fill="url(#glow)"/>
<circle cx="256" cy="238" r="96" fill="none" stroke="#fff" stroke-opacity=".28" stroke-width="3" stroke-dasharray="4 10"/>
<path d="{star(256,238,150,74,.12)}" fill="url(#gold)" stroke="#3a2008" stroke-width="5" stroke-linejoin="round"/>
<path d="{star(256,238,62,30,.15)}" fill="#fffbe8"/>
<path d="{star(166,160,24,13)}" fill="#ffe9a3"/>
<path d="{star(350,172,18,10)}" fill="#ffe9a3"/>
'''

def mark_card():
    return f'''
<rect x="16" y="16" width="480" height="480" rx="96" fill="url(#night)"/>
<ellipse cx="256" cy="420" rx="200" ry="60" fill="url(#tealGlow)"/>
{ripples(256, 424, 1.25, 1.1)}
<g transform="rotate(-9 256 240)">
  <rect x="150" y="82" width="212" height="300" rx="22" fill="url(#goldR)" stroke="#2a1606" stroke-width="5"/>
  <rect x="166" y="98" width="180" height="268" rx="14" fill="url(#cardBack)"/>
  <rect x="178" y="110" width="156" height="244" rx="10" fill="none" stroke="#f2c75c" stroke-opacity=".6" stroke-width="3"/>
  <circle cx="256" cy="232" r="70" fill="url(#glow)"/>
  <path d="{star(256,232,92,46,.12)}" fill="url(#gold)" stroke="#3a2008" stroke-width="4"/>
  <path d="{star(256,232,38,19,.15)}" fill="#fffbe8"/>
</g>
<path d="{star(398,118,26,14)}" fill="#ffe9a3"/>
'''

def mark_mono():
    return f'''
<path d="M256 20 L492 256 L256 492 L20 256Z" fill="url(#goldR)" stroke="#2a1606" stroke-width="6" stroke-linejoin="round"/>
<path d="M256 56 L456 256 L256 456 L56 256Z" fill="url(#night)"/>
<ellipse cx="256" cy="360" rx="150" ry="50" fill="url(#tealGlow)"/>
<path d="M330 172 C300 128 186 126 186 196 C186 262 326 246 326 318 C326 392 204 398 174 344" fill="none" stroke="#3a2008" stroke-width="50" stroke-linecap="round"/>
<path d="M330 172 C300 128 186 126 186 196 C186 262 326 246 326 318 C326 392 204 398 174 344" fill="none" stroke="url(#gold)" stroke-width="38" stroke-linecap="round"/>
<path d="M196 374 Q256 396 316 374" fill="none" stroke="#43e3d0" stroke-width="7" stroke-linecap="round"/>
<path d="M216 398 Q256 412 296 398" fill="none" stroke="#43e3d0" stroke-width="6" stroke-opacity=".7" stroke-linecap="round"/>
<path d="{star(352,140,40,22)}" fill="#fffbe8"/>
'''

def svg(inner, w=512, h=512, extra_defs=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"><defs>{DEFS}{extra_defs}</defs>{inner}</svg>'

def wordmark(size, tracking):
    d, w = text_path(DEC, 'SPELLWAKE', size, tracking)
    return d, w

def tag(size, tracking, text='DRAW · CAST · DUEL · RISE'):
    return text_path(CIN, text, size, tracking)

# --- vector files ---
open(f'{OUT}/mark-crest.svg','w').write(svg(mark_crest()))
open(f'{OUT}/mark-card.svg','w').write(svg(mark_card()))
open(f'{OUT}/mark-mono.svg','w').write(svg(mark_mono()))
icon = svg(f'<rect width="512" height="512" rx="104" fill="#0b0c22"/><g transform="translate(30 26) scale(.883)">{mark_crest()}</g>')
open(f'{OUT}/icon.svg','w').write(icon)

wd, ww = wordmark(150, 10)
td, tw = tag(40, 14)
LW = 560 + ww + 40
logo = svg(f'''<g transform="translate(0 0) scale(1)">{mark_crest()}</g>
<g transform="translate(560 300)"><path d="{wd}" fill="#2a1606" transform="translate(0 6)" opacity=".7"/><path d="{wd}" fill="url(#gold)" stroke="#2a1606" stroke-width="7" paint-order="stroke" stroke-linejoin="round"/></g>
<g transform="translate({560 + (ww-tw)/2} 380)"><path d="{td}" fill="#9ff2e6"/></g>''', int(LW), 512)
open(f'{OUT}/logo.svg','w').write(logo)
json.dump({'wd':wd,'ww':ww,'td':td,'tw':tw}, open(f'{OUT}/_text.json','w'))
print('ok', ww, tw)
