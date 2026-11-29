#!/usr/bin/env python3
"""Count disassembled instructions in emitted IR spans from BMSX_NATIVE_LOWERING."""

import argparse
from collections import defaultdict
from pathlib import Path
import re
import subprocess
import tempfile


def disassemble(image, objdump, machine, options):
    with tempfile.TemporaryFile() as binary:
        binary.write(image)
        binary.flush()
        flags = ["-M", options] if options else []
        listing = subprocess.run(
            [objdump, "-D", "-z", "--insn-width=16", "-b", "binary", "-m", machine, *flags,
             f"/proc/self/fd/{binary.fileno()}"],
            pass_fds=(binary.fileno(),), check=True, capture_output=True, text=True,
        ).stdout
    return {int(match.group(1), 16) for match in
            re.finditer(r"^[ \t]*([0-9a-f]+):[ \t]+(?:[0-9a-f]{2,8}[ \t]+)+\S", listing, re.M)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path)
    parser.add_argument("--objdump", default="objdump")
    parser.add_argument("--machine", default="i386:x86-64")
    parser.add_argument("--disassembler-options")
    args = parser.parse_args()
    totals = defaultdict(lambda: [0, 0, 0])
    region_count = host_count = row_count = 0
    rows = []
    with args.trace.open() as trace:
        for line in trace:
            if line.startswith("native-lowering-row "):
                _, _, kind, guest, first, end = line.split()
                rows.append((kind, int(guest), int(first), int(end)))
            elif line.startswith("native-lowering-code "):
                code = bytes.fromhex(line.split()[1])
                addresses = disassemble(code, args.objdump, args.machine, args.disassembler_options)
                host_count += len(addresses)
                region_count += 1
                for kind, guest, first, end in rows:
                    group = totals[kind]
                    group[0] += guest
                    group[1] += sum(address in addresses for address in range(first, end))
                    group[2] += end - first
                row_count += len(rows)
                rows.clear()

    if not region_count:
        parser.error("no native-lowering records in trace")
    print("ir_kind               guest_insn  host_instructions  code_bytes  host_per_guest")
    for kind, (guest, host, byte_count) in sorted(totals.items()):
        print(f"{kind:20}  {guest:10}  {host:17}  {byte_count:10}  {host / guest:14.2f}")
    guest = sum(group[0] for group in totals.values())
    hot = sum(group[1] for group in totals.values())
    print(f"{region_count} regions; {row_count} IR rows, {guest} guest instructions; {hot} host instructions in row spans "
          f"({hot / guest:.2f}/guest instruction); {host_count - hot} outside row spans")


if __name__ == "__main__":
    main()
