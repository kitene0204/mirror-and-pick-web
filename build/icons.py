# 파비콘·OG 이미지 만들기 (favicon.svg 와 같은 그림)
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent

def icon(size, round_corner=True):
    s = 16
    im = Image.new("RGBA", (64 * s, 64 * s), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    box = lambda x, y, w, h: [x * s, y * s, (x + w) * s, (y + h) * s]
    d.rounded_rectangle(box(0, 0, 64, 64), 14 * s if round_corner else 0, "#1f5fbf")
    d.rounded_rectangle(box(17, 9, 30, 46), 6 * s, "#ffffff")
    d.rounded_rectangle(box(21, 16, 22, 30), 2 * s, "#16263d")
    d.polygon([(x * s, y * s) for x, y in [(21, 43), (29, 33), (35, 40), (39, 36), (43, 41), (43, 46), (21, 46)]], "#8ab8ff")
    d.ellipse(box(32.5, 19.5, 7, 7), "#ffd45c")
    d.ellipse(box(30, 48.5, 4, 4), "#1f5fbf")
    return im.resize((size, size), Image.LANCZOS)

icon(32).save(ROOT / "favicon-32x32.png")
icon(180, False).save(ROOT / "apple-touch-icon.png")
icon(512).save(ROOT / "icon-512.png")

og = Image.new("RGB", (1200, 630), "#1f3a5f")
d = ImageDraw.Draw(og)
pic = icon(360)
og.paste(pic, (90, 135), pic)
big = ImageFont.truetype("C:/Windows/Fonts/malgunbd.ttf", 82)
small = ImageFont.truetype("C:/Windows/Fonts/malgun.ttf", 40)
d.text((510, 190), "Mirror & Pick", font=big, fill="#ffffff")
d.text((510, 320), "폰을 USB로 꽂고", font=small, fill="#c8dcff")
d.text((510, 380), "화면 보기 · 사진 고르기", font=small, fill="#c8dcff")
og.save(ROOT / "og-image.png")
