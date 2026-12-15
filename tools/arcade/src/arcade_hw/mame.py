"""Read the ROM_REGION and ROM_LOAD subset used by Taito F3 drivers."""

import re

_LOAD_LAYOUT = {None: (1, 1), "16_BYTE": (1, 2), "32_BYTE": (1, 4), "32_WORD": (2, 4)}


def parse_driver(source, names):
    sets = {}
    for name in names:
        match = re.search(r"ROM_START\(\s*" + re.escape(name) + r"\s*\)(.*?)ROM_END", source, re.S)
        if not match:
            raise ValueError(f"Missing ROM definition: {name}")
        regions = []
        for line in match.group(1).splitlines():
            line = re.sub(r"/\*.*?\*/", "", line).split("//", 1)[0].strip()
            if not line:
                continue
            m = re.fullmatch(
                r'ROM_REGION(?:16_BE)?\(\s*(0x[0-9a-f]+),\s*"([^"]+)"\s*,\s*(0|ROMREGION_ERASE00)\s*\)', line
            )
            if m:
                regions.append({"name": m[2], "size": int(m[1], 16), "fill": 0, "loads": []})
                continue
            m = re.fullmatch(
                r'ROM_LOAD(32_BYTE|16_BYTE|32_WORD)?\s*\(\s*"([^"]+)",\s*(0x[0-9a-f]+),\s*(0x[0-9a-f]+),\s*CRC\(([0-9a-f]{8})\)\s*SHA1\(([0-9a-f]{40})\)\s*\)',
                line,
            )
            if not m or not regions:
                raise ValueError(f"Unsupported ROM syntax in {name}: {line}")
            group, stride = _LOAD_LAYOUT[m[1]]
            regions[-1]["loads"].append(
                {
                    "name": m[2],
                    "offset": int(m[3], 16),
                    "size": int(m[4], 16),
                    "group": group,
                    "stride": stride,
                    "crc32": m[5],
                    "sha1": m[6],
                }
            )
        game = re.search(r"^GAME\(\s*\d{4},\s*" + re.escape(name) + r"\s*,.*$", source, re.M)
        if not game:
            raise ValueError(f"Missing GAME definition: {name}")
        title = re.findall(r'"([^"]*)"', game[0])[1]
        sets[name] = {"title": title, "regions": regions}
    return sets
