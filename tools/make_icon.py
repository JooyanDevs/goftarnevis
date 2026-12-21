# Builds app/assets/icon.png + icon.ico for GoftarNevis (GPL-3.0-or-later).
from PIL import Image, ImageDraw
import os

SIZE = 512
img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
px = img.load()
# vertical ink-teal gradient inside a rounded square
top = (16, 61, 62)
bottom = (11, 42, 46)
r = 112
for y in range(SIZE):
    t = y / (SIZE - 1)
    c = tuple(int(top[i] * (1 - t) + bottom[i] * t) for i in range(3)) + (255,)
    for x in range(SIZE):
        px[x, y] = c
mask = Image.new("L", (SIZE, SIZE), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, SIZE - 1, SIZE - 1], radius=r, fill=255)
img.putalpha(mask)

d = ImageDraw.Draw(img)
cream = (244, 240, 230, 255)
saffron = (232, 163, 61, 255)
# waveform bars (symmetric around the vertical center, RTL reading gesture: tall bars toward the right)
bars = [(150, 44), (206, 86), (262, 132), (318, 96), (374, 150)]
cx = 256
for i, (x, h) in enumerate(bars):
    w = 30
    color = saffron if i == 4 else cream
    d.rounded_rectangle([x - w // 2, cx - h // 2, x + w // 2, cx + h // 2], radius=15, fill=color)
# small baseline dot on the left (start of speech)
d.ellipse([92, cx - 12, 116, cx + 12], fill=(244, 240, 230, 190))

out_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "assets")
os.makedirs(out_dir, exist_ok=True)
img.resize((256, 256), Image.LANCZOS).save(os.path.join(out_dir, "icon.png"))
img.save(os.path.join(out_dir, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("icon written to", out_dir)
