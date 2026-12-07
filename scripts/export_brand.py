"""Render Avyra's vector identity and Android launcher assets.

Requires Pillow, fontTools and Playwright with Chromium installed.
Run from any directory: python scripts/export_brand.py
"""
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
import json
import xml.etree.ElementTree as ET

from PIL import Image, ImageDraw, ImageFont
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "brand/exports"
RES = ROOT / "app/src/main/res"
PALETTE = ["#5B173F", "#C93672", "#FF7A45"]
# Symmetric outer silhouette; the counter stays separate from the lower opening.
MARK = (
    "M250 860 C173 860 126 779 161 710 L425 193 "
    "C461 122 563 122 599 193 L863 710 C898 779 851 860 774 860 "
    "C733 860 698 838 679 801 L568 650 C545 605 479 605 456 650 "
    "L345 801 C326 838 291 860 250 860 Z "
    "M446 388 Q446 364 467 376 L607 457 Q628 469 607 481 "
    "L467 562 Q446 574 446 550 Z"
)
GRADIENT = '''<defs><linearGradient id="avyra" x1="96" y1="96" x2="928" y2="928" gradientUnits="userSpaceOnUse">
<stop stop-color="#5B173F"/><stop offset=".52" stop-color="#C93672"/><stop offset="1" stop-color="#FF7A45"/>
</linearGradient></defs>'''


def svg(body, width=1024, height=1024):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">{body}</svg>\n'


def mark(fill="white", transform=""):
    return f'<path fill="{fill}" fill-rule="evenodd" d="{MARK}" transform="{transform}"/>'


def tile(radius=224, scale=1):
    transform = f"translate({512 * (1-scale)} {512 * (1-scale)}) scale({scale})"
    return GRADIENT + f'<rect width="1024" height="1024" rx="{radius}" fill="url(#avyra)"/>' + mark(transform=transform)


def word_paths():
    # Outline the wordmark so exports do not depend on an installed font.
    font = TTFont("C:/Windows/Fonts/seguisb.ttf")
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    units = font["head"].unitsPerEm
    x = 0
    paths = []
    for char in "Avyra":
        name = cmap[ord(char)]
        pen = SVGPathPen(glyphs)
        glyphs[name].draw(pen)
        paths.append(f'<path transform="translate({x} 0)" d="{pen.getCommands()}"/>')
        x += font["hmtx"].metrics[name][0] - 35
    return "".join(paths), x, units


def vector_xml(foreground=False):
    group = '<group android:pivotX="512" android:pivotY="512" android:scaleX="0.70" android:scaleY="0.70">' if foreground else ""
    return f'''<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="{108 if foreground else 24}dp" android:height="{108 if foreground else 24}dp"
    android:viewportWidth="1024" android:viewportHeight="1024">
    {group}<path android:fillColor="#FFFFFFFF" android:fillType="evenOdd" android:pathData="{MARK}"/>{'</group>' if foreground else ''}
</vector>
'''


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    paths, _, units = word_paths()
    # Shared geometry across icon, wordmark, notification and themed icon.
    assets = {
        "icon": svg(tile()),
        "icon-solid": svg(tile(radius=0)),
        "mark-gradient": svg(GRADIENT + mark("url(#avyra)")),
        "mark-white": svg(mark()),
        "mark-solid-white": svg(mark("#FFFFFF")),
        "mark-black": svg(mark("#15121A")),
        "mark-solid": svg(mark(PALETTE[1])),
        "android-foreground": svg(mark(transform="translate(153.6 153.6) scale(.70)")),
        "android-background": svg(GRADIENT + '<rect width="1024" height="1024" fill="url(#avyra)"/>'),
    }
    for theme, color in [("light", "#20151E"), ("dark", "#FFFFFF")]:
        body = f'<g transform="translate(64 64) scale(.375)">{tile()}</g>'
        body += f'<g fill="{color}" transform="translate(506 342) scale({330/units} {-330/units})">{paths}</g>'
        assets[f"wordmark-{theme}"] = svg(body, 1400, 512)
        body = f'<g transform="translate(256 64) scale(.5)">{tile()}</g>'
        body += f'<g fill="{color}" transform="translate(245 782) scale({220/units} {-220/units})">{paths}</g>'
        assets[f"stacked-{theme}"] = svg(body, 1024, 896)
    assets["wordmark-solid-white"] = svg(
        f'<g transform="translate(64 64) scale(.375)">{mark("#FFFFFF")}</g>'
        f'<g fill="#FFFFFF" transform="translate(506 342) scale({330/units} {-330/units})">{paths}</g>',
        1400, 512,
    )
    assets["stacked-solid-white"] = svg(
        f'<g transform="translate(256 64) scale(.5)">{mark("#FFFFFF")}</g>'
        f'<g fill="#FFFFFF" transform="translate(245 782) scale({220/units} {-220/units})">{paths}</g>',
        1024, 896,
    )
    assets["feature-graphic"] = svg(
        '<rect width="1024" height="500" fill="#19131B"/>'
        f'<g transform="translate(92 110) scale(.27)">{tile()}</g>'
        f'<g fill="white" transform="translate(424 310) scale({208/units} {-208/units})">{paths}</g>',
        1024, 500,
    )
    for name, source in assets.items():
        (OUT / f"avyra-{name}.svg").write_text(source, encoding="utf-8")
    (ROOT / "app/src/main/assets/Logo.svg").write_text(assets["icon"], encoding="utf-8")
    (ROOT / "app/src/main/assets/LogoTransparent.svg").write_text(assets["mark-gradient"], encoding="utf-8")
    for name in ["ic_logo", "ic_notification_logo", "ic_launcher_foreground"]:
        (RES / f"drawable/{name}.xml").write_text(vector_xml(name == "ic_launcher_foreground"), encoding="utf-8")

    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(device_scale_factor=2)

        def render(source):
            page.set_content('<style>html,body{margin:0;background:transparent}svg{display:block}</style>' + source)
            return Image.open(BytesIO(page.locator("svg").screenshot(omit_background=True))).convert("RGBA")

        images = {}
        for name, source in assets.items():
            img = render(source)
            img.save(OUT / f"avyra-{name}.png")
            images[name] = img
        for name in ["mark-solid-white", "wordmark-solid-white", "stacked-solid-white"]:
            img = images[name]
            assert img.getchannel("A").getextrema() == (0, 255)
            assert all(pixel[:3] == (255, 255, 255) for pixel in img.getdata() if pixel[3] > 0)
        for size in [16, 32, 48, 64, 128, 192, 256, 512, 1024]:
            images["icon"].resize((size, size), Image.Resampling.LANCZOS).save(OUT / f"avyra-icon-{size}.png")
        images["wordmark-dark"].save(ROOT / "Logo.png")
        for theme, background in [("light", "#F5F2F4"), ("dark", "#19131B")]:
            img = images[f"wordmark-{theme}"]
            opaque = Image.new("RGB", img.size, background)
            opaque.paste(img, mask=img.getchannel("A"))
            opaque.save(OUT / f"avyra-wordmark-{theme}-solid.png")
        images["feature-graphic"].resize((1024,500),Image.Resampling.LANCZOS).convert("RGB").save(OUT / "avyra-feature-graphic.png")
        images["icon"].save(OUT / "favicon.ico", sizes=[(16,16),(32,32),(48,48),(64,64),(128,128),(256,256)])
        images["icon"].resize((1024, 1024), Image.Resampling.LANCZOS).save(ROOT / "brand/AvyraLogo.png")
        images["icon-solid"].resize((512, 512), Image.Resampling.LANCZOS).convert("RGB").save(ROOT / "app/src/main/ic_launcher-playstore.png")
        for density, size in [("mdpi",48), ("hdpi",72), ("xhdpi",96), ("xxhdpi",144), ("xxxhdpi",192)]:
            for round_icon in [False, True]:
                # Legacy icons use the same optical mark size as the adaptive icon.
                source = svg(tile(radius=512 if round_icon else 224, scale=.78))
                img = render(source).resize((size,size), Image.Resampling.LANCZOS)
                img.save(RES / f"mipmap-{density}/ic_launcher{'_round' if round_icon else ''}.webp", lossless=True)
        browser.close()

    # Review sheet uses the actual exported assets, including small-size samples.
    sheet = Image.new("RGB", (1800, 1300), "#F5F2F4")
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype("C:/Windows/Fonts/seguisb.ttf", 36)
    small = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 23)
    draw.text((64,40), "Avyra / refined identity", fill="#20151E", font=font)
    sheet.paste("#19131B", (900,110,1800,620))
    for name, xy in [("wordmark-light",(35,220)), ("wordmark-dark",(935,220))]:
        img = images[name].copy()
        img.thumbnail((830,304), Image.Resampling.LANCZOS)
        sheet.paste(img, xy, img)
    for name, xy, label in [("icon",(80,700),"App icon"), ("mark-gradient",(490,700),"Transparent mark"), ("mark-solid",(900,700),"Solid color"), ("mark-black",(1310,700),"Monochrome")]:
        img = images[name].resize((300,300),Image.Resampling.LANCZOS)
        sheet.paste(img,xy,img)
        draw.text((xy[0],1040),label,fill="#20151E",font=small)
    draw.text((80,1140),"Original palette",fill="#20151E",font=small)
    for i,color in enumerate(PALETTE):
        x=320+i*225
        draw.rounded_rectangle((x,1130,x+52,1182),radius=12,fill=color)
        draw.text((x+64,1140),color,fill="#20151E",font=small)
    for i,size in enumerate([24,32,48,64]):
        img=images["icon"].resize((size,size),Image.Resampling.LANCZOS)
        sheet.paste(img,(1180+i*125,1130),img)
        draw.text((1180+i*125,1210),f"{size}px",fill="#20151E",font=small)
    sheet.save(OUT / "avyra-brand-preview.png")
    (OUT / "palette.json").write_text(json.dumps(dict(zip(["plum","pink","orange"], PALETTE)),indent=2)+"\n")
    # Cheap export integrity checks: dimensions, opacity, and Android XML parsing.
    for path in RES.glob("mipmap-*/ic_launcher*.webp"):
        with Image.open(path) as img:
            assert img.width == img.height
    with Image.open(ROOT / "app/src/main/ic_launcher-playstore.png") as img:
        assert img.size == (512,512) and img.mode == "RGB"
    assert images["icon-solid"].getextrema()[3] == (255,255)
    assert images["mark-gradient"].getextrema()[3] == (0,255)
    for name in ["ic_logo","ic_notification_logo","ic_launcher_foreground"]:
        ET.parse(RES / f"drawable/{name}.xml")
    with ZipFile(ROOT / "brand/Avyra-Brand-Kit.zip", "w", ZIP_DEFLATED) as archive:
        for path in sorted(OUT.glob("*")) + [ROOT / "brand/README.md"]:
            archive.write(path, str(path.relative_to(ROOT / "brand")))
    print(f"Exported {len(assets)} SVG/PNG variants, icon sizes, and Android resources to {OUT}")


if __name__ == "__main__":
    main()
