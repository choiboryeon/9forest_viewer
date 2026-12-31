"""Textures for src/prints.js: book cover wrap (white, inverted black), page edges, leaflets.

usage: python tools/prepare-prints.py cover.pdf mockup_dir   (needs pillow, numpy, pymupdf)
cover.pdf is the printer's 255 x 181 mm wrap: 3 mm bleed, back 115, spine 19, front 115.
"""
import sys
import numpy as np
import pymupdf
from PIL import Image, ImageOps

OUT = 'assets/furniture/prints/'
page = pymupdf.open(sys.argv[1])[0].get_pixmap(dpi=300, colorspace=pymupdf.csRGB)
wrap = Image.frombytes('RGB', (page.width, page.height), page.samples)
k = wrap.width / 255
trim = wrap.crop([round(v * k) for v in (3, 3, 252, 178)]).resize((1792, 1260), Image.LANCZOS)
trim.save(OUT + 'cover-white.webp', quality=78, method=6)
# Inverted paper is dark grey; pull it down to the black of the mock-ups.
ImageOps.invert(trim).point(lambda v: max(0, min(255, round((v - 38) * 1.2)))).save(OUT + 'cover-black.webp', quality=78, method=6)
rng = np.random.default_rng(3)
rows = 226 + np.repeat(rng.normal(0, 9, (96, 1)), 16, 1) + rng.normal(0, 2, (96, 16))
Image.fromarray(np.stack([rows, rows - 2, rows - 8], -1).clip(0, 255).astype('uint8')).save(OUT + 'pages.webp', quality=90)
# Stand-in leaflet fronts, cut from artwork already in the viewer. No invented text.
ink = Image.open('assets/artworks/cta/left.png').convert('RGBA')
a5 = Image.new('RGBA', ink.size, '#ecebe6'); a5.alpha_composite(ink)
w = ink.width; a5.convert('RGB').crop((0, 0, w, round(w * 210 / 148))).resize((444, 630), Image.LANCZOS).save(OUT + 'leaf-a5.webp', quality=82)
c = Image.open('assets/artworks/canvas/canvas.webp').convert('RGB')
w = round(c.height * 99 / 210); x = (c.width - w) // 2
c.crop((x, 0, x + w, c.height)).resize((297, 630), Image.LANCZOS).save(OUT + 'leaf-dl.webp', quality=82)
trim.crop((0, 0, 820, round(820 * 148 / 105))).resize((315, 444), Image.LANCZOS).save(OUT + 'leaf-card.webp', quality=82)
for name, n, box in (('stack', 3, (330, 20, 2830, 2320)), ('pair', 1, (270, 150, 3330, 2320))):
    m = Image.open(f'{sys.argv[2]}/black_white_0{n}.png').convert('RGB').crop(box); m.thumbnail((420, 420)); m.save(OUT + f'thumb-{name}.webp', quality=80)
sheet = Image.new('RGB', (520, 340), '#dcdad5')
for f, x, h in (('a5', 20, 300), ('dl', 252, 300), ('card', 414, 0)):
    im = Image.open(OUT + f'leaf-{f}.webp'); im = im.resize((round(300 * im.width / im.height), 300)) if h else im.resize((92, 130)); sheet.paste(im, (x, 320 - im.height))
sheet.save(OUT + 'thumb-leaf.webp', quality=82)
