"""CTA (two 0.9 x 1.8 m mirror panels at 90 deg): build the printed-ink textures.

Input: rectified photographs of the panels, 1000 x 2000 px per panel (see README):
  L.png, R.png  both panels from the frontal installation photo
  R2.png        right panel from the second photo
  LV.png        left panel as reflected in the right one (birds hidden by the curtain)
Mirror reflections cannot be told from ink by colour, so the diagram is redrawn at
its measured positions and only silhouettes on clean backgrounds are extracted.
Usage: python tools/prepare-cta.py <folder with the rectified photos>
"""
import math, random, sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SRC, OUT = Path(sys.argv[1]), Path(__file__).resolve().parents[1] / 'assets/artworks/cta'
S = 3                                    # drawing px per rectified px; halved on export
FONTS = '/System/Library/Fonts/Supplemental/'
SERIF, SANS = FONTS + 'Times New Roman Bold Italic.ttf', FONTS + 'Arial Unicode.ttf'
random.seed(7)
photo = {n: cv2.imread(str(SRC / f'{n}.png')) for n in ('L', 'R', 'R2', 'LV')}


def smooth(pts, n=24):
    """Catmull-Rom through the points."""
    if len(pts) < 3:
        return [tuple(map(float, p)) for p in pts]
    p = [np.array(q, float) for q in [pts[0], *pts, pts[-1]]]
    out = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for i in range(n):
            t = i / n
            out.append(tuple(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)))
    return out + [tuple(p[-1])]


class Panel:
    def __init__(self):
        self.im = Image.new('L', (1000 * S, 2000 * S), 0)
        self.d = ImageDraw.Draw(self.im)

    def path(self, pts, w=3.6, dash=None):
        pts = smooth(pts)
        run, on = 0, True
        for a, b in zip(pts, pts[1:]):
            L = math.dist(a, b)
            steps = max(1, int(L / 1.0))
            for i in range(steps):
                q = [tuple(a[k] + (b[k] - a[k]) * t / steps for k in (0, 1)) for t in (i, i + 1)]
                if dash:
                    on = run % sum(dash) < dash[0]
                run += L / steps
                if on:
                    self.d.line([(x * S, y * S) for x, y in q], fill=255, width=round(w * S))
                    if not dash:
                        x, y = q[1]; r = w / 2
                        self.d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=255)

    def head(self, tip, frm, size=19, w=3.6):
        a = math.atan2(tip[1] - frm[1], tip[0] - frm[0])
        for s in (-1, 1):
            b = a + math.pi + s * .38
            self.path([(tip[0] + size * math.cos(b), tip[1] + size * math.sin(b)), tip], w)

    def arrow(self, pts, dash=None, w=3.6, both=False, size=19):
        self.path(pts, w, dash)
        c = smooth(pts)
        back = lambda q: next((p for p in q if math.dist(p, q[0]) > 12), q[-1])
        r = c[::-1]
        self.head(r[0], back(r), size, w)
        if both:
            self.head(c[0], back(c), size, w)

    def text(self, s, x, y, size, font=SERIF, mirror=False, sub=None):
        f = ImageFont.truetype(font, round(size * S))
        g = ImageFont.truetype(font, round(size * .55 * S))
        t = Image.new('L', (round(size * S * (len(s) + 2)), round(size * S * 2)), 0)
        d = ImageDraw.Draw(t)
        d.text((size * S * .5, size * S * .3), s, font=f, fill=255)
        if sub:
            d.text((size * S * .5 + d.textlength(s, font=f), size * S * .85), sub, font=g, fill=255)
        t = t.crop(t.getbbox())
        if mirror:
            t = t.transpose(Image.FLIP_LEFT_RIGHT)
        self.im.paste(255, (round(x * S - t.width / 2), round(y * S - t.height / 2)), t)

    def box(self, s, x0, y0, x1, y1):
        for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
            self.path([a, b], 4.4)
        self.text(s, (x0 + x1) / 2, (y0 + y1) / 2, 46)

    def circle(self, x, y, r, w=4.4):
        self.d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], outline=255, width=round(w * S))

    def rough(self, pts, w=11, jag=2.2):
        """Hand-inked branch: a stroke with a broken, slightly uneven edge."""
        for x, y in smooth(pts, 60):
            r = w / 2 + random.uniform(-jag, jag) * .5
            x += random.uniform(-jag, jag) * .35; y += random.uniform(-jag, jag) * .35
            self.d.ellipse([(x - r) * S, (y - r) * S, (x + r) * S, (y + r) * S], fill=255)

    def feathers(self, pts, w=11, size=15):
        """A run of overlapping birds seen as ragged feathering along a line."""
        c = smooth(pts, 16)
        for a, b in zip(c, c[1:]):
            n = max(1, int(math.dist(a, b) / 2.5))
            for i in range(n):
                t = i / n; x = a[0] + (b[0] - a[0]) * t; y = a[1] + (b[1] - a[1]) * t
                h = math.atan2(b[1] - a[1], b[0] - a[0]) + random.choice((-1, 1)) * random.uniform(.5, 1.3)
                L = random.uniform(.45, 1) * size; q = random.uniform(2, 4)
                nx, ny = -math.sin(h) * q, math.cos(h) * q
                self.d.polygon([((x + nx) * S, (y + ny) * S), ((x - nx) * S, (y - ny) * S), ((x + math.cos(h) * L) * S, (y + math.sin(h) * L) * S)], fill=255)
        self.rough(pts, w * .55, 2)

    def add(self, mask, x0, y0):
        """Paste a grey silhouette mask (rectified px) with a clean, upsampled edge."""
        m = cv2.resize(mask, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC)
        m = cv2.GaussianBlur(m, (0, 0), S * .45)
        m = np.clip((m.astype(np.float32) - 100) * 4.5, 0, 255).astype(np.uint8)
        base = np.array(self.im); h, w = m.shape
        base[y0 * S:y0 * S + h, x0 * S:x0 * S + w] = np.maximum(base[y0 * S:y0 * S + h, x0 * S:x0 * S + w], m)
        self.im = Image.fromarray(base); self.d = ImageDraw.Draw(self.im)

    def save(self, name):
        a = self.im.resize((1500, 3000), Image.LANCZOS)
        rgba = Image.merge('RGBA', [Image.new('L', a.size, v) for v in (18, 17, 17)] + [a])
        rgba.quantize(64, method=Image.FASTOCTREE).save(OUT / name, optimize=True)


def silhouette(name, x0, y0, x1, y1, soft=(70, 105), poly=None, local=False, open_px=0, area=(12, 1e9)):
    """0..255 ink mask of a photo region. soft = grey levels for full ink .. none."""
    g = cv2.cvtColor(photo[name][y0:y1, x0:x1], cv2.COLOR_BGR2GRAY).astype(np.float32)
    if local:                            # ink against a dark, uneven backdrop
        bg = cv2.GaussianBlur(cv2.morphologyEx(g, cv2.MORPH_CLOSE, np.ones((25, 25))), (0, 0), 6)
        m = np.clip((1 - cv2.GaussianBlur(g, (0, 0), .7) / (bg + 1) - soft[0]) / (soft[1] - soft[0]), 0, 1)
    else:
        m = np.clip((soft[1] - g) / (soft[1] - soft[0]), 0, 1)
    m = (m * 255).astype(np.uint8)
    if poly is not None:
        p = np.zeros_like(m); cv2.fillPoly(p, [np.int32(poly) - [x0, y0]], 255); m = cv2.min(m, p)
    hard = (m > 110).astype(np.uint8)
    if open_px:
        k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (open_px, open_px))
        hard = cv2.dilate(cv2.morphologyEx(hard, cv2.MORPH_OPEN, k), np.ones((3, 3)))
    n, lab, st, _ = cv2.connectedComponentsWithStats(hard)
    keep = np.isin(lab, [i for i in range(1, n) if area[0] <= st[i, 4] <= area[1]]).astype(np.uint8)
    return cv2.min(m, cv2.dilate(keep, np.ones((3, 3))) * 255)


D = (13, 10)                             # dash, gap


def left():
    p = Panel()
    # Bird flock: clean on the white wall, faint over the dark curtain.
    p.add(silhouette('L', 80, 150, 700, 725, (80, 118), poly=[(80, 150), (110, 150), (110, 200), (700, 200), (700, 718), (620, 718), (555, 672), (410, 672), (410, 712), (100, 712), (100, 420)], area=(12, 4000)), 80, 150)
    p.add(silhouette('LV', 700, 350, 775, 700, (75, 110), open_px=3, area=(25, 900)), 700, 350)
    p.add(silhouette('L', 772, 372, 972, 690, (.24, .44), local=True, open_px=3, area=(25, 420)), 772, 372)
    # NEVERMORE plaque and raven.
    p.add(silhouette('L', 412, 674, 550, 728, (70, 110)), 412, 674)
    p.add(silhouette('L', 517, 715, 702, 925, (70, 115), poly=[(517, 727), (560, 722), (620, 735), (702, 850), (702, 900), (672, 890), (672, 925), (568, 925), (568, 900), (600, 890), (590, 830), (575, 850), (550, 800), (526, 772), (517, 750)], area=(60, 1e9)), 517, 715)
    p.d.polygon([(x * S, y * S) for x, y in [(694, 838), (727, 892), (712, 888), (694, 880)]], fill=255)
    # Branches.
    p.rough([(125, 40), (170, 72), (220, 98), (340, 115), (400, 160), (465, 205), (500, 220), (590, 240), (640, 270), (700, 299), (800, 325), (900, 336), (986, 346)], 8)
    p.rough([(10, 1500), (18, 1490), (45, 1487), (90, 1498), (130, 1525), (215, 1547), (236, 1580), (300, 1605), (400, 1625), (450, 1660), (520, 1687), (620, 1738), (700, 1762), (800, 1776), (900, 1788), (990, 1797)], 11, 1.6)
    # Indexed network, printed mirror-reversed.
    names = [('L1', 'T1', 'B2', 'B1', 'L2', 'T2', 'B3', 'L3', 'T4', 'B4', 'Ln'), ('Lα', 'Tα', 'Bβ', 'Bα', 'Lβ', 'Tβ', 'Bγ', 'Lγ', 'Tδ', 'Bδ', 'Lε'), ('Lζ', 'Tζ', 'Bη', 'Bζ', 'Lη', 'Tη', 'Bθ', 'Lθ', 'Tι', 'Bι', 'Lκ')]
    cols = [(0, 0), (0, 1), (0, 2), (1, 1), (1, 2), (2, 2), (2, 3), (3, 3), (3, 4), (4, 4), (4, 5)]
    edges = [(0, 1), (0, 3), (1, 3), (1, 2), (1, 4), (2, 4), (3, 4), (3, 5), (4, 5), (4, 6), (5, 6), (5, 7), (6, 7), (6, 8), (7, 8), (7, 9), (8, 9)]
    for g, group in enumerate(names):
        at = [(500 - 103.5 * c, 756 + 294 * g + 94.5 * r) for c, r in cols]
        def link(a, b, dash=None):
            L = math.dist(a, b); u = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            p.arrow([(a[0] + u[0] * 27, a[1] + u[1] * 27), (b[0] - u[0] * 29, b[1] - u[1] * 29)], dash, 2.6, size=15)
        for a, b in edges:
            link(at[a], at[b])
        link(at[8], at[10], (4, 4)); link(at[9], at[10], (4, 4))
        for i, L in ((2, 68), (4, 92), (6, 95), (8, 95)):
            x, y = at[i]; p.arrow([(x, y + 27), (x, y + L)], (4, 4), 2.6, size=15)
        for (x, y), s in zip(at, group):
            p.circle(x, y, 25.5, 2.8); p.text(s[0], x, y, 25, SANS, True, s[1])
    # Diagram.
    p.box('CoC', 607, 1054, 736, 1121); p.box('IG', 847, 1061, 960, 1127); p.box('IA', 850, 1346, 954, 1414); p.box('SI', 857, 753, 956, 822)
    p.circle(669, 1858, 61); p.text('EO', 669, 1858, 48)
    p.arrow([(660, 1794), (659, 1132)], D, 4.6, size=30)
    p.feathers([(656, 1310), (648, 1360), (645, 1430), (650, 1510), (657, 1595)], 10, 15)
    p.arrow([(1000, 433), (850, 530), (745, 640), (688, 790), (664, 900), (658, 1036)], D, size=28)
    p.arrow([(1000, 612), (960, 672), (915, 741)], D)
    p.arrow([(676, 1038), (846, 808)], D)
    p.arrow([(750, 1089), (838, 1091)]); p.arrow([(902, 1055), (902, 834)])
    p.arrow([(1000, 786), (962, 785)]); p.arrow([(1000, 830), (962, 813)], D)
    p.path([(940, 834), (1000, 960)]); p.path([(965, 1096), (1000, 1097)])
    p.arrow([(840, 1368), (676, 1134)], D, size=28)
    p.feathers([(882, 1343), (930, 1275), (965, 1228), (1000, 1190)], 11, 17)
    p.arrow([(1000, 1316), (958, 1344)], size=24); p.path([(962, 1376), (1000, 1376)])
    p.rough([(912, 1418), (950, 1488), (985, 1555), (1000, 1578)], 7, 1.5)
    p.arrow([(1000, 1712), (945, 1615), (912, 1510), (898, 1426)], size=24)
    p.path([(735, 1863), (1000, 1863)], 3.6, D)
    p.save('left.png'); return p


def right():
    p = Panel()
    # Animals between II and EI (tail of the row from the frontal photo).
    for x0, y0, x1, soft in ((302, 262, 481, (80, 120)), (481, 240, 556, (45, 64)), (556, 238, 719, (80, 120))):
        p.add(silhouette('R2', x0, y0, x1, 336, soft, area=(25, 1e9)), x0, y0)
    p.add(silhouette('R', 715, 246, 782, 308, (85, 125), area=(60, 1e9)), 715, 246)
    p.path([(300, 330), (400, 330), (500, 326), (640, 316), (720, 308), (782, 299)], 1.8)
    # Birds strung along II-TT, II-CT, TT-CA.
    p.add(silhouette('R2', 252, 408, 276, 728, (80, 120), area=(20, 1e9)), 252, 408); p.path([(250, 418), (250, 728)], 3)
    for x0, x1, soft in ((268, 482, (80, 120)), (482, 575, (45, 64))):
        p.add(silhouette('R2', x0, 390, x1, 700, soft, poly=[(268, 390), (300, 390), (345, 405), (365, 470), (430, 515), (520, 610), (575, 660), (560, 700), (470, 612), (380, 510), (300, 450)], area=(20, 1e9)), x0, 390)
    p.path([(275, 398), (410, 520), (560, 692)], 2.6)
    p.add(silhouette('R2', 385, 815, 490, 925, (55, 85), poly=[(385, 828), (440, 815), (490, 915), (480, 925), (385, 845)], open_px=5, area=(30, 1e9)), 385, 815)
    # Hunter: the solid figure only (the opening drops the reflected network lines).
    body = [(776, 625), (785, 595), (797, 580), (818, 581), (834, 606), (838, 622), (858, 637), (862, 646), (892, 660), (890, 678), (868, 690), (868, 720), (888, 755), (892, 782), (862, 802), (850, 818), (862, 868), (880, 922), (870, 930), (842, 866), (815, 872), (806, 960), (800, 1010), (795, 1057), (755, 1057), (768, 1035), (775, 930), (795, 890), (793, 820), (803, 800), (797, 728), (775, 706), (752, 718), (735, 716), (712, 690), (704, 655), (712, 645), (745, 636)]
    p.add(silhouette('R', 700, 575, 900, 1062, (95, 130), poly=body, open_px=9, area=(300, 1e9)), 700, 575)
    leg = [(877, 885), (895, 885), (906, 930), (908, 1000), (918, 1025), (942, 1045), (935, 1058), (908, 1052), (895, 985), (880, 940)]
    p.d.polygon([(x * S, y * S) for x, y in leg], fill=255)
    p.d.polygon([(x * S, y * S) for x, y in [(588, 647), (700, 636), (782, 634), (782, 650), (700, 648), (588, 652)]], fill=255)
    p.rough([(540, 805), (548, 850), (557, 900), (556, 1000), (556, 1022)], 9, 2); p.feathers([(533, 805), (545, 838), (562, 862)], 12, 16)
    # Diagram.
    p.circle(235, 355, 61); p.text('II', 235, 355, 48); p.circle(850, 285, 65); p.text('EI', 850, 285, 48)
    p.circle(243, 1373, 62); p.text('EI', 243, 1373, 48)
    for s, *b in (('TT', 186, 731, 297, 801), ('CT', 498, 712, 610, 782), ('EC', 185, 1042, 297, 1112), ('CA', 492, 1025, 610, 1100), ('CC', 790, 1005, 905, 1077), ('AS', 493, 1323, 609, 1399), ('IO', 777, 1304, 898, 1379), ('AP', 193, 1823, 302, 1890), ('Idiota', 753, 1806, 930, 1879)):
        p.box(s, *b)
    p.arrow([(805, 234), (720, 192), (600, 180), (480, 192), (375, 232), (280, 296)], size=24)
    p.path([(0, 433), (80, 395), (172, 370)], 3.6, D); p.path([(0, 612), (80, 500), (172, 396)], 3.6, D)
    p.arrow([(310, 361), (420, 398), (510, 490), (565, 590), (590, 702)])
    p.arrow([(592, 788), (618, 850), (622, 920), (604, 1018)])
    p.rough([(613, 748), (650, 800), (690, 838), (722, 858), (745, 882), (790, 897), (830, 950), (872, 1003)], 7, 2); p.feathers([(712, 852), (740, 878), (770, 890)], 8, 15)
    p.arrow([(300, 770), (487, 757)], size=24); p.path([(0, 786), (180, 779)])
    p.arrow([(300, 760), (420, 870), (532, 1018)]); p.arrow([(300, 803), (410, 900), (518, 1018)])
    p.arrow([(306, 1048), (491, 790)], size=24); p.arrow([(306, 1075), (486, 1068)], size=24)
    p.arrow([(486, 776), (425, 860), (395, 1000), (396, 1120), (430, 1260), (488, 1354)], both=True, size=26)
    p.path([(0, 830), (200, 908), (486, 1024)], 3.6, D)
    p.arrow([(882, 356), (925, 415), (957, 500), (971, 610), (970, 740), (950, 870), (902, 998)], D, 4.6)
    p.feathers([(0, 1190), (60, 1090), (125, 980), (180, 880), (222, 812)], 11, 18)
    p.arrow([(0, 960), (95, 1122), (198, 1318)]); p.arrow([(0, 1097), (176, 1084)])
    p.arrow([(0, 1316), (100, 1274), (250, 1262), (390, 1284), (488, 1325)], size=26); p.arrow([(0, 1376), (174, 1372)], size=24)
    p.add(silhouette('R', 22, 1366, 186, 1412, (62, 88), open_px=5, area=(40, 1e9)), 22, 1366)
    p.arrow([(182, 812), (110, 960), (82, 1130), (92, 1380), (130, 1610), (192, 1806)], D, both=True, size=24)
    p.arrow([(215, 1440), (182, 1530), (180, 1680), (222, 1812)], size=24)
    p.feathers([(254, 1445), (258, 1530), (262, 1600)], 13, 18); p.feathers([(258, 1630), (260, 1720), (256, 1818)], 15, 19)
    p.rough([(0, 1578), (22, 1588), (50, 1614), (96, 1676), (120, 1722), (188, 1818)], 9, 2); p.path([(0, 1712), (88, 1792), (184, 1851)])
    p.arrow([(0, 1863), (180, 1860)], D, 3.6, size=26)
    p.rough([(280, 1818), (330, 1758), (372, 1680), (400, 1636), (448, 1618), (456, 1582), (484, 1542), (552, 1412)], 10, 2)
    p.feathers([(420, 1626), (452, 1612), (458, 1580)], 13, 17); p.head((553, 1402), (520, 1470), 28, 6)
    p.arrow([(306, 1858), (420, 1775), (510, 1640), (552, 1500), (557, 1406)], size=26)
    p.arrow([(616, 1369), (720, 1300), (795, 1200), (829, 1088)], size=28); p.arrow([(848, 1298), (850, 1088)], D, 4.6, size=28)
    p.arrow([(566, 1404), (640, 1440), (730, 1442), (822, 1390)], D, 4.6, True, 28)
    p.arrow([(284, 1421), (420, 1496), (560, 1518), (710, 1498), (826, 1412)], D, 4.6, True, 28)
    p.arrow([(844, 1802), (880, 1700), (893, 1570), (874, 1450), (850, 1388)], D, 4.6, size=28)
    p.rough([(30, 1985), (150, 1980), (250, 1965), (350, 1936), (400, 1902), (500, 1880), (545, 1864), (556, 1845), (610, 1810), (665, 1774), (750, 1760), (830, 1735), (880, 1696), (910, 1686), (940, 1662), (1000, 1650)], 12, 1.8)
    p.save('right.png'); return p


a, b = left(), right()
if len(sys.argv) > 2:                    # optional side-by-side check sheet
    sheet = Image.new('RGB', (2000, 2000), '#cfcac4')
    for i, q in enumerate((a, b)):
        sheet.paste((18, 17, 17), (i * 1000, 0), q.im.resize((1000, 2000), Image.LANCZOS))
    sheet.save(sys.argv[2])
