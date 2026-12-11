"""Turns the text of a SIMULATED credit advice into something like a phone photo of it.

    pnpm -s --filter @ebo/worker cli sample-advice ravi-code-works | python3 scripts/demo-photo.py advice.jpg

Needs Pillow. The text comes from stdin; the picture is the same every time.
"""
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

out = sys.argv[1]
lines = sys.stdin.read().rstrip().splitlines()
FONTS = ["NotoSansMono-Regular.ttf", "DejaVuSansMono.ttf", "LiberationMono-Regular.ttf", "consola.ttf", "Menlo.ttc"]


def font(size):
    for name in FONTS:
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


W, H = 1500, 2000
paper = Image.new("RGB", (W, H), (250, 248, 242))
d = ImageDraw.Draw(paper)
size = 34
while size > 18 and max(d.textlength(l, font=font(size)) for l in lines) > W - 200:
    size -= 1
for i, line in enumerate(lines):
    d.text((100, 140 + i * int(size * 1.75)), line, font=font(size), fill=(38, 38, 46))

# Lay the page on a desk, a little crooked and seen from below.
w, h = 1700, 2200
src = [(130, 120), (1585, 175), (1640, 2110), (70, 2060)]  # where the page's corners land


def coefficients(dst, frm):
    """The 8 numbers Image.transform wants, mapping output points back to input points."""
    m = []
    for (x, y), (u, v) in zip(dst, frm):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y, v])
    for c in range(8):
        p = max(range(c, 8), key=lambda r: abs(m[r][c]))
        m[c], m[p] = m[p], m[c]
        m[c] = [x / m[c][c] for x in m[c]]
        for r in range(8):
            if r != c:
                k = m[r][c]
                m[r] = [a - k * b for a, b in zip(m[r], m[c])]
    return [row[8] for row in m]


co = coefficients(src, [(0, 0), (W, 0), (W, H), (0, H)])
photo = Image.new("RGB", (w, h), (92, 70, 52))
mask = Image.new("L", (W, H), 255).transform((w, h), Image.Transform.PERSPECTIVE, co, Image.Resampling.BICUBIC)
shadow = ImageChops.offset(mask, 18, 24).filter(ImageFilter.GaussianBlur(22)).point(lambda v: v * 0.55)
photo.paste((20, 14, 10), mask=shadow)
photo.paste(paper.transform((w, h), Image.Transform.PERSPECTIVE, co, Image.Resampling.BICUBIC), mask=mask)

# Uneven room light, a soft focus and sensor noise.
light = Image.new("L", (w // 20, h // 20))
light.putdata([int(255 - 80 * (0.6 * x / (w // 20) + 0.4 * y / (h // 20))) for y in range(h // 20) for x in range(w // 20)])
photo = ImageChops.multiply(photo, light.resize((w, h), Image.Resampling.BICUBIC).convert("RGB")).filter(ImageFilter.GaussianBlur(0.8))
random.seed(7)
noise = Image.frombytes("L", (w // 2, h // 2), bytes(int(min(255, max(0, random.gauss(128, 9)))) for _ in range((w // 2) * (h // 2)))).resize((w, h))
photo = ImageChops.add(photo, noise.convert("RGB"), 1, -128)
photo.save(out, quality=82)
