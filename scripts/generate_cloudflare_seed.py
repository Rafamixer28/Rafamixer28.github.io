"""Create a zero-stock D1 seed from the public product list, without prices."""

from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "catalogo.json"
OUTPUT = ROOT / "cloudflare-admin" / "migrations" / "0002_seed_catalog.sql"
PHOTO_LINES = {
    ("natura", "tododia"): "./Imagens/creme-corporal.jpg",
    ("natura", "kriska"): "./Imagens/kriska.jpg",
    ("natura", "faces"): "./Imagens/faces.jpg",
    ("natura", "seve"): "./Imagens/seve.jpg",
    ("natura", "kaiak"): "./Imagens/colonia-kaiak.jpg",
    ("natura", "lumina"): "./Imagens/cabelos.jpg",
    ("avon", "color trend"): "./Imagens/color-trend.jpg",
    ("avon", "power stay"): "./Imagens/maquiagem.jpg",
    ("cool gear", "garrafa de hidratacao"): "./Imagens/garrafas.jpg",
}


def norm(value: str) -> str:
    value = unicodedata.normalize("NFD", value or "")
    return "".join(char for char in value if unicodedata.category(char) != "Mn").lower().strip()


def slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", norm(value)).strip("-")


def sql(value: object) -> str:
    return "'" + str(value or "").replace("'", "''") + "'"


def image_for(brand: str, product: str) -> str:
    photo = PHOTO_LINES.get((norm(brand), norm(product)))
    if photo:
        return photo
    return f"./Imagens/linhas/{slug(brand)}-{slug(product)}.svg"


def main() -> None:
    data = json.loads(CATALOG.read_text(encoding="utf-8"))
    rows = []
    keys = set()
    for index, item in enumerate(data, 1):
        brand = str(item.get("marca", "")).strip()
        product = str(item.get("linha", "")).strip()  # marketing family: Tododia, Kriska, etc.
        line = str(item.get("produto", "")).strip()   # item type: Body Splash, Creme, etc.
        fragrance = str(item.get("variacao", "")).strip()
        extra = str(item.get("detalhe", "")).strip()
        match_key = json.dumps([norm(x) for x in (brand, product, line, fragrance, extra)], ensure_ascii=False, separators=(",", ":"))
        if match_key in keys:
            raise SystemExit(f"Duplicate item identity in catalog source: {brand} / {product} / {line} / {fragrance}")
        keys.add(match_key)
        row_id = hashlib.sha256(f"{index}\x1f{match_key}".encode("utf-8")).hexdigest()[:24]
        values = [
            row_id,
            match_key,
            brand,
            product,
            line,
            fragrance,
            extra,
            str(item.get("categoria", "")).strip(),
            "",        # product size/detail quantity; editable by admin only
            "0",       # stock unavailable until imported/entered by admin
            "",
            "",
            image_for(brand, product),
        ]
        rows.append("(" + ", ".join(sql(value) for value in values) + ")")

    columns = "id, match_key, marca, produto, linha, fragrancia, extra, categoria, quantidade, unidades, validade_min, validade_max, imagem_path"
    statements = [
        "-- Public product list only; private stock starts at zero. No price is stored.",
        "INSERT INTO catalog_items (" + columns + ") VALUES\n" + ",\n".join(rows) + "\nON CONFLICT(match_key) DO NOTHING;",
        "",
    ]
    OUTPUT.write_text("\n".join(statements), encoding="utf-8")
    print(f"Created {OUTPUT.relative_to(ROOT)} with {len(rows)} records at zero stock; no price data included.")


if __name__ == "__main__":
    main()
