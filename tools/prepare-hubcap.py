"""Medallion picture for src/hubcap.js, flattened from the front photo.

usage: python tools/prepare-hubcap.py photo.jpg   (needs pillow, numpy, scipy)
"""
import sys
import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import map_coordinates

F, CENTRE = 1500, (750, 1000)                         # pinhole model of the 1500 x 2000 photo
ROT = np.array([[0.99721, -0.02116, -0.07163], [0.01575, 0.99704, -0.07527], [0.07301, 0.07393, 0.99459]])
MOVE = np.array([0.0131, 0.0223, 0.7877])             # solved camera pose
N, W = 768, .192
photo = ImageOps.exif_transpose(Image.open(sys.argv[1])).convert('RGB')
img = np.asarray(photo, float)
g = (np.arange(N) + .5) / N * W - W / 2
x, y = np.meshgrid(g, -g)
p = np.stack([x, y, np.full_like(x, .0785)], -1) @ ROT.T * [1, -1, -1] + MOVE
u, v = p[..., 0] / p[..., 2] * F + CENTRE[0], p[..., 1] / p[..., 2] * F + CENTRE[1]
out = np.stack([map_coordinates(img[..., c], [v, u], order=1) for c in range(3)], -1)
Image.fromarray(out.clip(0, 255).astype('uint8')).save('assets/furniture/hubcap-medallion.webp', quality=86, method=6)
