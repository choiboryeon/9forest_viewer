"""Flatten the photo of the 1300 x 1620 mm painting into assets/artworks/canvas-162/.

usage: python tools/prepare-canvas162.py photo.jpg   (1500 x 2000 px; needs pillow, numpy)
"""
import sys
import numpy as np
from PIL import Image, ImageOps

# Corners of the painted face in the photo: top left, top right, bottom right, bottom left.
FACE = [(142, 253), (1418.5, 299), (1371.5, 1804), (175.5, 1820.5)]
W, H = 1300, 1620
photo = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
assert photo.size == (1500, 2000)
A, b = [], []
for (x, y), (u, v) in zip([(0, 0), (W, 0), (W, H), (0, H)], FACE):
    A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
    b += [u, v]
flat = photo.transform((W, H), Image.PERSPECTIVE, np.linalg.solve(np.array(A, float), np.array(b, float)), Image.BICUBIC)
flat.save('assets/artworks/canvas-162/canvas.webp', quality=84, method=6)
flat.resize((321, 400), Image.LANCZOS).save('assets/artworks/canvas-162/thumb.webp', quality=82)
