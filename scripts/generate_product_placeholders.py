"""Create three small, product-only raster placeholders for the public catalog."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "Imagens"
SIZE = (900, 1125)


def gradient(top: tuple[int, int, int], bottom: tuple[int, int, int]) -> Image.Image:
    image = Image.new("RGB", SIZE)
    pixels = image.load()
    for y in range(SIZE[1]):
        ratio = y / (SIZE[1] - 1)
        color = tuple(round(top[i] * (1 - ratio) + bottom[i] * ratio) for i in range(3))
        for x in range(SIZE[0]):
            pixels[x, y] = color
    return image


def add_backdrop(image: Image.Image, accent: tuple[int, int, int]) -> None:
    layer = Image.new("RGBA", SIZE, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    draw.ellipse((-250, 110, 430, 790), fill=(*accent, 42))
    draw.ellipse((510, 470, 1190, 1150), fill=(*accent, 32))
    draw.rounded_rectangle((105, 90, 795, 1035), radius=56, outline=(*accent, 45), width=4)
    image.paste(layer, (0, 0), layer)


def add_product_shadow(image: Image.Image) -> Image.Image:
    shadow = Image.new("RGBA", SIZE, (0, 0, 0, 0))
    draw = ImageDraw.Draw(shadow)
    draw.ellipse((240, 865, 660, 960), fill=(62, 37, 55, 55))
    shadow = shadow.filter(ImageFilter.GaussianBlur(25))
    image.paste(shadow, (0, 0), shadow)
    return image


def save_variant(name: str, top: tuple[int, int, int], bottom: tuple[int, int, int], accent: tuple[int, int, int], style: str) -> None:
    image = gradient(top, bottom).convert("RGBA")
    add_backdrop(image, accent)
    add_product_shadow(image)
    draw = ImageDraw.Draw(image)

    if style == "bottle":
        draw.rounded_rectangle((335, 335, 565, 815), radius=54, fill=(255, 255, 255, 238), outline=accent, width=10)
        draw.rounded_rectangle((375, 274, 525, 360), radius=22, fill=accent)
        draw.rounded_rectangle((400, 216, 500, 286), radius=18, fill=(255, 255, 255, 230), outline=accent, width=8)
        draw.rounded_rectangle((365, 540, 535, 690), radius=24, fill=(*accent, 115))
        draw.rounded_rectangle((400, 582, 500, 644), radius=10, fill=(255, 255, 255, 198))
        draw.arc((352, 360, 548, 790), 65, 295, fill=(255, 255, 255, 220), width=8)
    elif style == "tube":
        draw.polygon([(370, 340), (530, 340), (560, 755), (340, 755)], fill=(255, 255, 255, 238), outline=accent)
        draw.rounded_rectangle((370, 285, 530, 365), radius=22, fill=accent)
        draw.rounded_rectangle((405, 735, 495, 840), radius=14, fill=(*accent, 205))
        draw.rounded_rectangle((370, 500, 530, 640), radius=20, fill=(*accent, 110))
        draw.rounded_rectangle((400, 548, 500, 602), radius=9, fill=(255, 255, 255, 205))
        draw.line((388, 395, 505, 395), fill=(255, 255, 255, 225), width=8)
    else:
        draw.rounded_rectangle((300, 405, 600, 760), radius=72, fill=(255, 255, 255, 240), outline=accent, width=10)
        draw.rounded_rectangle((330, 340, 570, 430), radius=30, fill=accent)
        draw.rounded_rectangle((358, 520, 542, 650), radius=26, fill=(*accent, 118))
        draw.rounded_rectangle((394, 560, 506, 616), radius=10, fill=(255, 255, 255, 210))
        draw.arc((330, 435, 570, 735), 55, 300, fill=(255, 255, 255, 210), width=8)

    draw.ellipse((345, 875, 555, 915), fill=(*accent, 95))
    image.convert("RGB").save(OUTPUT / name, format="PNG", optimize=True)


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    save_variant("placeholder-rosa.png", (255, 221, 231), (255, 249, 246), (196, 91, 131), "bottle")
    save_variant("placeholder-lilas.png", (235, 226, 250), (255, 249, 253), (128, 95, 166), "tube")
    save_variant("placeholder-pessego.png", (255, 236, 211), (250, 250, 243), (184, 119, 76), "jar")
    print("Created three 900 x 1125 PNG catalog placeholders.")


if __name__ == "__main__":
    main()
