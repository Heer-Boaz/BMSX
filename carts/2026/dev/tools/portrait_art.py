"""Compile authored portraits into the cart's indexed PF and HUD art."""
import json
from collections import defaultdict
from typing import NamedTuple

import numpy as np
from PIL import Image, ImageOps

from f3_palette import rgb555


class Portrait(NamedTuple):
    left: int
    top: int
    width: int
    height: int
    pens: bytes


# Names describe the pose, not the order or duration of its appearances.
# The two seats draw the same art, including asymmetric coach reactions.
def slots():
    for member in range(8):
        actor = f'captain/{member}'
        yield actor, 'icon', (32, 48), (0x1cb8 + member,)
        yield actor, 'selection/preview', (64, 96), (0x1cc0 + member,)
        yield actor, 'selection/chosen', (64, 96), (0x1cc8 + member,)
        yield actor, 'idle', (48, 32), (member,)
        for reaction, first in (('knockdown', 8), ('hit', 32), ('win', 56), ('loss', 104)):
            for step in range(3):
                pose = first + 8*step + member
                target = pose if first < 56 else 0x1900 + pose
                yield actor, f'{reaction}/{step}', (48, 32), (target,)

    reactions = ('goal', 'two_down', 'celebrate', 'concede', 'disappointed')
    for coach, celebration in enumerate(((80, 112), (112, 80), (80, 128))):
        actor = f'coach/{coach}'
        base = 0x1800 + 16*coach
        yield actor, 'kickoff', (80, 80), (base, base + 64)
        for action, reaction in enumerate(reactions):
            for step in range(3):
                pose = base + 1 + 3*action + step
                size = celebration if reaction == 'celebrate' else (80, 80)
                yield actor, f'{reaction}/{step}', size, (pose, pose + 64)

    for reaction, first, count in (('wait', 0, 2), ('refused', 2, 4), ('accepted', 6, 2)):
        for step in range(count):
            yield 'referee', f'{reaction}/{step}', (128, 96), (0x18b0 + first + step,)


def raster(source, spec, size):
    # Indexed sources opt into the original hair, dye and fabric channels.
    # RGBA sources use the other half of the same CLUT; pen zero is clear.
    indexed = spec.get('pens', False)
    if indexed and (source.mode != 'P' or source.getextrema()[1] > 31):
        raise ValueError(f"{spec['file']}: pens requires indexed PNG with indices 0..31")
    image = source if indexed else source.convert('RGBA')
    if 'crop' in spec:
        image = image.crop(spec['crop'])
    fit = {'contain': ImageOps.pad, 'cover': ImageOps.fit}[spec.get('fit', 'contain')]
    method = Image.Resampling.NEAREST if indexed or spec.get('pixel_art') else Image.Resampling.LANCZOS
    return np.asarray(fit(image, size, method=method, centering=spec.get('align', (0.5, 0.5))))


def character_palette(frames):
    # Quantize only visible texels, once per character rather than per pose:
    # an animation cannot change the resident palette between frames.
    samples = [frame[frame[:, :, 3] >= 128, :3] for frame in frames]
    pixels = np.concatenate(samples)
    if not len(pixels):
        return (0,)*32, [bytes(frame.shape[0]*frame.shape[1]) for frame in frames]
    image = Image.fromarray(pixels.reshape(-1, 1, 3)).quantize(32)
    colors = np.asarray(image.getpalette(), dtype=np.int32).reshape(-1, 3)
    r, g, b = colors.T
    palette = (0x8000 | rgb555(r << 16 | g << 8 | b)).tolist()
    palette.extend([0]*(32-len(palette)))
    indices = np.asarray(image).ravel() + 32
    offset = 0
    pens = []
    for frame, visible in zip(frames, samples):
        result = np.zeros(frame.shape[:2], dtype=np.uint8)
        result[frame[:, :, 3] >= 128] = indices[offset:offset+len(visible)]
        offset += len(visible)
        pens.append(result.tobytes())
    return palette, pens


def assignments(manifest, entries):
    # A whole actor, a reaction or one pose. Select the most specific
    # assignment before opening any file, independent of JSON key order.
    groups = defaultdict(list)
    for actor, name, size, targets in slots():
        path = f'{actor}/{name}'
        while True:
            groups[path].append((actor, size, targets))
            if path == actor:
                break
            path = path.rsplit('/', 1)[0]
    selected = {}
    for name in sorted(entries, key=lambda key: (key.count('/'), key)):
        if name not in groups:
            raise ValueError(f'{manifest}: unknown portrait {name}')
        for slot in groups[name]:
            selected[slot] = name

    uses = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for (actor, size, targets), name in selected.items():
        spec = entries[name]
        if 'box' in spec:
            if size in ((32, 48), (48, 32)):
                raise ValueError(f'{name}: icon, HUD and result slots have fixed dimensions')
            _, _, w, h = spec['box']
            if not (0 < w <= 320 and 0 < h <= 224):
                raise ValueError(f'{name}: box must fit the 320x224 play area')
            size = w, h
        uses[actor][spec['file']][name, size].extend(targets)
    return uses


def compile_portraits(manifest):
    entries = json.loads(manifest.read_text())
    art, palettes = {}, {}
    if not entries:
        return art, palettes
    # Keep one decoded source at a time, and only the distinct target
    # rasters. A single file can supply a whole reaction or character.
    for actor, files in assignments(manifest, entries).items():
        rasters, planes, destinations = {}, {}, {}
        for file, requests in files.items():
            with Image.open(manifest.parent / file) as source:
                for name, size in requests:
                    key = (name, size)
                    frame = raster(source, entries[name], size)
                    if frame.ndim == 2:
                        planes[key] = frame.tobytes()
                    else:
                        rasters[key] = frame
                destinations.update(requests)
        if rasters:
            palettes[actor], quantized = character_palette(rasters.values())
            planes.update(zip(rasters, quantized))
        for (name, size), pens in planes.items():
            x, y = entries[name].get('box', (0, 0))[:2]
            art.update(dict.fromkeys(destinations[name, size], Portrait(x, y, *size, pens)))
    return art, palettes
