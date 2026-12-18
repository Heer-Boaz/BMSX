"""Decode Power Goal's F3 graphics into lossless indexed tiles and PNG atlases.

Input regions use the MAME ROM loader's byte order before tile_decode().
The two high graphics planes differ between sprites and playfield tiles.
See reference/mame/SOURCES.json and docs/graphics.md for the pinned sources.
"""

from __future__ import annotations

import hashlib
import html
import json
import math
from pathlib import Path
import struct
import zlib


TILE_SIZE = 16
PIXELS_PER_TILE = 256
LOW_BYTES_PER_TILE = 128
HIGH_BYTES_PER_TILE = 64
ATLAS_COLUMNS = 32
ATLAS_ROWS = 32
TILES_PER_ATLAS = ATLAS_COLUMNS * ATLAS_ROWS
PALETTE_DUMP_SIZE = 0x8000
MAME_COMMIT = "639adca12184cbbf9d4e4f073d0b05d265af0d49"


def _decode_sprite(low: memoryview, high: memoryview) -> bytes:
    result = bytearray(256)
    for group in range(64):
        lo0, lo1 = low[group * 2], low[group * 2 + 1]
        hi = high[group]
        p = group * 4
        result[p] = (lo0 & 15) | ((hi & 3) << 4)
        result[p + 1] = (lo0 >> 4) | ((hi & 12) << 2)
        result[p + 2] = (lo1 & 15) | (hi & 48)
        result[p + 3] = (lo1 >> 4) | ((hi & 192) >> 2)
    return bytes(result)


def _decode_playfield(low: memoryview, high: memoryview) -> bytes:
    result = bytearray(256)
    for halfrow in range(32):
        plane4, plane5 = high[halfrow * 2], high[halfrow * 2 + 1]
        pixel_base = halfrow * 8
        low_base = halfrow * 4
        for pair in range(4):
            lo = low[low_base + pair]
            bit = pair * 2
            result[pixel_base + bit] = (
                (lo & 15)
                | (((plane4 >> bit) & 1) << 4)
                | (((plane5 >> bit) & 1) << 5)
            )
            result[pixel_base + bit + 1] = (
                (lo >> 4)
                | (((plane4 >> (bit + 1)) & 1) << 4)
                | (((plane5 >> (bit + 1)) & 1) << 5)
            )
    return bytes(result)


def decode_tile(low: bytes, high: bytes, kind: str) -> bytes:
    """Decode one 16x16 tile into 256 row-major palette indices, range 0..63."""
    if len(low) != LOW_BYTES_PER_TILE or len(high) != HIGH_BYTES_PER_TILE:
        raise ValueError("A graphics tile requires exactly 128 low-plane and 64 high-plane bytes")
    if kind == "sprites":
        return _decode_sprite(memoryview(low), memoryview(high))
    if kind == "tilemap":
        return _decode_playfield(memoryview(low), memoryview(high))
    raise ValueError("kind must be 'sprites' or 'tilemap'")


def decode_palette(palette_dump: bytes) -> list[tuple[int, int, int]]:
    """Read a byte-addressed BE32 dump of 0x440000..0x447fff as RGB colors."""
    if len(palette_dump) != PALETTE_DUMP_SIZE:
        raise ValueError("Palette dump must contain 32768 bytes from 0x440000..0x447fff")
    return [(palette_dump[p + 1], palette_dump[p + 2], palette_dump[p + 3])
            for p in range(0, PALETTE_DUMP_SIZE, 4)]


def preview_palette(kind: str, bank: int,
                    colors: list[tuple[int, int, int]] | None = None
                    ) -> list[tuple[int, int, int]]:
    """One fixed-bank, full-six-bit diagnostic palette; not a frame renderer."""
    if kind not in ("sprites", "tilemap"):
        raise ValueError("kind must be 'sprites' or 'tilemap'")
    if not isinstance(bank, int) or isinstance(bank, bool) or not 0 <= bank <= 255:
        raise ValueError("palette_bank must be a hardware bank code from 0 through 255")
    if colors is None:
        return [(round(i * 255 / 63),) * 3 for i in range(64)]
    if len(colors) != 8192:
        raise ValueError("An F3 palette must contain 8192 RGB entries")
    base = 0x1000 if kind == "sprites" else 0
    return [colors[base + ((bank << 4) | pixel)] for pixel in range(64)]


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def write_indexed_png(path: Path, width: int, height: int, pixels: bytes | bytearray,
                      palette: list[tuple[int, int, int]]) -> None:
    """Write an opaque, 8-bit indexed PNG without third-party dependencies."""
    if width <= 0 or height <= 0 or len(pixels) != width * height:
        raise ValueError("PNG dimensions do not match pixel buffer")
    if not palette or len(palette) > 256 or any(i >= len(palette) for i in pixels):
        raise ValueError("PNG pixel index falls outside the palette")
    rows = bytearray()
    for y in range(height):
        rows.append(0)  # PNG filter: None, exact indices retained.
        rows.extend(pixels[y * width:(y + 1) * width])
    plte = bytes(channel for color in palette for channel in color)
    payload = (b"\x89PNG\r\n\x1a\n"
               + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 3, 0, 0, 0))
               + _png_chunk(b"PLTE", plte)
               + _png_chunk(b"IDAT", zlib.compress(bytes(rows), 6))
               + _png_chunk(b"IEND", b""))
    path.write_bytes(payload)


def _write_gallery(output_dir: Path, report: dict) -> None:
    sections = []
    for family in report["families"]:
        cards = []
        for page in family["atlases"]:
            label = (f"Tiles {page['first_tile']:#07x}–"
                     f"{page['first_tile'] + page['tile_count'] - 1:#07x}")
            src = html.escape(page["file"], quote=True)
            cards.append(
                f'<figure><a href="{src}"><img loading="lazy" src="{src}" '
                f'width="{page["width"]}" height="{page["height"]}" '
                f'data-first="{page["first_tile"]}" data-count="{page["tile_count"]}" '
                f'data-columns="{page["columns"]}" alt="{html.escape(label)}"></a>'
                f'<figcaption>{html.escape(label)}<span class="tile">Move over a tile for its ID</span>'
                '</figcaption></figure>'
            )
        sections.append(
            f'<section><h2>{html.escape(family["name"])} · {family["exported_tile_count"]:,} tiles</h2>'
            f'<p>Raw indices: <a href="{html.escape(family["raw_file"], quote=True)}">'
            f'{html.escape(family["raw_file"])}</a>. Each tile is 256 row-major bytes.</p>'
            '<div class="pages">' + ''.join(cards) + '</div></section>'
        )
    palette_label = ("Diagnostic grayscale; these are not the original game colors."
                     if report["palette"]["mode"] == "diagnostic_grayscale" else
                     "Captured game palette, fixed hardware bank "
                     f'{report["palette"]["bank"]}. Individual objects may use other banks.')
    document = '''<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Power Goal · extracted graphic tiles</title>
<style>
body{background:#121822;color:#e8edf5;font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px}
main{max-width:1180px;margin:auto}h1{font-size:2rem;margin-bottom:.3em}h2{border-top:1px solid #394658;padding-top:24px}
a{color:#8ac8ff}p{max-width:80ch;color:#b9c9dc}.notice{border-left:3px solid #ffca70;padding:10px 18px;background:#1f2938}
.pages{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,480px),1fr));gap:20px}
figure{margin:0;padding:12px;background:#202936;border:1px solid #394658;border-radius:8px}
img{display:block;width:100%;height:auto;image-rendering:pixelated;background:#000}
figcaption{font-size:14px;padding-top:8px;font-variant-numeric:tabular-nums}.tile{display:block;color:#a8bed6}
</style><main><h1>Power Goal · extracted graphic tiles</h1>
<p>16 × 16 pixel ROM tiles, in original tile-number order. These are building blocks; assembled characters,
animation sequences and scene composition require runtime data.</p>
<p class="notice">''' + html.escape(palette_label) + ''' Full 6-bit indices are preserved. Runtime 4/5/6-bit masks,
palette choice, transparency, scaling and blending are not applied by this atlas viewer.</p>
<p><a href="assets.json">Extraction metadata and hashes</a> · Hover over a tile to find its ROM tile ID.
Click an atlas to open the full PNG.</p>''' + ''.join(sections) + '''</main>
<script>
document.querySelectorAll('img[data-first]').forEach(img=>{
  img.addEventListener('mousemove',e=>{
    const r=img.getBoundingClientRect();
    const x=Math.floor((e.clientX-r.left)*img.naturalWidth/r.width/16);
    const y=Math.floor((e.clientY-r.top)*img.naturalHeight/r.height/16);
    const n=y*Number(img.dataset.columns)+x;
    const id=Number(img.dataset.first)+n;
    img.closest('figure').querySelector('.tile').textContent=n<Number(img.dataset.count)
      ? 'Tile 0x'+id.toString(16).padStart(5,'0')+' ('+id+') · pixel '+x*16+', '+y*16
      : 'Unused atlas padding';
  });
});
</script></html>
'''
    (output_dir / "index.html").write_text(document, encoding="utf-8")


def export_assets(regions: dict[str, bytes], output_dir: Path, *,
                  palette_dump: bytes | None = None, palette_bank: int = 0,
                  max_tiles: int | None = None) -> dict:
    """Export both graphics families, preserving all six bits of each pixel.

    max_tiles caps EACH family, starting at tile zero. It never pads absent ROM
    data. At full size Power Goal contains 98,304 sprite tiles and 16,384 tiles.
    All input is validated before any output is written.
    """
    if max_tiles is not None and (not isinstance(max_tiles, int) or isinstance(max_tiles, bool)
                                  or max_tiles < 1):
        raise ValueError("max_tiles must be a positive integer or None")
    colors = decode_palette(palette_dump) if palette_dump is not None else None
    palettes = {name: preview_palette(name, palette_bank, colors)
                for name in ("sprites", "tilemap")}
    counts = {}
    for name in ("sprites", "tilemap"):
        if name not in regions or name + "_hi" not in regions:
            raise ValueError(f"Missing graphics regions: {name} and {name}_hi are required")
        low, high = regions[name], regions[name + "_hi"]
        if not low or len(low) % 128 or len(high) % 64 or len(low) // 128 != len(high) // 64:
            raise ValueError(f"{name}: expected whole tiles with 128 low bytes and 64 high bytes each")
        counts[name] = len(low) // 128
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    report = {
        "format": "F3 raw indexed 16x16 graphics",
        "source_mame_commit": MAME_COMMIT,
        "tile_width": 16, "tile_height": 16, "pixel_bits": 6,
        "raw_layout": "tile-major, y-major then x-major, one byte per palette index",
        "palette": {"mode": "diagnostic_grayscale" if colors is None else "captured_fixed_bank",
                    "bank": palette_bank if colors is not None else None,
                    "dump_sha256": hashlib.sha256(palette_dump).hexdigest() if palette_dump is not None else None,
                    "transparency": "not applied; all PNG entries opaque"},
        "limitations": ["No assembled sprites or animation tables reconstructed",
                        "All six planes preserved; runtime 4/5/6-bit masks are not applied",
                        "A single palette bank preview does not identify each object's actual bank",
                        "RAM-generated text and pivot graphics are separate from these ROM tiles"],
        "families": [],
    }
    for name in ("sprites", "tilemap"):
        family_dir = output_dir / name
        family_dir.mkdir(exist_ok=True)
        for old_atlas in family_dir.glob("atlas-*.png"):
            old_atlas.unlink()
        low, high = memoryview(regions[name]), memoryview(regions[name + "_hi"])
        total = counts[name]
        count = min(total, max_tiles) if max_tiles is not None else total
        decoder = _decode_sprite if name == "sprites" else _decode_playfield
        raw_file = f"{name}/tiles.indices.bin"
        digest = hashlib.sha256()
        nonblank_count = 0
        family = {"name": name, "available_tile_count": total, "exported_tile_count": count,
                  "truncated": count < total, "raw_file": raw_file, "raw_bytes": count * 256,
                  "source_sha256": {name: hashlib.sha256(low).hexdigest(),
                                    name + "_hi": hashlib.sha256(high).hexdigest()},
                  "palette_formula": ("0x1000 + ((bank << 4) | pixel)" if name == "sprites"
                                      else "(bank << 4) | pixel"),
                  "atlases": []}
        with (output_dir / raw_file).open("wb") as raw:
            for page_start in range(0, count, TILES_PER_ATLAS):
                page_count = min(TILES_PER_ATLAS, count - page_start)
                columns = min(ATLAS_COLUMNS, page_count)
                rows = math.ceil(page_count / columns)
                width, height = columns * 16, rows * 16
                atlas = bytearray(width * height)
                for local in range(page_count):
                    tile_id = page_start + local
                    tile = decoder(low[tile_id * 128:(tile_id + 1) * 128],
                                   high[tile_id * 64:(tile_id + 1) * 64])
                    raw.write(tile)
                    digest.update(tile)
                    nonblank_count += bool(any(tile))
                    row, col = divmod(local, columns)
                    for y in range(16):
                        target = ((row * 16 + y) * width) + col * 16
                        atlas[target:target + 16] = tile[y * 16:(y + 1) * 16]
                file = f"{name}/atlas-{page_start // TILES_PER_ATLAS:03d}.png"
                write_indexed_png(output_dir / file, width, height, atlas, palettes[name])
                family["atlases"].append({"file": file, "first_tile": page_start,
                                          "tile_count": page_count, "columns": columns, "rows": rows,
                                          "width": width, "height": height})
        family["raw_sha256"] = digest.hexdigest()
        family["nonblank_tile_count"] = nonblank_count
        report["families"].append(family)
    (output_dir / "assets.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    _write_gallery(output_dir, report)
    return report
