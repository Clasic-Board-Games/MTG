import sys, json
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
def text_path(fontfile, text, size, tracking=0):
    f = TTFont(fontfile); gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
    s = size/upm; x = 0; parts=[]
    for ch in text:
        gn = cmap[ord(ch)]; pen = SVGPathPen(gs)
        tp = TransformPen(pen, (s,0,0,-s,x,0)); gs[gn].draw(tp); parts.append(pen.getCommands())
        x += gs[gn].width*s + tracking
    return ' '.join(parts), x - tracking
if __name__=='__main__':
    font, text, size, tr = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
    d,w = text_path(font,text,size,tr); print(json.dumps({'d':d,'w':w}))
