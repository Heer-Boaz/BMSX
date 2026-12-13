"""Conservative, dependency-free inspection of Power Goal's main CPU image.

This is a binary inventory, not a decompiler.  Power Goal starts executable
code at 0xc0, so treating the full architectural 1 KiB vector area as data
would overwrite actual handlers and startup code in a Ghidra project.
"""

from __future__ import annotations

import csv
import hashlib
import json
import re
import struct
from pathlib import Path

POPULATED_ROM_SIZE = 0x100000
MAPPED_ROM_SIZE = 0x200000
VECTOR_COUNT = 48
VECTOR_BYTES = VECTOR_COUNT * 4

MEMORY_MAP = (
    ("program_rom", 0x000000, 0x1FFFFF, "r", "Only first 1 MiB populated in pwrgoal"),
    ("sound_bank_select", 0x300000, 0x30007F, "w", "Shared F3 map; banking only implemented for Kirameki in MAME"),
    ("work_ram", 0x400000, 0x41FFFF, "rw", "128 KiB physical RAM"),
    ("work_ram_mirror", 0x420000, 0x43FFFF, "rw", "Alias of 0x400000-0x41ffff, not extra RAM"),
    ("palette_ram", 0x440000, 0x447FFF, "rw", "32-bit words, RGB888 in low 24 bits"),
    ("io", 0x4A0000, 0x4A001F, "rw", "Inputs, coin controls, EEPROM and watchdog"),
    ("timer_control", 0x4C0000, 0x4C0003, "w", "F3 timer registers; MAME marks hardware timing TODO"),
    ("sprite_ram", 0x600000, 0x60FFFF, "rw", "Sprite descriptors"),
    ("playfield_ram", 0x610000, 0x61BFFF, "rw", "Tile maps"),
    ("text_ram", 0x61C000, 0x61DFFF, "rw", "Text layer"),
    ("character_ram", 0x61E000, 0x61FFFF, "rw", "Writable character graphics"),
    ("line_ram", 0x620000, 0x62FFFF, "rw", "Per-line rendering state"),
    ("pivot_ram", 0x630000, 0x63FFFF, "rw", "Pivot layer data"),
    ("video_control_0", 0x660000, 0x66000F, "w", "Video control bank 0"),
    ("video_control_1", 0x660010, 0x66001F, "w", "Video control bank 1"),
    ("sound_dpram", 0xC00000, 0xC007FF, "rw", "Communication with sound CPU"),
    ("sound_reset_release", 0xC80000, 0xC80003, "w", "Clears sound CPU reset"),
    ("sound_reset_assert", 0xC80100, 0xC80103, "w", "Asserts sound CPU reset"),
)

_VECTOR_NAMES = {
    0: "initial_sp", 1: "reset", 2: "bus_error", 3: "address_error",
    4: "illegal_instruction", 5: "divide_by_zero", 6: "chk",
    7: "trapv", 8: "privilege_violation", 9: "trace",
    10: "line_a", 11: "line_f", 13: "coprocessor_protocol",
    14: "format_error", 15: "uninitialized_interrupt", 24: "spurious_interrupt",
}


def vector_name(index: int) -> str:
    if index in _VECTOR_NAMES:
        return _VECTOR_NAMES[index]
    if 25 <= index <= 31:
        return f"interrupt_level_{index - 24}"
    if 32 <= index <= 47:
        return f"trap_{index - 32}"
    return f"reserved_{index}"


def valid_code_address(address: int, size: int = POPULATED_ROM_SIZE) -> bool:
    return VECTOR_BYTES <= address < min(size, POPULATED_ROM_SIZE) and address % 2 == 0


def inspect_vectors(data: bytes) -> list[dict]:
    if len(data) < VECTOR_BYTES:
        raise ValueError(f"Need at least {VECTOR_BYTES} bytes for the initial vector slots")
    vectors = []
    for index in range(VECTOR_COUNT):
        value = struct.unpack_from(">I", data, index * 4)[0]
        if index == 0:
            valid = 0x400000 <= value <= 0x440000 and value % 2 == 0
            classification = "plausible_work_ram_stack" if valid else "unexpected_initial_stack"
        elif value == 0:
            classification = "zero_unused_or_unhandled"
        elif value == 0xFFFFFFFF:
            classification = "ff_unused_or_unhandled"
        elif value % 2:
            classification = "odd_target"
        elif value < VECTOR_BYTES:
            classification = "inside_initial_vectors"
        elif value >= min(len(data), POPULATED_ROM_SIZE):
            classification = "outside_populated_rom"
        else:
            classification = "aligned_rom_target_candidate"
        name = vector_name(index)
        vectors.append({
            "index": index, "slot": f"0x{index * 4:06x}", "name": name,
            "value": f"0x{value:08x}", "value_int": value,
            "classification": classification,
            "seed_recommended": index != 0 and not name.startswith("reserved_")
            and classification == "aligned_rom_target_candidate",
        })
    return vectors


def _write_csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def analyze_program(data: bytes, output_dir: Path) -> dict:
    """Inventory a 1 MiB populated image or its 2 MiB MAME memory region.

    Writes report.json, vectors.csv, entrypoints.csv, strings.csv and
    memory-map.json.  The unpopulated upper half is never treated as code.
    """
    if len(data) not in (POPULATED_ROM_SIZE, MAPPED_ROM_SIZE):
        raise ValueError("Power Goal maincpu must be the 1 MiB populated image or 2 MiB mapped region")
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    populated = data[:POPULATED_ROM_SIZE]
    vectors = inspect_vectors(populated)
    entries: dict[int, dict] = {}
    for v in vectors:
        if v["seed_recommended"]:
            entry = entries.setdefault(v["value_int"], {
                "address": v["value"], "vector_indices": [], "vector_roles": [],
                "evidence": "initial_vector_table", "execution_verified": False,
            })
            entry["vector_indices"].append(str(v["index"]))
            entry["vector_roles"].append(v["name"])
    entry_rows = [{**entry,
                   "vector_indices": ",".join(entry["vector_indices"]),
                   "vector_roles": ",".join(entry["vector_roles"])}
                  for _, entry in sorted(entries.items())]
    strings = [{"address": f"0x{m.start():06x}", "length": len(m.group()),
                "text": m.group().decode("ascii"), "classification": "printable_run_candidate"}
               for m in re.finditer(rb"[\x20-\x7e]{6,}", populated)]
    mapping = [{"name": name, "start": f"0x{start:06x}", "end": f"0x{end:06x}",
                "size": end - start + 1, "access": access, "note": note}
               for name, start, end, access, note in MEMORY_MAP]
    warnings = []
    if vectors[0]["classification"] != "plausible_work_ram_stack":
        warnings.append("Initial stack pointer is outside the expected work-RAM range or odd")
    if not vectors[1]["seed_recommended"]:
        warnings.append("Reset vector does not target aligned bytes in populated program ROM")
    if len(data) == MAPPED_ROM_SIZE and any(data[POPULATED_ROM_SIZE:]):
        warnings.append("Upper mapped ROM half contains nonzero bytes; it is not populated by the pwrgoal manifest")
    report = {
        "analysis_kind": "static_binary_inventory",
        "input_size": len(data), "populated_program_bytes": POPULATED_ROM_SIZE,
        "sha256_input": hashlib.sha256(data).hexdigest(),
        "sha256_populated_program": hashlib.sha256(populated).hexdigest(),
        "cpu": "Motorola MC68EC020", "endianness": "big", "base_address": "0x000000",
        "ghidra_language": "68000:BE:32:MC68020",
        "initial_sp": vectors[0]["value"], "reset_pc": vectors[1]["value"],
        "initial_vector_slots_examined": VECTOR_COUNT,
        "vector_table_note": "pwrgoal places code at 0xc0; slots 48 onward must NOT be forced to vector data",
        "vector_target_candidates": len(entries), "ascii_run_candidates": len(strings),
        "warnings": warnings,
        "limitations": [
            "Candidate entrypoints and printable runs are not verified gameplay semantics",
            "The CPU can change VBR; this inventories the initial low-memory vector slots only",
            "No player, ball, collision, AI, animation or supershot routine has been identified by this inventory",
        ],
        "sources": ["reference/mame/taito_f3.cpp: ROM_START(pwrgoal) and taito_f3_state::f3_map",
                    "https://github.com/NationalSecurityAgency/ghidra/blob/master/Ghidra/Processors/68000/data/languages/68000.ldefs"],
    }
    _write_csv(output_dir / "vectors.csv", ["index", "slot", "name", "value", "classification", "seed_recommended"], vectors)
    _write_csv(output_dir / "entrypoints.csv", ["address", "vector_indices", "vector_roles", "evidence", "execution_verified"], entry_rows)
    _write_csv(output_dir / "strings.csv", ["address", "length", "text", "classification"], strings)
    (output_dir / "memory-map.json").write_text(json.dumps(mapping, indent=2) + "\n", encoding="utf-8")
    (output_dir / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report
