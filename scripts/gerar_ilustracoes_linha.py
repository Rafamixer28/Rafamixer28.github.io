"""Generate a distinct, product-only illustration for each catalog line lacking a photo."""

from __future__ import annotations

import colorsys
import hashlib
import html
import json
import re
import textwrap
import unicodedata
from collections import OrderedDict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "catalogo.json"
OUTPUT = ROOT / "Imagens" / "linhas"

# These lines have a matching product photo in Imagens/ and receive that photo.
PHOTO_LINES = {
    ("natura", "tododia"),
    ("natura", "kriska"),
    ("natura", "faces"),
    ("natura", "seve"),
    ("natura", "kaiak"),
    ("natura", "lumina"),
    ("avon", "color trend"),
    ("avon", "power stay"),
    ("cool gear", "garrafa de hidratacao"),
}


def normalize(value: str) -> str:
    decomposed = unicodedata.normalize("NFD", value)
    plain = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return plain.lower().strip()


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", normalize(value)).strip("-")


def palette(seed: str) -> tuple[str, str, str]:
    digest = hashlib.sha256(seed.encode("utf-8")).digest()
    hue = int.from_bytes(digest[:2], "big") / 65535
    accent = colorsys.hls_to_rgb(hue, 0.58, 0.70)
    pale = colorsys.hls_to_rgb(hue, 0.95, 0.30)
    ink = colorsys.hls_to_rgb(hue, 0.22, 0.28)
    to_hex = lambda rgb: "#" + "".join(f"{round(channel * 255):02x}" for channel in rgb)
    return to_hex(accent), to_hex(pale), to_hex(ink)


def product_kind(product: dict[str, str]) -> str:
    text = normalize(" ".join((product.get("produto", ""), product.get("categoria", ""))))
    if any(word in text for word in ("batom", "gloss", "lip", "lapis", "delineador", "esmalte", "maquiagem", "blush", "cilios", "base liquida")):
        return "makeup"
    if any(word in text for word in ("garrafa", "bolsa", "bermuda", "boxer", "necessaire", "cordao", "frasqueira")):
        return "accessory"
    if any(word in text for word in ("panela", "pote", "marmita", "copo", "jarra", "travessa", "escorredor", "utensilio", "faca", "colher", "ralador", "descascador", "forma", "microondas", "cozinha")):
        return "home"
    if any(word in text for word in ("perfume", "colonia", "parfum", "body splash", "deo corporal")):
        return "fragrance"
    if any(word in text for word in ("shampoo", "condicionador", "cabelo", "capilar", "pente", "touca", "hair")) or "cabelos" in text:
        return "hair"
    if "perfumaria" in text:
        return "fragrance"
    if "maquiagem" in text:
        return "makeup"
    if "casa e cozinha" in text:
        return "home"
    if "cabelos" in text:
        return "hair"
    if any(word in text for word in ("sabonete", "sabao")):
        return "soap"
    return "care"


def product_art(kind: str, accent: str, ink: str) -> str:
    if kind == "fragrance":
        return f'''<g transform="translate(0 6)">
  <rect x="368" y="245" width="164" height="100" rx="20" fill="{ink}"/>
  <rect x="402" y="196" width="96" height="60" rx="14" fill="{accent}"/>
  <path d="M354 355 Q450 324 546 355 L585 744 Q450 823 315 744 Z" fill="#fff" stroke="{ink}" stroke-width="12"/>
  <rect x="350" y="541" width="200" height="112" rx="12" fill="{accent}" opacity=".92"/>
  <path d="M374 740 Q450 772 526 740" fill="none" stroke="{ink}" stroke-width="8" opacity=".25"/>
</g>'''
    if kind == "makeup":
        return f'''<g transform="translate(0 12)">
  <rect x="345" y="300" width="210" height="455" rx="38" fill="{ink}"/>
  <rect x="368" y="326" width="164" height="388" rx="25" fill="{accent}"/>
  <rect x="377" y="198" width="146" height="140" rx="24" fill="{ink}"/>
  <rect x="394" y="220" width="112" height="105" rx="16" fill="#fff" opacity=".85"/>
  <rect x="382" y="508" width="136" height="70" rx="10" fill="#fff" opacity=".88"/>
</g>'''
    if kind in ("home", "accessory"):
        return f'''<g transform="translate(0 22)">
  <path d="M302 380 Q302 340 342 340 H558 Q598 340 598 380 V720 Q598 764 554 764 H346 Q302 764 302 720 Z" fill="#fff" stroke="{ink}" stroke-width="12"/>
  <path d="M326 454 H574 V697 Q574 738 533 738 H367 Q326 738 326 697 Z" fill="{accent}" opacity=".88"/>
  <path d="M365 344 V282 Q365 235 412 235 H488 Q535 235 535 282 V344" fill="none" stroke="{ink}" stroke-width="18" stroke-linecap="round"/>
  <rect x="376" y="510" width="148" height="82" rx="12" fill="#fff" opacity=".88"/>
</g>'''
    if kind == "hair":
        return f'''<g transform="translate(0 12)">
  <path d="M379 300 Q379 255 424 255 H476 Q521 255 521 300 V350 H547 Q571 350 571 379 V741 Q571 778 534 778 H366 Q329 778 329 741 V379 Q329 350 353 350 H379 Z" fill="#fff" stroke="{ink}" stroke-width="12"/>
  <rect x="352" y="465" width="196" height="150" rx="18" fill="{accent}"/>
  <rect x="393" y="218" width="114" height="54" rx="14" fill="{ink}"/>
  <rect x="382" y="517" width="136" height="48" rx="9" fill="#fff" opacity=".9"/>
</g>'''
    if kind == "soap":
        return f'''<g transform="translate(0 18)">
  <rect x="292" y="408" width="316" height="250" rx="60" fill="#fff" stroke="{ink}" stroke-width="12"/>
  <rect x="316" y="442" width="268" height="180" rx="44" fill="{accent}"/>
  <path d="M350 491 Q450 460 550 491" fill="none" stroke="#fff" stroke-width="10" opacity=".65"/>
  <path d="M356 563 Q450 588 544 563" fill="none" stroke="#fff" stroke-width="8" opacity=".5"/>
</g>'''
    return f'''<g transform="translate(0 8)">
  <path d="M382 290 Q382 251 421 251 H479 Q518 251 518 290 V342 H545 Q573 342 573 372 V738 Q573 776 535 776 H365 Q327 776 327 738 V372 Q327 342 355 342 H382 Z" fill="#fff" stroke="{ink}" stroke-width="12"/>
  <rect x="350" y="464" width="200" height="146" rx="18" fill="{accent}"/>
  <rect x="378" y="509" width="144" height="55" rx="10" fill="#fff" opacity=".9"/>
</g>'''


def make_svg(brand: str, line: str, product: dict[str, str]) -> str:
    seed = f"{brand}|{line}"
    accent, pale, ink = palette(seed)
    kind = product_kind(product)
    line_lines = textwrap.wrap(line, width=22) or [line]
    line_font = 43 if max(map(len, line_lines), default=0) <= 18 else 34
    line_text = "".join(
        f'<text x="450" y="{941 + index * 45}" text-anchor="middle" font-family="Arial, sans-serif" font-size="{line_font}" font-weight="700" fill="{ink}">{html.escape(part)}</text>'
        for index, part in enumerate(line_lines[:2])
    )
    brand_text = html.escape(brand)
    pattern_x = 92 + int.from_bytes(hashlib.sha256(seed.encode()).digest()[2:4], "big") % 716
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1125" viewBox="0 0 900 1125" role="img" aria-labelledby="title desc">
<title id="title">Ilustração de {html.escape(line)}, {brand_text}</title>
<desc id="desc">Embalagem ilustrada de produto em paleta exclusiva para a linha {html.escape(line)}.</desc>
<defs>
  <linearGradient id="background" x1="0" y1="0" x2="1" y2="1"><stop stop-color="{pale}"/><stop offset="1" stop-color="#fffdfc"/></linearGradient>
  <linearGradient id="package" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="{pale}"/></linearGradient>
  <filter id="shadow" x="-25%" y="-25%" width="150%" height="160%"><feDropShadow dx="0" dy="22" stdDeviation="18" flood-color="{ink}" flood-opacity=".16"/></filter>
</defs>
<rect width="900" height="1125" fill="url(#background)"/>
<circle cx="{pattern_x}" cy="190" r="250" fill="{accent}" opacity=".12"/>
<circle cx="{900 - pattern_x}" cy="870" r="310" fill="{accent}" opacity=".09"/>
<path d="M0 802 Q225 720 450 802 T900 802 V1125 H0Z" fill="{accent}" opacity=".08"/>
<g filter="url(#shadow)">{product_art(kind, accent, ink)}</g>
<rect x="242" y="866" width="416" height="8" rx="4" fill="{accent}" opacity=".4"/>
{line_text}
<text x="450" y="1070" text-anchor="middle" font-family="Arial, sans-serif" font-size="25" font-weight="600" letter-spacing="4" fill="{ink}" opacity=".72">{brand_text.upper()}</text>
</svg>'''


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    lines: OrderedDict[tuple[str, str], dict[str, str]] = OrderedDict()
    for product in catalog:
        key = (normalize(product["marca"]), normalize(product["linha"]))
        lines.setdefault(key, product)

    OUTPUT.mkdir(parents=True, exist_ok=True)
    generated = 0
    for (brand_key, line_key), product in lines.items():
        if (brand_key, line_key) in PHOTO_LINES:
            continue
        brand = product["marca"]
        line = product["linha"]
        target = OUTPUT / f"{slug(brand)}-{slug(line)}.svg"
        target.write_text(make_svg(brand, line, product), encoding="utf-8")
        generated += 1
    print(f"Generated {generated} unique line illustrations for {len(lines)} brand/line groups.")


if __name__ == "__main__":
    main()
