"""Front-panel picture and a seamless sheet tile for src/fold.js, from the site photo.

usage: python tools/prepare-fold.py photo.jpg   (needs pillow, numpy, scipy)
"""
import sys
import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import gaussian_filter

OUT = 'assets/furniture/'
W, H, S = .5, 1.1, 1400                              # metres, pixels per metre
QUAD = [(105, 1042.5), (468.5, 1031), (474, 1762), (120, 1871.5)]  # panel corners TL TR BR BL
HOLE = (.257, .549, .245)                            # collar: x, z, radius (m)
w, h = round(W * S), round(H * S)
photo = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
rows, rhs = [], []
for (x, y), (u, v) in zip([(0, 0), (w, 0), (w, h), (0, h)], QUAD):
    rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
    rhs += [u, v]
flat = np.asarray(photo.transform((w, h), Image.PERSPECTIVE, np.linalg.solve(rows, rhs), Image.BICUBIC), float)
# Even out the room light: divide by a wide blur that ignores the opening.
yy, xx = np.mgrid[0:h, 0:w] / S
keep = (np.hypot(xx - HOLE[0], (H - yy) - HOLE[1]) > HOLE[2]).astype(float)
weight = np.maximum(gaussian_filter(keep, 90), 1e-3)
even = np.empty_like(flat)
for c, grey in enumerate((160, 161, 157)):
    light = gaussian_filter(flat[..., c] * keep, 90) / weight
    even[..., c] = np.clip(flat[..., c] * grey / np.maximum(light, 40), 0, 255)
Image.fromarray(even.astype('uint8')).resize((640, 1408), Image.LANCZOS).save(OUT + 'fold-front.webp', quality=84, method=6)
# Clean patch (metres from the left / bottom), mirrored into a repeating tile.
x0, x1, z0, z1 = .08, .36, .135, .235
p = even[round((H - z1) * S):round((H - z0) * S), round(x0 * S):round(x1 * S)]
for c, grey in enumerate((160, 161, 157)):
    p[..., c] = np.clip(p[..., c] * grey / gaussian_filter(p[..., c], 25, mode='reflect'), 0, 255)
p = np.concatenate([p, p[:, ::-1]], 1)
p = np.concatenate([p, p[::-1]], 0)
Image.fromarray(p.astype('uint8')).resize((640, 228), Image.LANCZOS).save(OUT + 'fold-sheet.webp', quality=82, method=6)
