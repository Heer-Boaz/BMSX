"""Recover Power Goal sound commands and observed ES5505 source waveforms.

Hardware interpretation follows the BSD-licensed MAME 0.276 ES5505 and Taito
Ensoniq drivers. These are source PCM assets, not recordings of mixed gameplay.
See docs/audio.md for provenance, rate/loop conventions and coverage limits.

ES5505 arithmetic attribution: Aaron Giles; Taito hardware attribution: Bryan
McPhail, Aaron Giles, R. Belmont and Philip Bennett. Their BSD-3-Clause notices
and license text are retained in reference/audio-mame/.
"""

from __future__ import annotations

from collections import Counter, defaultdict
import csv
from dataclasses import dataclass, field
from fractions import Fraction
import gzip
import hashlib
import html
import json
from pathlib import Path
import struct
import wave


CLOCK_HZ = 15_238_090
ADDRESS_MASK = 0x1FFFFFFF
BANK_WORDS = 1 << 20
SOUND_TABLE = 0xEBF16
SOUND_MAXIMUM = 0xEC25A


def playback_rate(frequency: int, active_last: int = 31, clock: int = CLOCK_HZ) -> Fraction:
    """Source words/second at an observed pitch in MAME (not a recording rate)."""
    if not 0 <= active_last <= 31 or not 0 <= frequency <= 0xFFFF or clock <= 0:
        raise ValueError("Invalid ES5505 frequency, active-voice register or clock")
    native_rate = clock // (16 * (active_last + 1))
    return Fraction(native_rate * (frequency & 0xFFFE), 1024)


def loop_mode(control: int) -> str:
    if not control & 8:
        return "none"  # ES5505 ignores BLE unless LPE is also set.
    return "bidirectional" if control & 16 else "forward"


def _fraction(value: Fraction) -> dict:
    return {"numerator": value.numerator, "denominator": value.denominator,
            "hz": float(value)}


def _sha(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _csv(path: Path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream)


@dataclass
class Voice:
    registers: list[int] = field(default_factory=lambda: [0] * 16)
    bank: int = 0
    accumulator_write_mask: int = 0
    last_accumulator_event: int | None = None

    def apply(self, register: int, value: int, mask: int, event: int = 0) -> None:
        """Apply CPU-visible bit masks, including bits the ES5505 ignores."""
        valid = {0: 0x0FFF, 1: 0xFFFE, 2: 0x1FFF, 3: 0xFFE0,
                 4: 0x1FFF, 5: 0xFFE0, 6: 0xFFF0, 7: 0xFFF0,
                 8: 0xFF00, 9: 0xFF00, 10: 0x1FFF, 11: 0xFFFF}.get(register, 0)
        effective = mask & valid
        self.registers[register] = ((self.registers[register] & ~effective)
                                    | (value & effective))
        if register == 0:
            self.registers[0] |= 0xF000
        if register in (10, 11):
            self.accumulator_write_mask |= effective << (16 if register == 10 else 0)
            self.last_accumulator_event = event

    def pair(self, register: int) -> int:
        return (self.registers[register] << 16) | self.registers[register + 1]


class CommandRing:
    """Decode the game's 1024-byte length-prefixed main-to-audio command ring."""

    def __init__(self) -> None:
        self.data = bytearray(1024)
        self.producer_word = 0
        self.cursor = 0

    def apply(self, address: int, value: int, mask: int) -> list[dict]:
        old = self.producer_word
        for byte in range(4):
            offset = address + byte - 0xC00000
            shift = 24 - byte * 8
            enabled = (mask >> shift) & 255
            if not enabled:
                continue
            incoming = (value >> shift) & 255
            if 0 <= offset < 1024:
                self.data[offset] = (self.data[offset] & ~enabled) | (incoming & enabled)
            elif offset in (0x480, 0x481):
                target_shift = 8 if offset == 0x480 else 0
                self.producer_word = ((self.producer_word & ~(enabled << target_shift))
                                      | ((incoming & enabled) << target_shift))
        if old == self.producer_word:
            return []
        if self.producer_word & 1 or self.producer_word > 0x7FE:
            raise ValueError("Sound ring producer must be twice a 10-bit byte position")
        destination = self.producer_word // 2
        remaining = (destination - self.cursor) & 1023
        packets = []
        while remaining:
            length = self.data[self.cursor]
            if not 2 <= length <= remaining:
                raise ValueError(f"Invalid command length {length} at ring offset {self.cursor:#x}")
            payload = bytes(self.data[(self.cursor + i) & 1023] for i in range(length))
            packets.append({"ring_offset": self.cursor, "packet_hex": payload.hex(),
                            "opcode": payload[1], "arguments": list(payload[2:])})
            self.cursor = (self.cursor + length) & 1023
            remaining -= length
        return packets


def sound_command_catalog(main_program: bytes) -> dict:
    """Decode the original table's three observed record types, preserving IDs."""
    if len(main_program) < SOUND_MAXIMUM + 2:
        raise ValueError("Main program is shorter than the sound command table")
    maximum = struct.unpack_from(">H", main_program, SOUND_MAXIMUM)[0]
    if maximum != 208:
        raise ValueError("This recovered table format targets Power Goal's 209 sound IDs")
    records = []
    for sound_id in range(maximum + 1):
        address = struct.unpack_from(">I", main_program, SOUND_TABLE + sound_id * 4)[0]
        if not SOUND_MAXIMUM + 2 <= address < len(main_program) - 2:
            raise ValueError(f"Sound ID {sound_id} has an invalid record pointer")
        kind = main_program[address]
        record = {"sound_id": sound_id, "record_address": address, "record_type": kind,
                  "semantic_name": None}
        if kind == 0:
            raw = main_program[address:address + 3]
            sequence, volume = raw[1:]
            if sequence & 128:
                raise ValueError("Signed sequence record needs a separate dispatcher path")
            record.update(kind="sequence", sequence_id=sequence, volume=volume,
                          start_packets=[bytes([3, 0x81, sequence]).hex(),
                                         bytes([4, 0x86, sequence, volume]).hex()],
                          stop_packets=[bytes([4, 0x86, sequence, 0]).hex(),
                                        bytes([3, 0x82, sequence]).hex()],
                          stop_condition="The original dispatcher sends these only when its sequence tracking byte is nonzero")
        elif kind == 2:
            raw = main_program[address:address + 8]
            if len(raw) != 8:
                raise ValueError("Truncated direct-note command record")
            _, group, velocity, slot, parameter, program, note, duration = raw
            signed_duration = duration if duration < 128 else duration - 256
            record.update(kind="direct_note", group=group, slot=slot,
                          program=program, note=note, velocity=velocity,
                          parameter=parameter, duration_byte=duration,
                          stop_countdown_ticks=(max(1, signed_duration) * 60
                                                if signed_duration >= 0 else signed_duration),
                          start_packets=[bytes([6, 0x8D, group, slot, parameter, program]).hex(),
                                         bytes([6, 0x8E, group, slot, note, velocity]).hex()],
                          stop_packets=[bytes([5, 0x8F, group, slot, note]).hex()],
                          stop_condition="Template when this ID still owns the slot; the original stop dispatcher uses the currently tracked note",
                          occupied_slot_behavior="The original dispatcher first stops the old note in the slot")
        elif kind == 3:
            size = main_program[address + 1]
            raw = main_program[address:address + size + 2]
            if len(raw) != size + 2:
                raise ValueError("Truncated explicit-packet sound record")
            cursor = 2
            packets = []
            while cursor < len(raw):
                length = raw[cursor]
                if length < 2 or cursor + length > len(raw):
                    raise ValueError("Malformed explicit packet in sound table")
                packets.append(raw[cursor:cursor + length].hex())
                cursor += length
            record.update(kind="explicit_packets", start_packets=packets, stop_packets=[])
        else:
            raise ValueError(f"Unknown sound record type {kind}")
        record["record_hex"] = raw.hex()
        records.append(record)
    return {"table_address": SOUND_TABLE, "maximum_id_address": SOUND_MAXIMUM,
            "record_count": len(records), "record_type_counts": dict(Counter(r["kind"] for r in records)),
            "main_program_sha256": hashlib.sha256(main_program).hexdigest(),
            "dispatchers": [0x1886, 0x1A4E], "ring_writer": 0x17D8,
            "name_status": "Numeric IDs are recovered; semantic game-event names are not yet established",
            "records": records}


def _initial_voices(path: Path) -> tuple[list[Voice], int]:
    voices = [Voice() for _ in range(32)]
    seen = set()
    active = None
    for row in _csv(path):
        voice = int(row["voice"])
        if voice in seen or not 0 <= voice < 32:
            raise ValueError("Invalid or duplicated initial voice")
        seen.add(voice)
        state = voices[voice]
        for name, register in (("control", 0), ("frequency", 1), ("k2", 6),
                               ("k1", 7), ("lvol", 8), ("rvol", 9)):
            state.apply(register, int(row[name], 16), 0xFFFF)
        for name, register in (("start", 2), ("end", 4), ("accumulator", 10)):
            value = int(row[name], 16)
            state.apply(register, value >> 16, 0xFFFF)
            state.apply(register + 1, value & 0xFFFF, 0xFFFF)
        state.bank = int(row["bank"], 16)
        state.accumulator_write_mask = 0
        state.last_accumulator_event = None
        this_active = int(row["active_last"])
        if active is not None and this_active != active:
            raise ValueError("Initial global ACT register disagrees between voices")
        active = this_active
    if len(seen) != 32 or active is None:
        raise ValueError("Initial state must contain all 32 voices")
    return voices, active


def recover_trace(directory: Path) -> dict:
    """Stream a bounded full/source capture into onsets and ring commands."""
    voices, active = _initial_voices(directory / "initial-voices.csv")
    writes = directory / "writes.csv"
    if not writes.exists():
        writes = directory / "writes.csv.gz"
    completion = json.loads((directory / "complete.json").read_text())
    onsets, commands, errors = [], [], []
    ring = CommandRing()
    counts = Counter()
    rows = 0
    for row in _csv(writes):
        rows += 1
        kind = row["kind"]
        counts[kind] += 1
        event = int(row["event"])
        value, mask = int(row["value"], 16), int(row["mask"], 16)
        address, page = int(row["address"], 16), int(row["page"], 16)
        context = {"event": event, "frame": int(row["frame"]), "seconds": float(row["seconds"]),
                   "reported_pc": int(row["pc"], 16)}
        if kind == "main_shared":
            try:
                packets = ring.apply(address, value, mask)
            except ValueError as error:
                errors.append({**context, "reason": str(error)})
            else:
                commands.extend({**context, **packet} for packet in packets)
        elif kind == "bank":
            voice = (address - 0x300000) // 2
            voices[voice].bank = ((voices[voice].bank & ~mask) | (value & mask)) & 0xFFFF
        elif kind == "es5505":
            register = (address - 0x200000) // 2
            if register == 13:
                if mask & 0xFF:
                    active = value & 31
                continue
            if page >= 64 or (page >= 32 and register != 0) or register >= 12:
                continue
            state = voices[page & 31]
            state.apply(register, value, mask, event)
            if register != 0 or state.registers[0] & 3:
                continue
            observed = {**context, "voice": page & 31, "bank_register": state.bank,
                        "control": state.registers[0], "frequency": state.registers[1],
                        "start_raw_9": state.pair(2), "end_raw_9": state.pair(4),
                        "accumulator_raw_9": state.pair(10), "active_last": active,
                        "accumulator_write_mask": state.accumulator_write_mask,
                        "last_accumulator_event": state.last_accumulator_event,
                        "loop_mode": loop_mode(state.registers[0]),
                        "initial_direction": "reverse" if state.registers[0] & 64 else "forward",
                        "observed_playback_rate": _fraction(playback_rate(state.registers[1], active))}
            if context["reported_pc"] == 0xC109CC and context["frame"] < 600:
                observed["classification"] = "startup_initialization"
            elif not state.accumulator_write_mask:
                observed["classification"] = "running_control_without_new_accumulator"
            elif state.accumulator_write_mask != ADDRESS_MASK:
                observed["classification"] = "partial_accumulator_programming"
            else:
                observed["classification"] = "programmed_voice_start"
            onsets.append(observed)
            state.accumulator_write_mask = 0
    if rows != completion["events"]:
        raise ValueError("Trace length does not match completion marker")
    experiments = []
    injected = directory / "injected-commands.csv"
    if injected.exists():
        by_index = {}
        for row in _csv(injected):
            if int(row["sound_id"]) < 0:
                continue
            index = int(row["index"])
            experiment = by_index.setdefault(index, {"index": index, "sound_id": int(row["sound_id"]),
                "frame": int(row["frame"]), "seconds": float(row["seconds"]),
                "record_address": int(row["record_address"], 16), "packets": []})
            experiment["packets"].append(row["packet_hex"].lower())
        isolated = completion.get("native_main_sound_commands_suppressed", False)
        for experiment in by_index.values():
            responses = [n for n in onsets if n["classification"] == "programmed_voice_start"
                         and experiment["frame"] <= n["frame"] <= experiment["frame"] + 4]
            experiment["response_window_frames_inclusive"] = [experiment["frame"], experiment["frame"] + 4]
            experiment["native_command_channel_isolated"] = isolated
            experiment["observed_start_events"] = [n["event"] for n in responses]
            if isolated:
                for response in responses:
                    response["injected_sound_id_in_response_window"] = experiment["sound_id"]
        experiments = list(by_index.values())
    context_file = directory / "start-context.csv"
    if context_file.exists():
        by_event = {n["event"]: n for n in onsets}
        for row in _csv(context_file):
            if int(row["event"]) not in by_event:
                continue
            note = by_event[int(row["event"])]
            note["voice_record_address"] = int(row["a4"], 16)
            note["instrument_descriptor_address"] = int(row["descriptor_address"], 16)
            raw = bytes.fromhex(row["voice_record_hex"])
            if len(raw) >= 0x1E:
                note["wave_descriptor_pointer"] = struct.unpack_from(">I", raw, 0x1A)[0]
    return {"capture": directory.name, "completion": completion, "event_count": rows,
            "kind_counts": dict(counts), "writes_sha256": _sha(writes),
            "writes_filename": writes.name,
            "classification_counts": dict(Counter(n["classification"] for n in onsets)),
            "onsets": onsets, "commands": commands, "ring_errors": errors,
            "injection_experiments": experiments,
            "controlled_injection": (directory / "injected-commands.csv").exists(),
            "pc_convention": "MAME state PC sampled inside the memory tap can already point past the writing instruction"}


def source_window(onset: dict) -> tuple[int, int]:
    """Contiguous address window containing the attack and the enabled loop."""
    first = onset["accumulator_raw_9"] >> 9
    start, end = onset["start_raw_9"] >> 9, onset["end_raw_9"] >> 9
    if onset["initial_direction"] == "reverse":
        lower, upper = start, max(first, end) if onset["loop_mode"] != "none" else first
    else:
        lower, upper = min(first, start) if onset["loop_mode"] != "none" else first, end
    if not 0 <= lower <= upper < BANK_WORDS:
        raise ValueError("Voice window wraps or has inconsistent bounds; preserve registers for later decoding")
    return lower, upper


def _region_shape(region: bytes) -> tuple[int, int]:
    if len(region) % (2 * BANK_WORDS) or not region:
        raise ValueError("Sample region must contain complete 2 MiB banks")
    banks = len(region) // (2 * BANK_WORDS)
    if banks & (banks - 1):
        raise ValueError("Taito sample-bank masking requires a power-of-two region size")
    return banks - 1, len(region) // 2 - 1


def source_pcm(region: bytes, bank_register: int, first: int, last: int) -> bytes:
    """Unchanged signed-16 PCM words, converted from ROM big endian to WAV LE."""
    bank_mask, _ = _region_shape(region)
    if not 0 <= first <= last < BANK_WORDS:
        raise ValueError("PCM source bounds exceed one bank")
    offset = (((bank_register & bank_mask) << 20) + first) * 2
    source = region[offset:offset + (last - first + 1) * 2]
    result = bytearray(len(source))
    result[0::2], result[1::2] = source[1::2], source[0::2]
    return bytes(result)


def preview_voice(region: bytes, onset: dict, seconds: float = 2.0) -> tuple[bytes, int, bool]:
    """Bare PCM audition with the observed pitch/loop; no filter or envelope.

    MAME internally expands ES5505's 9-bit address fraction to 11 bits. This
    retains half-fraction frequency steps and its linear interpolation/loop
    boundary arithmetic, including interpolation's next-word fetch.
    """
    bank_mask, word_mask = _region_shape(region)
    if not 0 < seconds <= 10:
        raise ValueError("Preview duration must be in (0, 10] seconds")
    native = CLOCK_HZ // (16 * (onset["active_last"] + 1))
    frequency = onset["frequency"] & 0xFFFE
    if not frequency:
        raise ValueError("A zero-frequency voice has no finite waveform playback")
    phase = (onset["accumulator_raw_9"] & ADDRESS_MASK) << 2
    start, end = onset["start_raw_9"] << 2, onset["end_raw_9"] << 2
    step = frequency << 1
    reverse = onset["initial_direction"] == "reverse"
    mode = onset["loop_mode"]
    bank = (onset["bank_register"] & bank_mask) << 20
    accumulator_mask = (ADDRESS_MASK << 2) | 3
    pcm = bytearray()
    stopped = False
    def sample(address: int) -> int:
        word = (bank + (address & (BANK_WORDS - 1))) & word_mask
        return struct.unpack_from(">h", region, word * 2)[0]
    for _ in range(round(native * seconds)):
        integer, fraction = phase >> 11, phase & 2047
        value = (sample(integer) * (2048 - fraction) + sample(integer + 1) * fraction) >> 11
        pcm.extend(struct.pack("<h", value))
        phase = (phase - step if reverse else phase + step) & accumulator_mask
        crossed = phase < start if reverse else phase > end
        if not crossed:
            continue
        if mode == "none":
            stopped = True
            break
        if mode == "forward":
            phase = (end - (start - phase) if reverse else start + (phase - end)) & accumulator_mask
        else:
            phase = (start + (start - phase) if reverse else end - (phase - end)) & accumulator_mask
            reverse = not reverse
    return bytes(pcm), native, not stopped


def _wav(path: Path, pcm: bytes, rate: int) -> None:
    if rate <= 0:
        raise ValueError("WAV sample rate must be positive")
    with wave.open(str(path), "wb") as stream:
        stream.setnchannels(1)
        stream.setsampwidth(2)
        stream.setframerate(rate)
        stream.writeframes(pcm)


def export_audio(region_path: Path, capture_directories: list[Path], output: Path,
                 *, main_program_path: Path | None = None) -> dict:
    """Export original waveforms, representative auditions, commands and evidence."""
    if output.exists() and any(output.iterdir()):
        raise FileExistsError(f"Refusing to overwrite nonempty audio output: {output}")
    region = region_path.read_bytes()
    bank_mask, _ = _region_shape(region)
    output.mkdir(parents=True, exist_ok=True)
    (output / "pcm").mkdir()
    (output / "previews").mkdir()
    captures = []
    groups = defaultdict(list)
    rejected = []
    for directory in capture_directories:
        trace = recover_trace(directory)
        captures.append(trace)
        for onset in trace["onsets"]:
            onset["capture"] = directory.name
            if onset["classification"] != "programmed_voice_start":
                continue
            try:
                first, last = source_window(onset)
                if onset["frequency"] == 0:
                    raise ValueError("Zero frequency")
            except ValueError as error:
                rejected.append({**onset, "reason": str(error)})
                continue
            groups[(onset["bank_register"] & bank_mask, first, last)].append(onset)
    catalog = sound_command_catalog(main_program_path.read_bytes()) if main_program_path else None
    if catalog:
        _json(output / "sound-commands.json", catalog)
        signatures = defaultdict(list)
        for record in catalog["records"]:
            signatures[tuple(record["start_packets"])].append(record["sound_id"])
        for trace in captures:
            packets = trace["commands"]
            for index, packet in enumerate(packets):
                matches = []
                for length in (1, 2, 3, 10):
                    if index + length > len(packets):
                        continue
                    part = packets[index:index + length]
                    if all(p["event"] == packet["event"] for p in part):
                        matches.extend(signatures.get(tuple(p["packet_hex"] for p in part), []))
                if matches:
                    packet["matching_table_ids"] = sorted(set(matches))
    records = []
    for (bank, first, last), onsets in sorted(groups.items()):
        representative = onsets[0]
        rate = playback_rate(representative["frequency"], representative["active_last"])
        rounded = max(1, round(rate))
        identifier = f"bank{bank}-{first:05x}-{last:05x}"
        source_file = f"pcm/{identifier}.wav"
        preview_file = f"previews/{identifier}.wav"
        pcm = source_pcm(region, bank, first, last)
        _wav(output / source_file, pcm, rounded)
        audition, native, capped = preview_voice(region, representative)
        _wav(output / preview_file, audition, native)
        frequencies = Counter((n["frequency"], n["active_last"]) for n in onsets)
        loop_variants = sorted(set((n["loop_mode"], n["start_raw_9"], n["end_raw_9"],
                                    n["accumulator_raw_9"], n["initial_direction"]) for n in onsets))
        records.append({"id": identifier, "semantic_name": None, "bank": bank,
                        "first_word": first, "last_word_inclusive": last,
                        "region_byte_offset": ((bank << 20) + first) * 2,
                        "sample_count": last - first + 1, "pcm": source_file,
                        "pcm_sha256": _sha(output / source_file),
                        "source_pcm_sha256": hashlib.sha256(pcm).hexdigest(),
                        "wav_header_rate": rounded, "wav_exact_observed_rate": _fraction(rate),
                        "recording_rate": None,
                        "controlled_sound_ids": sorted(set(n["injected_sound_id_in_response_window"]
                                                            for n in onsets if "injected_sound_id_in_response_window" in n)),
                        "rate_status": "WAV header uses the first observed playback pitch; original recording rate is unknown",
                        "preview": preview_file, "preview_sha256": _sha(output / preview_file),
                        "preview_native_rate": native, "preview_duration_capped": capped,
                        "preview_source_event": {"capture": representative["capture"],
                                                 "event": representative["event"]},
                        "observed_start_count": len(onsets),
                        "observed_rates": [{"frequency": f, "active_last": a, "count": count,
                                            "rate": _fraction(playback_rate(f, a))}
                                           for (f, a), count in sorted(frequencies.items())],
                        "loop_variants": [{"mode": mode, "start_raw_9": start,
                                           "end_raw_9": end, "initial_accumulator_raw_9": acc,
                                           "initial_direction": direction,
                                           "start_relative_raw_9": start - (first << 9),
                                           "end_relative_raw_9": end - (first << 9)}
                                          for mode, start, end, acc, direction in loop_variants],
                        "evidence": [{"capture": n["capture"], "event": n["event"],
                                      "frame": n["frame"], "voice": n["voice"]} for n in onsets]})
    covered_words = 0
    for bank in range(bank_mask + 1):
        intervals = sorted((r["first_word"], r["last_word_inclusive"] + 1) for r in records if r["bank"] == bank)
        merged = []
        for lower, upper in intervals:
            if merged and lower <= merged[-1][1]:
                merged[-1] = (merged[-1][0], max(merged[-1][1], upper))
            else:
                merged.append((lower, upper))
        covered_words += sum(upper - lower for lower, upper in merged)
    isolated_experiments = [e for c in captures for e in c["injection_experiments"]
                            if e["native_command_channel_isolated"]]
    injected_ids = sorted(set(e["sound_id"] for e in isolated_experiments))
    response_ids = sorted(set(e["sound_id"] for e in isolated_experiments if e["observed_start_events"]))
    low_bytes_nonzero = sum(bool(v) for v in region[1::2])
    summary = {"format_version": 1, "region_sha256": hashlib.sha256(region).hexdigest(),
               "region_bytes": len(region), "format": "signed16_big_endian_ROM_words",
               "low_bytes_nonzero": low_bytes_nonzero,
               "effective_source_precision_bits": 8 if low_bytes_nonzero == 0 else 16,
               "master_clock_hz": CLOCK_HZ, "waveform_count": len(records),
               "exported_source_words": sum(r["sample_count"] for r in records),
               "unique_source_words_covered": covered_words,
               "sound_command_count": catalog["record_count"] if catalog else None,
               "capture_summaries": [{k: v for k, v in trace.items() if k not in ("onsets", "commands", "injection_experiments")}
                                     for trace in captures],
               "coverage": {
                   "waveforms": {"observed_source_windows": len(records), "unique_source_words": covered_words,
                                 "physical_region_words": len(region) // 2, "complete_waveform_catalog_proven": False},
                   "direct_note_commands": {"table_records": sum(r["kind"] == "direct_note" for r in catalog["records"]) if catalog else None,
                                            "isolated_ids_injected": len(injected_ids),
                                            "ids_with_voice_start_in_four_frames": len(response_ids),
                                            "missing_response_ids": sorted(set(injected_ids) - set(response_ids)),
                                            "port_of_note_allocator_or_envelopes": False},
                   "music": {"sequence_request_records": sum(r["kind"] == "sequence" for r in catalog["records"]) if catalog else None,
                             "sequence_contents_decoded": False, "sequencer_reimplemented": False,
                             "attract_playback_register_evidence": any(not c["controlled_injection"] for c in captures)},
                   "audio_rendering": {"signed_pcm_words_exported": True, "observed_pitch_and_loops_recovered": True,
                                       "unfiltered_loop_auditions": True, "filters_reimplemented": False,
                                       "envelopes_reimplemented": False, "mixer_reimplemented": False,
                                       "dsp_reimplemented": False,
                                       "reference_mame_es5510_device_disabled": True}},
               "preview_definition": "Unfiltered unity-gain PCM voice at the representative observed pitch, with ES5505 interpolation and loops. No envelope, pan, DSP or mixing.",
               "scope": "Observed source windows only. A complete sound effect or music cue may sequence several waveforms and apply envelopes, filters and pitch changes.",
               "rejected_onsets": rejected, "waveforms": records}
    _json(output / "audio-assets.json", summary)
    _json(output / "voice-starts.json", [n for c in captures for n in c["onsets"]])
    _json(output / "command-streams.json", [{"capture": c["capture"], "controlled_injection": c["controlled_injection"],
                                            "commands": c["commands"], "errors": c["ring_errors"]}
                                           for c in captures])
    _json(output / "direct-note-scans.json", [{"capture": c["capture"], "experiments": c["injection_experiments"]}
                                             for c in captures if c["injection_experiments"]])
    _write_gallery(output / "index.html", summary)
    return summary


def _write_gallery(path: Path, summary: dict) -> None:
    cards = []
    for waveform in summary["waveforms"]:
        first = waveform["evidence"][0]
        modes = ", ".join(sorted(set(x["mode"] for x in waveform["loop_variants"])))
        ids = ", ".join(str(n) for n in waveform["controlled_sound_ids"]) or "geen directe koppeling gemeten"
        cards.append(f'''<article><h2>{html.escape(waveform['id'])}</h2>
<audio controls preload="none" src="{waveform['preview']}"></audio>
<p>{waveform['sample_count']:,} PCM-woorden · {modes} · {waveform['observed_start_count']} starts</p>
<p>Geluids-ID's in de geïsoleerde commandotest: {ids}.</p>
<p>Eerste bron: {html.escape(first['capture'])}, frame {first['frame']}, event {first['event']}.</p>
<p>Preview op gemeten toonhoogte; zonder filter of volume-envelop.</p>
<a href="{waveform['pcm']}">Originele PCM als WAV</a> · <a href="{waveform['preview']}">Looppreview</a></article>''')
    command_link = ' · <a href="sound-commands.json">209 originele geluids-ID\'s</a>' if summary['sound_command_count'] else ''
    path.write_text(f'''<!doctype html><html lang="nl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Power Goal · PCM-geluiden</title>
<style>body{{font:16px/1.5 system-ui;background:#111720;color:#e5edf7;margin:2rem auto;max-width:1200px;padding:0 1rem}}a{{color:#80c8ff}}h1{{font-size:2rem}}.grid{{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1rem}}article{{background:#1b2635;border-radius:12px;padding:1rem}}h2{{font:600 1rem monospace}}audio{{width:100%}}p{{color:#bdcada}}</style>
<h1>Power Goal · {summary['waveform_count']} herwonnen PCM-bronvensters</h1>
<p>Uit de originele sample-ROM, afgebakend met echte ES5505-registerwrites. Een bronvenster kan een instrument of een onderdeel van een geluid zijn. Muziek en samengestelde effecten vereisen ook hun sequencer, envelopes en filters.</p>
<p>De previews gebruiken een werkelijk waargenomen toonhoogte en loop. De oorspronkelijke opnamesnelheid is nog onbekend. Nummers zijn bronadressen, geen gegokte geluidsnamen.</p>
<p><a href="audio-assets.json">Assets, loopwaarden en exacte rates</a> · <a href="voice-starts.json">Alle startbewijzen</a> · <a href="command-streams.json">Commandostromen</a> · <a href="direct-note-scans.json">Gecontroleerde geluidstest</a>{command_link}</p>
<section class="grid">{''.join(cards)}</section></html>''', encoding="utf-8")
