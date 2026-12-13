"""Checksum-verified ROM reconstruction. No external dependencies or network."""

from __future__ import annotations

import hashlib
import zipfile
import zlib
from collections import Counter
from contextlib import ExitStack
from functools import partial
from itertools import chain
from pathlib import Path, PurePosixPath


class RomError(ValueError):
    """The supplied ROM files cannot be safely identified or reconstructed."""


def _candidates(stack, paths, sizes):
    for raw in paths:
        path = Path(raw).resolve()
        if path.is_dir():
            for file in sorted(path.rglob("*")):
                if file.is_symlink() or not file.is_file():
                    continue
                size = file.stat().st_size
                if size in sizes:
                    yield size, file.name.lower(), str(file), file.read_bytes
        else:
            try:
                archive = stack.enter_context(zipfile.ZipFile(path))
            except (OSError, zipfile.BadZipFile) as exc:
                raise RomError(f"Expected a ZIP archive or ROM directory: {path}") from exc
            for info in archive.infolist():
                if not info.is_dir() and info.file_size in sizes:
                    name = PurePosixPath(info.filename.replace("\\", "/")).name.lower()
                    yield info.file_size, name, f"{path}!{info.filename}", partial(archive.read, info)


def audit_roms(paths, spec):
    """Match physical chips by content; do not extract ZIP paths or trust ZIP CRCs.

    Try exact basenames first. In a merged archive a parent or clone may
    supply the same chip under another name. Retain only requested bytes.
    """
    loads = [load for region in spec["regions"] for load in region["loads"]]
    pending = {(load["size"], load["crc32"], load["sha1"]) for load in loads}
    sizes = Counter(size for size, _, _ in pending)
    names = {(load["size"], load["name"].lower()) for load in loads}
    verified, observed = {}, {}
    with ExitStack() as stack:
        preferred, others = [], []
        for candidate in _candidates(stack, paths, sizes):
            (preferred if candidate[:2] in names else others).append(candidate)
        for size, name, origin, read in chain(preferred, others):
            if not pending:
                break
            if not sizes[size]:
                continue
            try:
                data = read()
            except (OSError, zipfile.BadZipFile, RuntimeError) as exc:
                raise RomError(f"Cannot read {origin}: {exc}") from exc
            crc = f"{zlib.crc32(data):08x}"
            sha1 = hashlib.sha1(data).hexdigest()
            key = len(data), crc, sha1
            if key in pending:
                verified[key] = origin, data
                pending.remove(key)
                sizes[size] -= 1
            if (size, name) in names:
                observed.setdefault((size, name), []).append(
                    {"origin": origin, "actual": {"size": len(data), "crc32": crc, "sha1": sha1}}
                )

    chips, rows = {}, []
    for load in loads:
        filename = load["name"]
        key = load["size"], load["crc32"], load["sha1"]
        if key in verified:
            origin, chips[filename] = verified[key]
            rows.append({"file": filename, "status": "verified", "origin": origin})
        else:
            candidates = observed.get((load["size"], filename.lower()), [])
            rows.append(
                {
                    "file": filename,
                    "status": "mismatch" if candidates else "missing",
                    "candidates": candidates,
                }
            )
    return chips, {
        "valid": not pending,
        "verified": sum(r["status"] == "verified" for r in rows),
        "required": len(rows),
        "files": rows,
    }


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
        region[start : start + words * stride : stride] = data[lane::group]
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
