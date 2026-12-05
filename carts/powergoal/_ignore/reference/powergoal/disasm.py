"""Conservative control-flow traversal using Capstone's MC68020 decoder.

Results are static candidates, not an execution trace or complete decompilation.
Unknown indirect transfers stop a path and are exported for subsequent MAME work.
"""

from __future__ import annotations

from collections import Counter, deque
import csv
import hashlib
import json
import re
from pathlib import Path
from typing import Iterable

from .analysis import MEMORY_MAP, POPULATED_ROM_SIZE, VECTOR_BYTES, inspect_vectors, valid_code_address

# Verified against pwrgoal 2.5O supplied by the user.  The helper modifies its
# caller's stacked return PC to skip a NUL-terminated inline string.  Use this
# convention ONLY when its complete instruction bytes match.
INLINE_TEXT_HELPER = 0x2684
INLINE_TEXT_SIGNATURE = bytes.fromhex("22571c196704310660f8cd895286088600002e86cd894e75")


def _csv(path: Path, fields: list[str], rows: list[dict]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fields, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(rows)


def read_mame_trace(path: Path) -> set[int]:
    """Read main-CPU PC values from MAME text trace or one-hex-address-per-line file."""
    addresses = set()
    for line in Path(path).read_text(encoding="utf-8", errors="replace").splitlines():
        match = re.match(r"^\s*(?:0x)?([0-9a-fA-F]{1,8})(?::|\s*$)", line)
        if match:
            address = int(match.group(1), 16)
            if valid_code_address(address):
                addresses.add(address)
    return addresses


def disassemble_program(data: bytes, output_dir: Path, *, observed_pcs: Iterable[int] = ()) -> dict:
    """Export static reachable instructions, edges, blocks, references and gaps.

    Requires capstone==5.0.6. Does not guess indirect branch destinations, infer
    all function boundaries, or interpret the upper half of the MAME ROM window.
    """
    try:
        import capstone
        from capstone import m68k_const as k
    except ImportError as exc:
        raise RuntimeError("Disassembly requires capstone; install requirements-analysis.txt") from exc
    if len(data) not in (0x100000, 0x200000):
        raise ValueError("Expected the 1 MiB populated program or 2 MiB mapped region")
    data = bytes(data[:POPULATED_ROM_SIZE])
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    decoder = capstone.Cs(capstone.CS_ARCH_M68K, capstone.CS_MODE_BIG_ENDIAN | capstone.CS_MODE_M68K_020)
    decoder.detail = True

    seeds: dict[int, set[str]] = {}
    for v in inspect_vectors(data):
        if v["seed_recommended"]:
            seeds.setdefault(v["value_int"], set()).add("vector:" + v["name"])
    # Startup passes a continuation in A0 across the destructive RAM test.
    # This is a manually inspected, signature-guarded seed, not a generic rule.
    boot_guard = data[0x1CE:0x1D8] == bytes.fromhex("41f9000001d84ef80e02") and data[0xE20:0xE22] == b"\x4e\xd0"
    if boot_guard:
        seeds.setdefault(0x1D8, set()).add("manual:startup_A0_continuation_signature_verified")
    inline_guard = data[INLINE_TEXT_HELPER:INLINE_TEXT_HELPER + len(INLINE_TEXT_SIGNATURE)] == INLINE_TEXT_SIGNATURE
    observed = {int(pc) for pc in observed_pcs if valid_code_address(int(pc), len(data))}
    # Executed PCs seed decoding, never become function entries merely by being
    # observed. Function candidates still require a vector, direct call or the
    # specifically inspected boot continuation.
    pending = deque(sorted(set(seeds) | observed))
    queued = set(seeds) | observed
    covered = bytearray(len(data))
    decoded: dict[int, dict] = {}
    edges = []
    unresolved = []
    inline_strings = []
    references = []
    call_targets: Counter[int] = Counter()
    leaders = set(seeds)
    terminators: set[int] = set()

    def enqueue(target: int) -> bool:
        if not valid_code_address(target, len(data)):
            return False
        if target not in queued:
            queued.add(target)
            pending.append(target)
        return True

    def transfer(source: int, target: int | None, kind: str) -> None:
        if target is None:
            unresolved.append({"address": f"0x{source:06x}", "kind": kind,
                               "detail": "Indirect target requires register/memory state"})
            return
        edges.append({"source": f"0x{source:06x}", "target": f"0x{target:08x}", "kind": kind})
        leaders.add(target)
        if not enqueue(target):
            unresolved.append({"address": f"0x{source:06x}", "kind": "target_outside_code_candidates",
                               "detail": f"{kind} to 0x{target:08x}"})

    def direct_target(ins) -> int | None:
        for op in ins.operands:
            if op.type == k.M68K_OP_BR_DISP:
                return (ins.address + 2 + op.br_disp.disp) & 0xFFFFFFFF
            if op.type == k.M68K_OP_MEM:
                if op.address_mode == k.M68K_AM_ABSOLUTE_DATA_LONG:
                    return op.imm & 0xFFFFFFFF
                if op.address_mode == k.M68K_AM_ABSOLUTE_DATA_SHORT:
                    low = op.imm & 0xFFFF
                    return low if low < 0x8000 else low | 0xFFFF0000
                if op.address_mode == k.M68K_AM_PCI_DISP:
                    return (ins.address + 2 + op.mem.disp) & 0xFFFFFFFF
        return None

    while pending:
        pc = pending.popleft()
        while valid_code_address(pc, len(data)) and pc not in decoded:
            if covered[pc]:
                unresolved.append({"address": f"0x{pc:06x}", "kind": "overlapping_entry",
                                   "detail": "Target falls inside another decoded instruction"})
                break
            ins = next(decoder.disasm(data[pc:pc + 32], pc, count=1), None)
            if ins is None or ins.id == 0 or ins.mnemonic.startswith("dc."):
                unresolved.append({"address": f"0x{pc:06x}", "kind": "undecodable_or_data",
                                   "detail": data[pc:pc + 16].hex()})
                break
            end = pc + ins.size
            if end > len(data) or any(covered[pc:end]):
                unresolved.append({"address": f"0x{pc:06x}", "kind": "overlapping_instruction",
                                   "detail": f"Candidate size {ins.size}"})
                break
            covered[pc:end] = b"\x01" * ins.size
            mnemonic = ins.mnemonic.split(".")[0]
            row = {"address": f"0x{pc:06x}", "size": ins.size, "bytes": ins.bytes.hex(),
                   "mnemonic": ins.mnemonic, "operands": ins.op_str,
                   "evidence": "mame_observed_pc" if pc in observed else "static_control_flow_candidate"}
            decoded[pc] = row
            # Direct address operands are evidence of encoded references, not
            # proof that a RAM field has any particular gameplay meaning.
            for operand_index, op in enumerate(ins.operands):
                address = None
                evidence = "absolute_operand"
                if op.type == k.M68K_OP_MEM and op.address_mode in (k.M68K_AM_ABSOLUTE_DATA_LONG, k.M68K_AM_ABSOLUTE_DATA_SHORT):
                    address = op.imm & 0xFFFFFFFF
                    if op.address_mode == k.M68K_AM_ABSOLUTE_DATA_SHORT and address & 0x8000:
                        address |= 0xFFFF0000
                elif op.type == k.M68K_OP_IMM:
                    address = op.imm & 0xFFFFFFFF
                    evidence = "immediate_value_candidate"
                elif op.type == k.M68K_OP_MEM and op.address_mode == k.M68K_AM_REGI_ADDR_DISP and op.mem.base_reg == k.M68K_REG_A5:
                    address = (0x410000 + op.mem.disp) & 0xFFFFFFFF
                    evidence = "a5_410000_convention_candidate_not_dataflow_proven"
                if address is not None:
                    region = next((name for name, start, stop, _, _ in MEMORY_MAP if start <= address <= stop and start >= 0x300000), None)
                    if region:
                        references.append({"instruction": f"0x{pc:06x}", "operand_index": operand_index,
                                           "address": f"0x{address:08x}", "region": region,
                                           "evidence": evidence, "instruction_text": ins.mnemonic + " " + ins.op_str})

            is_call = mnemonic in ("jsr", "bsr")
            is_jump = mnemonic in ("jmp", "bra")
            is_conditional = any(op.type == k.M68K_OP_BR_DISP for op in ins.operands) and not is_call and not is_jump
            if is_call or is_jump or is_conditional:
                target = direct_target(ins)
                kind = "call" if is_call else "jump" if is_jump else "conditional_branch"
                transfer(pc, target, kind)
                if is_call and target is not None:
                    call_targets[target] += 1
                if is_jump:
                    terminators.add(pc)
                    break
                continuation = end
                if is_call and target == INLINE_TEXT_HELPER and inline_guard:
                    nul = data.find(b"\0", end, min(end + 4096, len(data)))
                    if nul < 0:
                        unresolved.append({"address": f"0x{pc:06x}", "kind": "unterminated_inline_text",
                                           "detail": "Signature-verified inline-text helper, no NUL in next 4096 bytes"})
                        break
                    continuation = (nul + 2) & ~1
                    inline_strings.append({"call": f"0x{pc:06x}", "start": f"0x{end:06x}",
                                           "end_including_nul": f"0x{nul:06x}", "resume": f"0x{continuation:06x}",
                                           "text": data[end:nul].decode("ascii", errors="backslashreplace"),
                                           "evidence": "signature_verified_helper_consumes_inline_string"})
                transfer(pc, continuation, "call_continuation_candidate" if is_call else "conditional_fallthrough")
                pc = continuation
                continue
            if mnemonic in ("rts", "rte", "rtr", "rtd", "rtm"):
                terminators.add(pc)
                break
            if mnemonic in ("jmp", "callm", "trap", "trapv", "illegal", "bkpt", "stop"):
                unresolved.append({"address": f"0x{pc:06x}", "kind": "exception_or_special_control_transfer",
                                   "detail": ins.mnemonic + " " + ins.op_str})
                terminators.add(pc)
                break
            pc = end

    ordered = sorted(decoded)
    edge_map: dict[int, list[dict]] = {}
    for edge in edges:
        edge_map.setdefault(int(edge["source"], 16), []).append(edge)
    blocks = []
    block_start = None
    block_end = None
    block_count = 0
    block_size = 0
    last_pc = None
    for pc in ordered:
        if block_start is not None and (pc in leaders or pc != block_end or last_pc in edge_map or last_pc in terminators):
            blocks.append({"start": f"0x{block_start:06x}", "end_exclusive": f"0x{block_end:06x}",
                           "instructions": block_count, "bytes": block_size})
            block_start = None
        if block_start is None:
            block_start, block_count, block_size = pc, 0, 0
        block_count += 1
        block_size += decoded[pc]["size"]
        block_end = pc + decoded[pc]["size"]
        last_pc = pc
    if block_start is not None:
        blocks.append({"start": f"0x{block_start:06x}", "end_exclusive": f"0x{block_end:06x}",
                       "instructions": block_count, "bytes": block_size})
    functions = [{"entry": f"0x{address:06x}", "direct_call_sites": call_targets[address],
                  "vector_or_manual_seed": ";".join(sorted(seeds.get(address, []))),
                  "decoded_at_entry": address in decoded, "status": "entry_candidate_not_verified_function_boundary"}
                 for address in sorted(set(call_targets) | set(seeds)) if valid_code_address(address)]
    summary = {
        "analysis_kind": "static_control_flow_candidates", "decoder": "Capstone", "decoder_version": capstone.__version__,
        "cpu_mode": "MC68020 big-endian", "sha256_program": hashlib.sha256(data).hexdigest(),
        "seed_count": len(seeds), "decoded_instruction_candidates": len(decoded),
        "observed_pc_seeds": len(observed), "observed_pcs_decoded": len(observed.intersection(decoded)),
        "decoded_byte_candidates": sum(row["size"] for row in decoded.values()),
        "basic_blocks": len(blocks), "function_entry_candidates": len(functions),
        "explicit_edges": len(edges), "unresolved_path_ends": len(unresolved),
        "encoded_or_convention_address_references": len(references),
        "inline_text_helper_signature_matched": inline_guard,
        "inline_strings_skipped": len(inline_strings), "boot_continuation_signature_matched": boot_guard,
        "limitations": [
            "Static candidates are not all executed code; call continuations assume an ordinary returning callee except the signature-verified inline-text helper",
            "Indirect branches/calls and jump tables are not guessed; unresolved.csv records them",
            "Function entries are candidates; function extents and gameplay semantics are not reconstructed",
            "A5-relative references assume the observed 0x410000 convention and are labelled separately from absolute references",
            "No percentage of the entire game has been recovered or verified by this traversal",
        ],
    }
    _csv(output_dir / "instructions.csv", ["address", "size", "bytes", "mnemonic", "operands", "evidence"], [decoded[pc] for pc in ordered])
    _csv(output_dir / "control-flow.csv", ["source", "target", "kind"], edges)
    _csv(output_dir / "basic-blocks.csv", ["start", "end_exclusive", "instructions", "bytes"], blocks)
    _csv(output_dir / "function-candidates.csv", ["entry", "direct_call_sites", "vector_or_manual_seed", "decoded_at_entry", "status"], functions)
    _csv(output_dir / "unresolved.csv", ["address", "kind", "detail"], unresolved)
    _csv(output_dir / "address-references.csv", ["instruction", "operand_index", "address", "region", "evidence", "instruction_text"], references)
    _csv(output_dir / "inline-strings.csv", ["call", "start", "end_including_nul", "resume", "text", "evidence"], inline_strings)
    (output_dir / "disassembly-report.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    (output_dir / "seeds.json").write_text(json.dumps({f"0x{address:06x}": sorted(evidence) for address, evidence in sorted(seeds.items())}, indent=2) + "\n", encoding="utf-8")
    function_addresses = {int(row["entry"], 16) for row in functions}
    with (output_dir / "pwrgoal.asm").open("w", encoding="utf-8") as handle:
        handle.write("; Power Goal: static control-flow candidates, Capstone MC68020.\n")
        handle.write("; Not a complete or runtime-verified disassembly. See unresolved.csv.\n\n")
        previous_end = None
        for pc in ordered:
            if previous_end != pc:
                handle.write(f"\n; gap / new path; ROM address ${pc:06x}\n")
            if pc in function_addresses:
                handle.write(f"entry_candidate_{pc:06x}: ; {'; '.join(sorted(seeds.get(pc, [])))}\n")
            row = decoded[pc]
            handle.write(f"{pc:06x}:  {row['bytes']:<24} {row['mnemonic']:<10} {row['operands']}\n")
            previous_end = pc + row["size"]
    return summary
