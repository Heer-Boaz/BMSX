#!/usr/bin/env python3
"""Read requested F3 definitions; the standalone M19 manifest covers the four Power Goal sets."""
import argparse
import hashlib
import json
from pathlib import Path
import re

SETS = ("pwrgoal", "hthero95", "hthero95u", "hthero95a")
MAME_COMMIT = "639adca12184cbbf9d4e4f073d0b05d265af0d49"
ROOT = Path(__file__).resolve().parents[1]


def parse_driver(source, names=SETS):
    sets = {}
    for name in names:
        match = re.search(r"ROM_START\(\s*" + name + r"\s*\)(.*?)ROM_END", source, re.S)
        if not match:
            raise ValueError(f"Missing ROM definition: {name}")
        regions = []
        for line in match.group(1).splitlines():
            line = re.sub(r"/\*.*?\*/", "", line).split("//", 1)[0].strip()
            if not line:
                continue
            m = re.fullmatch(r'ROM_REGION(?:16_BE)?\(\s*(0x[0-9a-f]+),\s*"([^"]+)"\s*,\s*(0|ROMREGION_ERASE00)\s*\)', line)
            if m:
                regions.append({"name": m[2], "size": int(m[1], 16), "fill": 0, "loads": []})
                continue
            m = re.fullmatch(r'ROM_LOAD(32_BYTE|16_BYTE|32_WORD)?\s*\(\s*"([^"]+)",\s*(0x[0-9a-f]+),\s*(0x[0-9a-f]+),\s*CRC\(([0-9a-f]{8})\)\s*SHA1\(([0-9a-f]{40})\)\s*\)', line)
            if not m or not regions:
                raise ValueError(f"Unsupported ROM syntax in {name}: {line}")
            group, stride = {None: (1, 1), "16_BYTE": (1, 2), "32_BYTE": (1, 4), "32_WORD": (2, 4)}[m[1]]
            regions[-1]["loads"].append({"name": m[2], "offset": int(m[3], 16), "size": int(m[4], 16), "group": group, "stride": stride, "crc32": m[5], "sha1": m[6]})
        game = next(line for line in source.splitlines() if re.match(r"GAME\(\s*\d{4},\s*" + name + r"\s*,", line))
        title = re.findall(r'"([^"]*)"', game)[1]
        sets[name] = {"title": title, "regions": regions}
    return sets


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "reference/mame/taito_f3.cpp")
    parser.add_argument("--out", type=Path, default=ROOT / "data/romsets.json")
    args = parser.parse_args()
    data = args.source.read_bytes()
    pinned = json.loads((ROOT / "reference/mame/SOURCES.json").read_text(encoding="utf-8"))
    expected_blob = next(item["git_blob_sha"] for item in pinned["files"] if item["file"] == "taito_f3.cpp")
    actual_blob = hashlib.sha1(f"blob {len(data)}\0".encode("ascii") + data).hexdigest()
    if pinned["commit"] != MAME_COMMIT or actual_blob != expected_blob:
        raise ValueError("Driver does not match the pinned MAME source; update provenance explicitly before regenerating")
    result = {"source": {"repository": "mamedev/mame", "commit": MAME_COMMIT, "path": "src/mame/taito/taito_f3.cpp", "sha256": hashlib.sha256(data).hexdigest(), "url": f"https://github.com/mamedev/mame/blob/{MAME_COMMIT}/src/mame/taito/taito_f3.cpp"}, "sets": parse_driver(data.decode("utf-8"))}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(result['sets'])} verified-source ROM definitions to {args.out}")


if __name__ == "__main__":
    main()
