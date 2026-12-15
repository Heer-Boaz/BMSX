# SPDX-License-Identifier: BSD-3-Clause
# Sprite-list interpretation adapted from MAME taito_f3_v.cpp.
# Original copyright holders: Bryan McPhail, ywy, 12Me21.
# See reference/mame/LICENSE-BSD-3-Clause.txt and SOURCES.json.
"""Extract palette-correct graphics referenced by one captured sprite list.

This is a bounded diagnostic for Power Goal snapshots, not a complete F3
renderer. It does not apply line-RAM mixing, playfields, or sprite trails.
"""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import html
import json
from pathlib import Path
import struct
import zlib

from powergoal.assets import MAME_COMMIT, _png_chunk, decode_palette


@dataclass
class _Axis:
    scale: int = 256
    pos: int = 0
    block_pos: int = 0
    global_scroll: int = 0
    subglobal_scroll: int = 0

    def update(self, scroll: int, posword: int, previous_multi: bool,
               control: int, zoom: int) -> None:
        value = posword & 0xFFF
        if value & 0x800:
            value -= 0x1000
        if scroll & 1:
            self.subglobal_scroll = value
        if scroll & 2:
            self.global_scroll = value
        if not scroll & 8:
            value += self.global_scroll
            if not scroll & 4:
                value += self.subglobal_scroll
        if control == 0:
            if not previous_multi:
                self.block_pos = value << 8
                self.scale = 256 - zoom
            self.pos = self.block_pos
        elif control == 2:
            self.pos = self.block_pos
        elif control == 3:
            self.pos += self.scale * 16
        # control==1 retains the previous position.


def parse_sprite_list(data: bytes, *, initial_bank: int = 0) -> dict:
    """Follow bank/jump commands and chained sprite coordinates from raw RAM.

    A command must initialize graphics state before the first actual tile.
    Initial bank is an explicit assumption unless captured separately.
    """
    if len(data) != 0x10000:
        raise ValueError("Sprite RAM must contain exactly 65536 bytes from 0x600000")
    if initial_bank not in (0, 1):
        raise ValueError("initial_bank must be 0 or 1")
    words = struct.unpack(">32768H", data)
    x, y = _Axis(), _Axis()
    bank, offset, walked = initial_bank, 0, 0
    color, multi, block = 0, False, -1
    flip, mask, trails, initialized = False, 15, False, False
    sprites, commands = [], []
    stop = "end_of_list"
    while offset < 1024 and walked < 1024:
        walked += 1
        source_bank, source_offset = bank, offset
        base = bank * 0x4000 + offset * 8
        spr = words[base:base + 8]
        next_offset = offset + 1
        if spr[3] & 0x8000:
            control = spr[5]
            flip = bool(control & 0x2000)
            mask = (((control >> 8) & 3) << 4) | 15
            trails = bool(control & 2)
            bank = control & 1
            initialized = True
            commands.append({"bank": source_bank, "descriptor": source_offset,
                             "control": control, "next_bank": bank,
                             "flip_screen": flip, "pen_mask": mask, "trails": trails})
        if spr[6] & 0x8000:
            target = spr[6] & 0x3FF
            if target == offset:
                stop = "self_jump"
                break
            next_offset = target
        control = spr[4] >> 8
        if not control & 4:
            color = spr[4] & 255
        scroll = (spr[2] >> 12) & 15
        previous_multi = multi
        if not previous_multi:
            block += 1
        x.update(scroll, spr[2], previous_multi, (control >> 6) & 3, spr[1] & 255)
        y.update(scroll, spr[3], previous_multi, (control >> 4) & 3, spr[1] >> 8)
        multi = bool(control & 8)
        tile = spr[0] | ((spr[5] & 1) << 16)
        if tile:
            if not initialized:
                raise ValueError("Sprite content precedes a state command; need captured bank/mask/flip state")
            tx = (512 << 8) - x.scale * 16 - x.pos if flip else x.pos
            ty = (256 << 8) - y.scale * 16 - y.pos if flip else y.pos
            visible = not (tx + x.scale * 16 <= 46 << 8 or tx > 365 << 8
                           or ty + y.scale * 16 <= 31 << 8 or ty > 254 << 8)
            sprites.append({"descriptor": source_offset, "bank": source_bank,
                            "ram_address": 0x600000 + source_bank * 0x8000 + source_offset * 16,
                            "tile_id": tile, "palette_bank": color,
                            "flip_x": bool(control & 1) ^ flip,
                            "flip_y": bool(control & 2) ^ flip,
                            "x_fixed": tx, "y_fixed": ty,
                            "scale_x": x.scale, "scale_y": y.scale,
                            "block_id": block, "visible": visible, "raw_words": list(spr)})
        offset = next_offset
    if walked == 1024 and offset < 1024:
        stop = "walk_limit"
    return {"initial_bank": initial_bank, "state_initialized_before_content": initialized,
            "final_bank": bank, "flip_screen": flip, "pen_mask": mask, "trails": trails,
            "commands": commands, "descriptors_walked": walked, "stop_reason": stop,
            "sprites": sprites}


def _write_rgba_png(path: Path, width: int, height: int, rgba: bytes | bytearray) -> None:
    if width <= 0 or height <= 0 or len(rgba) != width * height * 4:
        raise ValueError("Invalid RGBA dimensions")
    rows = bytearray()
    stride = width * 4
    for y in range(height):
        rows.append(0)
        rows.extend(rgba[y * stride:(y + 1) * stride])
    data = (b"\x89PNG\r\n\x1a\n"
            + _png_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
            + _png_chunk(b"IDAT", zlib.compress(bytes(rows), 6))
            + _png_chunk(b"IEND", b""))
    path.write_bytes(data)


def _tile_rgba(indices: memoryview, sprite: dict, mask: int,
               palette: list[tuple[int, int, int]]) -> bytes:
    count = len(indices) // 256
    tile = sprite["tile_id"] % count  # Matches MAME code % gfx->elements().
    source = indices[tile * 256:(tile + 1) * 256]
    rgba = bytearray(1024)
    fx, fy = (15 if sprite["flip_x"] else 0), (15 if sprite["flip_y"] else 0)
    for y in range(16):
        for x in range(16):
            pixel = source[(y ^ fy) * 16 + (x ^ fx)] & mask
            if pixel:
                r, g, b = palette[0x1000 + ((sprite["palette_bank"] << 4) | pixel)]
                target = (y * 16 + x) * 4
                rgba[target:target + 4] = bytes((r, g, b, 255))
    return bytes(rgba)


def _put_tile(canvas: bytearray, width: int, height: int, tile: bytes,
              left: int, top: int, *, keep_existing: bool = True) -> None:
    for y in range(16):
        if not 0 <= top + y < height:
            continue
        for x in range(16):
            if not 0 <= left + x < width:
                continue
            source = (y * 16 + x) * 4
            target = ((top + y) * width + left + x) * 4
            if tile[source + 3] and (not keep_existing or not canvas[target + 3]):
                canvas[target:target + 4] = tile[source:source + 4]


def export_frame_assets(sprite_indices: bytes, palette_dump: bytes, sprite_ram: bytes,
                        output_dir: Path, *, initial_bank: int = 0,
                        capture_label: str = "captured frame") -> dict:
    """Export actual referenced tile variants and geometrically verified blocks."""
    if not sprite_indices or len(sprite_indices) % 256:
        raise ValueError("sprite_indices must contain complete decoded 16x16 tiles")
    if max(sprite_indices) > 63:
        raise ValueError("sprite_indices must contain raw 6-bit pixel indices")
    palette = decode_palette(palette_dump)
    parsed = parse_sprite_list(sprite_ram, initial_bank=initial_bank)
    if parsed["trails"]:
        raise ValueError("This snapshot enables sprite trails and requires the prior framebuffer")
    indices = memoryview(sprite_indices)
    output_dir = Path(output_dir)
    (output_dir / "blocks").mkdir(parents=True, exist_ok=True)
    for old_block in (output_dir / "blocks").glob("block-*.png"):
        old_block.unlink()
    visible_blocks = {s["block_id"] for s in parsed["sprites"] if s["visible"]}
    sprites = [s for s in parsed["sprites"] if s["block_id"] in visible_blocks]
    mask = parsed["pen_mask"]
    report = {"capture": capture_label, "source_mame_commit": MAME_COMMIT,
              "sprite_ram_sha256": hashlib.sha256(sprite_ram).hexdigest(),
              "palette_sha256": hashlib.sha256(palette_dump).hexdigest(),
              "sprite_indices_sha256": hashlib.sha256(sprite_indices).hexdigest(),
              "limitations": ["Sprite RAM can be one frame ahead of the visible screen",
                              "Initial sprite bank is an explicit input; command validation follows",
                              "Sprite-only reconstruction omits line-RAM mixing and other layers",
                              "Blocks follow hardware chaining; no character names or animations inferred"],
              "selection": "Blocks with at least one tile intersecting the visible screen rectangle",
              "list": parsed, "selected_sprite_count": len(sprites),
              "used_tile_variants": [], "blocks": []}
    variants, variant_pixels = {}, []
    for sprite in sprites:
        key = (sprite["tile_id"], sprite["palette_bank"], sprite["flip_x"], sprite["flip_y"])
        if key not in variants:
            variant_id = len(variants)
            variants[key] = variant_id
            report["used_tile_variants"].append({"variant": variant_id, "tile_id": key[0],
                                                 "palette_bank": key[1], "flip_x": key[2],
                                                 "flip_y": key[3], "pen_mask": mask})
            variant_pixels.append(_tile_rgba(indices, sprite, mask, palette))
        sprite["variant"] = variants[key]
    columns = 16
    rows = max(1, (len(variant_pixels) + columns - 1) // columns)
    sheet = bytearray(columns * 16 * rows * 16 * 4)
    for n, pixels in enumerate(variant_pixels):
        _put_tile(sheet, columns * 16, rows * 16, pixels, n % columns * 16, n // columns * 16)
    _write_rgba_png(output_dir / "used-sprite-tiles.png", columns * 16, rows * 16, sheet)
    report["used_tiles_atlas"] = {"file": "used-sprite-tiles.png", "columns": columns,
                                  "rows": rows, "tile_size": 16}

    # Reassemble native-resolution blocks only where all fixed-point geometry
    # maps exactly onto original pixel positions with a common per-axis scale.
    grouped = {}
    for sprite in sprites:
        grouped.setdefault(sprite["block_id"], []).append(sprite)
    block_pixels = []
    for block_id, members in grouped.items():
        sx, sy = members[0]["scale_x"], members[0]["scale_y"]
        left, top = min(s["x_fixed"] for s in members), min(s["y_fixed"] for s in members)
        valid = all(s["scale_x"] == sx and s["scale_y"] == sy
                    and (s["x_fixed"] - left) % sx == 0 and (s["y_fixed"] - top) % sy == 0
                    for s in members)
        if not valid:
            report["blocks"].append({"block_id": block_id, "assembled": False,
                                     "reason": "mixed scales or non-integral native coordinates"})
            continue
        positions = [((s["x_fixed"] - left) // sx, (s["y_fixed"] - top) // sy) for s in members]
        width, height = max(p[0] for p in positions) + 16, max(p[1] for p in positions) + 16
        if width > 1024 or height > 1024:
            report["blocks"].append({"block_id": block_id, "assembled": False,
                                     "reason": "block exceeds bounded diagnostic canvas"})
            continue
        rgba = bytearray(width * height * 4)
        for sprite, (px, py) in reversed(list(zip(members, positions))):
            _put_tile(rgba, width, height, variant_pixels[sprite["variant"]], px, py)
        if not any(rgba[3::4]):
            report["blocks"].append({"block_id": block_id, "assembled": False,
                                     "reason": "all pixels transparent under captured mask"})
            continue
        file = f"blocks/block-{block_id:03d}.png"
        _write_rgba_png(output_dir / file, width, height, rgba)
        report["blocks"].append({"block_id": block_id, "assembled": True, "file": file,
                                 "width": width, "height": height, "tile_count": len(members),
                                 "descriptors": [s["descriptor"] for s in members],
                                 "tile_ids": [s["tile_id"] for s in members],
                                 "x_fixed": left, "y_fixed": top, "scale_x": sx, "scale_y": sy})
        block_pixels.append((block_id, width, height, bytes(rgba)))

    # A sprite layer in the screen's 320x224 visible rectangle. Draw last-listed
    # tiles first, retaining the first non-transparent destination pixel.
    layer = bytearray(320 * 224 * 4)
    for sprite in reversed(sprites):
        tile = variant_pixels[sprite["variant"]]
        dy8 = sprite["y_fixed"] + (0 if parsed["flip_screen"] else 255)
        for y in range(16):
            dy = (dy8 >> 8) - 31
            dy8 += sprite["scale_y"]
            if not 0 <= dy < 224:
                continue
            dx8 = sprite["x_fixed"] + 128
            for x in range(16):
                dx = dx8 >> 8
                dx8 += sprite["scale_x"]
                if dx == dx8 >> 8:
                    continue
                dx -= 46
                if not 0 <= dx < 320:
                    continue
                source, target = (y * 16 + x) * 4, (dy * 320 + dx) * 4
                if tile[source + 3] and not layer[target + 3]:
                    layer[target:target + 4] = tile[source:source + 4]
    _write_rgba_png(output_dir / "sprite-layer.png", 320, 224, layer)
    report["sprite_layer"] = "sprite-layer.png"

    # Shelf packing preserves original pixels and avoids multiplying every
    # cell by the dimensions of the single largest block.
    contact_w = max(640, max((w for _, w, _, _ in block_pixels), default=16) + 16)
    placements = []
    px, py, row_height = 8, 8, 0
    for block_id, width, height, rgba in block_pixels:
        if px + width + 8 > contact_w:
            px, py, row_height = 8, py + row_height + 16, 0
        placements.append((px, py, block_id, width, height, rgba))
        px += width + 16
        row_height = max(row_height, height)
    contact_h = max(16, py + row_height + 8)
    contact = bytearray(contact_w * contact_h * 4)
    for px, py, block_id, width, height, rgba in placements:
        for y in range(height):
            target = ((py + y) * contact_w + px) * 4
            contact[target:target + width * 4] = rgba[y * width * 4:(y + 1) * width * 4]
    _write_rgba_png(output_dir / "assembled-blocks.png", contact_w, contact_h, contact)
    report["assembled_blocks_contact_sheet"] = "assembled-blocks.png"
    (output_dir / "frame-assets.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    cards = ''.join(f'<figure><img src="{html.escape(b["file"],quote=True)}" '
                    f'width="{b["width"]*3}" height="{b["height"]*3}" alt="Block {b["block_id"]}">'
                    f'<figcaption>Block {b["block_id"]} · {b["width"]}×{b["height"]} · '
                    f'{b["tile_count"]} tiles</figcaption></figure>'
                    for b in report["blocks"] if b["assembled"])
    gallery = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Power Goal · captured sprite assets</title><style>
body{background:#121822;color:#e8edf5;font:16px/1.5 system-ui,sans-serif;margin:24px}
main{max-width:1100px;margin:auto}a{color:#8ac8ff}p{max-width:85ch;color:#bacbdf}
img{image-rendering:pixelated;background:repeating-conic-gradient(#243140 0% 25%,#182330 0% 50%) 0 0/16px 16px;max-width:100%;height:auto}
.blocks{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-start}figure{margin:0;padding:10px;border:1px solid #485363;border-radius:6px}figcaption{font-size:13px}
</style><main><h1>Power Goal · captured sprite assets</h1><p>''' + html.escape(capture_label) + '''.
These colors come from the captured palette and the palette bank and pixel mask selected by the sprite list.
Blocks follow hardware chaining and preserve original pixel resolution. They are not yet named characters or animation sequences.</p>
<p><a href="frame-assets.json">Tile IDs, source descriptors and reconstruction metadata</a>.</p>
<h2>Sprite layer</h2><p>Sprite-only reconstruction; other layers and line-RAM mixing omitted. RAM can be one frame ahead of the captured screen.</p>
<img src="sprite-layer.png" width="640" height="448" alt="Reconstructed sprite layer">
<h2>Native-resolution blocks</h2><div class="blocks">''' + cards + '''</div>
<h2>Used tile variants</h2><img src="used-sprite-tiles.png" width="512" alt="Referenced sprite tile variants"></main></html>'''
    (output_dir / "index.html").write_text(gallery, encoding="utf-8")
    return report
