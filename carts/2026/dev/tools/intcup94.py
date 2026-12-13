"""Private World 2.2O inputs for the cart packer and its reference comparisons."""

import json
from pathlib import Path

from arcade_hw.roms import RomError, audit_roms, reconstruct

ART_REGIONS = ('maincpu', 'sprites', 'sprites_hi', 'tilemap', 'tilemap_hi')


def load_regions(rom, *names):
    """Audit the chips used by this operation, then place them in bus order."""
    manifest = json.loads((Path(__file__).parents[1] / 'romsets.json').read_text())
    spec = manifest['sets']['intcup94']
    if names:
        spec['regions'] = [region for region in spec['regions'] if region['name'] in names]
    chips, audit = audit_roms([rom], spec)
    if not audit['valid']:
        errors = [f"{row['file']}: {row['status']}" for row in audit['files'] if row['status'] != 'verified']
        raise RomError(f"{rom} (intcup94): " + ', '.join(errors))
    return reconstruct(chips, spec)
