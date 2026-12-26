#!/usr/bin/env python3
"""Genera iconos PNG optimizados y miniaturas WebP para Fichas-soplado.

Uso:
    python3 scripts/build-thumbs.py

Salidas:
    - img/icons/logo-84.png (84x84 PNG)
    - img/icons/apple-touch-icon-180.png (180x180 PNG)
    - img/icons/icon-192.png (192x192 PNG)
    - img/icons/icon-512.png (512x512 PNG)
    - img/icons/icon-maskable-512.png (512x512 PNG con padding seguro ~15% sobre #0F172A)
    - logo.png (192x192 PNG real optimizado)
    - img/envases/thumbs/<stem>-160.webp (ancho 160 px, quality=80, method=6)
    - img/envases/thumbs/<stem>-320.webp (ancho 320 px, quality=82, method=6)
"""

from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
LOGO_PATH = ROOT / "logo.png"
ICONS_DIR = ROOT / "img" / "icons"
ENVASES_DIR = ROOT / "img" / "envases"
THUMBS_DIR = ENVASES_DIR / "thumbs"

MASKABLE_BG = (15, 23, 42, 255)  # #0F172A
MASKABLE_PADDING_RATIO = 0.15

RESAMPLE = Image.Resampling.LANCZOS


def fmt_kb(num_bytes: int) -> str:
    return f"{num_bytes / 1024:.1f} KB"


def build_icons() -> None:
    if not LOGO_PATH.exists():
        raise FileNotFoundError(f"No se encontró el logo en {LOGO_PATH}")

    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    orig_size = LOGO_PATH.stat().st_size

    with Image.open(LOGO_PATH) as raw:
        orig_fmt = raw.format
        orig_dims = raw.size
        src = ImageOps.exif_transpose(raw).convert("RGBA")
        # Cargar completamente en memoria antes de sobreescribir logo.png
        src.load()

    print(f"Logo original: {orig_fmt} {orig_dims[0]}x{orig_dims[1]} ({fmt_kb(orig_size)})")

    icon_specs = [
        (ICONS_DIR / "logo-84.png", 84),
        (ICONS_DIR / "apple-touch-icon-180.png", 180),
        (ICONS_DIR / "icon-192.png", 192),
        (ICONS_DIR / "icon-512.png", 512),
    ]

    for out_path, size in icon_specs:
        resized = src.resize((size, size), RESAMPLE)
        resized.save(out_path, format="PNG", optimize=True)
        print(f"  -> {out_path.relative_to(ROOT)}: {size}x{size} PNG ({fmt_kb(out_path.stat().st_size)})")

    # Icono maskable 512x512 con padding seguro ~15% por lado sobre #0F172A
    canvas_size = 512
    inner_size = round(canvas_size * (1 - 2 * MASKABLE_PADDING_RATIO))
    offset = (canvas_size - inner_size) // 2
    maskable = Image.new("RGBA", (canvas_size, canvas_size), MASKABLE_BG)
    inner = src.resize((inner_size, inner_size), RESAMPLE)
    maskable.paste(inner, (offset, offset), inner)
    maskable_rgb = maskable.convert("RGB")
    maskable_path = ICONS_DIR / "icon-maskable-512.png"
    maskable_rgb.save(maskable_path, format="PNG", optimize=True)
    print(
        f"  -> {maskable_path.relative_to(ROOT)}: {canvas_size}x{canvas_size} PNG "
        f"(inner {inner_size}x{inner_size}, {fmt_kb(maskable_path.stat().st_size)})"
    )

    # Sobreescribir logo.png raíz con PNG real 192x192 optimizado
    logo_192 = src.resize((192, 192), RESAMPLE)
    logo_192.save(LOGO_PATH, format="PNG", optimize=True)
    print(f"  -> {LOGO_PATH.relative_to(ROOT)}: 192x192 PNG ({fmt_kb(LOGO_PATH.stat().st_size)})")


def build_thumbs() -> None:
    THUMBS_DIR.mkdir(parents=True, exist_ok=True)
    sources = sorted(p for p in ENVASES_DIR.iterdir() if p.is_file() and p.suffix.lower() == ".jpg")
    if not sources:
        print("No se encontraron imágenes *.jpg en img/envases/")
        return

    total_orig = 0
    total_160 = 0
    total_320 = 0

    print(f"\nMiniaturas WebP para {len(sources)} imágenes en img/envases/:")
    for src_path in sources:
        orig_bytes = src_path.stat().st_size
        total_orig += orig_bytes

        with Image.open(src_path) as raw:
            img = ImageOps.exif_transpose(raw).convert("RGB")
            w, h = img.size

            out_160 = THUMBS_DIR / f"{src_path.stem}-160.webp"
            h_160 = max(1, round(h * 160 / w))
            img.resize((160, h_160), RESAMPLE).save(
                out_160, format="WEBP", quality=80, method=6
            )
            b_160 = out_160.stat().st_size
            total_160 += b_160

            out_320 = THUMBS_DIR / f"{src_path.stem}-320.webp"
            h_320 = max(1, round(h * 320 / w))
            img.resize((320, h_320), RESAMPLE).save(
                out_320, format="WEBP", quality=82, method=6
            )
            b_320 = out_320.stat().st_size
            total_320 += b_320

        print(
            f"  {src_path.name} ({w}x{h}): {fmt_kb(orig_bytes)} -> "
            f"160w={fmt_kb(b_160)}, 320w={fmt_kb(b_320)}"
        )

    pct_160 = (1 - total_160 / total_orig) * 100 if total_orig else 0
    pct_320 = (1 - total_320 / total_orig) * 100 if total_orig else 0
    print("\nTotales envases:")
    print(f"  Original JPG ({len(sources)}): {fmt_kb(total_orig)}")
    print(f"  Thumbs 160w WebP ({len(sources)}): {fmt_kb(total_160)} (-{pct_160:.1f}%)")
    print(f"  Thumbs 320w WebP ({len(sources)}): {fmt_kb(total_320)} (-{pct_320:.1f}%)")


def main() -> None:
    build_icons()
    build_thumbs()


if __name__ == "__main__":
    main()
