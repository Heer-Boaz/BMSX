"""Checksum-verified ROM reconstruction. No external dependencies or network."""
from __future__ import annotations

from contextlib import ExitStack
import hashlib
import json
from pathlib import Path, PurePosixPath
import zipfile
import zlib

MANIFEST_PATH = Path(__file__).resolve().parents[1] / "data/romsets.json"


class RomError(ValueError):
    """The supplied ROM files cannot be safely identified or reconstructed."""


def load_manifest(set_name="pwrgoal"):
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    if set_name not in manifest["sets"]:
        raise RomError(f"Unknown set {set_name!r}; choose {', '.join(manifest['sets'])}")
    return manifest["sets"][set_name], manifest["source"]


def _digest(data):
    return {"size": len(data), "crc32": f"{zlib.crc32(data) & 0xffffffff:08x}", "sha1": hashlib.sha1(data).hexdigest(), "sha256": hashlib.sha256(data).hexdigest()}


def audit_roms(paths, set_name="pwrgoal", *, specification=None):
    """Return verified source bytes and report; never extract ZIP member paths.

    Merged sets, split/parent archives, and directories are supported. Matching
    by digest handles renamed chips; basename matches are checked first. Every
    byte is verified, including SHA-1, rather than trusting ZIP CRC metadata.
    """
    spec, source = load_manifest(set_name) if specification is None else (specification, {"test_fixture": True})
    expected = [load for region in spec["regions"] for load in region["loads"]]
    sizes = {load["size"] for load in expected}
    candidates = []
    with ExitStack() as stack:
        for raw in paths:
            path = Path(raw).resolve()
            if path.is_dir():
                for file in sorted(path.rglob("*")):
                    if file.is_file() and not file.is_symlink() and file.stat().st_size in sizes:
                        candidates.append((file.name.lower(), str(file), file.stat().st_size, file.read_bytes))
            elif path.is_file() and zipfile.is_zipfile(path):
                archive = stack.enter_context(zipfile.ZipFile(path))
                for info in archive.infolist():
                    if not info.is_dir() and info.file_size in sizes:
                        name = PurePosixPath(info.filename.replace("\\", "/")).name.lower()
                        candidates.append((name, f"{path}!{info.filename}", info.file_size, lambda a=archive, i=info: a.read(i)))
            else:
                raise RomError(f"Expected a ZIP archive or ROM directory: {path}")
        cache = {}
        chips = {}
        rows = []
        for load in expected:
            matches = sorted((c for c in candidates if c[2] == load["size"]), key=lambda c: c[0] != load["name"].lower())
            selected = None
            named_errors = []
            for name, origin, _, read in matches:
                if origin not in cache:
                    try:
                        blob = read()
                    except (OSError, zipfile.BadZipFile, RuntimeError) as exc:
                        raise RomError(f"Cannot read {origin}: {exc}") from exc
                    cache[origin] = blob, _digest(blob)
                blob, actual = cache[origin]
                if all(actual[key] == load[key] for key in ("size", "crc32", "sha1")):
                    selected = origin, blob, actual
                    break
                if name == load["name"].lower():
                    named_errors.append({"origin": origin, "actual": actual})
            if selected is None:
                rows.append({"file": load["name"], "status": "mismatch" if named_errors else "missing", "expected": {k: load[k] for k in ("size", "crc32", "sha1")}, "candidates": named_errors})
            else:
                origin, blob, actual = selected
                chips[load["name"]] = blob
                rows.append({"file": load["name"], "status": "verified", "origin": origin, "actual": actual})
    report = {"set": set_name, "title": spec.get("title", set_name), "source": source, "valid": all(r["status"] == "verified" for r in rows), "verified": sum(r["status"] == "verified" for r in rows), "required": len(rows), "files": rows}
    return chips, report


def place_load(region, data, load):
    """Implement ROM_LOAD, ROM_LOAD16_BYTE/32_BYTE/32_WORD in byte order."""
    offset, group, stride = load["offset"], load["group"], load["stride"]
    if len(data) != load["size"] or len(data) % group or not 1 <= group <= stride:
        raise RomError(f"Invalid load size/group for {load['name']}")
    words = len(data) // group
    end = offset + (words - 1) * stride + group if words else offset
    if offset < 0 or end > len(region):
        raise RomError(f"Load outside ROM region: {load['name']}")
    for lane in range(group):
        start = offset + lane
        region[start:start + words * stride:stride] = data[lane::group]
    return end


def reconstruct(chips, spec):
    regions = {}
    extents = {}
    for region_spec in spec["regions"]:
        data = bytearray([region_spec["fill"]]) * region_spec["size"]
        extent = 0
        for load in region_spec["loads"]:
            if load["name"] not in chips:
                raise RomError(f"Missing verified ROM: {load['name']}")
            extent = max(extent, place_load(data, chips[load["name"]], load))
        regions[region_spec["name"]] = bytes(data)
        extents[region_spec["name"]] = extent
    return regions, extents


def write_regions(regions, extents, output_dir):
    """Save pre-initialization, address-ordered regions with explicit holes."""
    directory = Path(output_dir)
    directory.mkdir(parents=True, exist_ok=True)
    index = []
    for name, data in regions.items():
        filename = name.replace(":", "_") + ".bin"
        if name == "maincpu":
            payload = data[:extents[name]]
            (directory / "maincpu.mapped.bin").write_bytes(data)
        else:
            payload = data
        (directory / filename).write_bytes(payload)
        index.append({"region": name, "file": filename, "mapped_size": len(data), "file_size": len(payload), "loaded_extent": extents[name], "sha256": hashlib.sha256(payload).hexdigest(), "byte_order": "ascending hardware address; not host-endian", "stage": "before MAME tile_decode/video_start"})
    if "taito_en:audiocpu" in regions:
        program = regions["taito_en:audiocpu"][0x100000:0x180000]
        (directory / "audiocpu.program.bin").write_bytes(program)
    (directory / "regions.json").write_text(json.dumps(index, indent=2) + "\n", encoding="utf-8")
    return index
