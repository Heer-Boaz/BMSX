"""Partition one Callgrind dump by caller context, without adding inclusive edges.

Collect with --separate-callers=16 (or deeper). Pass ordered NAME=REGEX scopes:
the first scope matching a symbol in the recorded chain owns that self cost.
For example: callgrind_frame.py PART 'dispatch=CPU::runLoop' 'resize=TableRecord::resize'
Use @scripts/profiling/blua_frame.scopes for the BMSX execution-owner breakdown.
With debug line tables, --self-lines REGEX breaks down
matching self symbols by recorded source position, including inline files.
These rows explain the enclosing symbol, not extra work or literal cycles.
"""

import argparse
import re
from collections import Counter


def read_costs(lines, self_lines=None, locations=None):
    symbols = {"fn": {}, "fl": {}}
    source, lineno = "???", 0
    costs = Counter()
    edge = False
    for line in lines:
        if line.startswith("events:"):
            event = line.split()[1:].index("Ir")
        elif line.startswith("positions:"):
            columns = line.split()[1:]
            positions = len(columns)
            if self_lines:
                line_column = columns.index("line")
        elif line.startswith(("fn=", "cfn=", "jfn=", "fl=", "fi=", "fe=", "cfi=", "cfl=", "jfi=")):
            kind, value = line.rstrip().split("=", 1)
            file_record = kind in ("fl", "fi", "fe", "cfi", "cfl", "jfi")
            table = symbols["fl" if file_record else kind.lstrip("cj")]
            encoded = re.fullmatch(r"\((\d+)\)(?: (.*))?", value)
            if encoded:
                key, name = encoded.groups()
                if name is not None:
                    table[key] = name
                if kind in ("fn", "fl", "fi", "fe"):
                    value = table[key]
            if kind == "fn":
                current = value
            elif kind in ("fl", "fi", "fe"):
                source = value
        elif line.startswith(("calls=", "jump=", "jcnd=")):
            edge = True
        elif line[:1] in "0123456789*+-":
            fields = line.split()
            if self_lines:
                position = fields[line_column]
                if position != "*":
                    value = int(position, 0)
                    lineno = lineno + value if position[0] in "+-" else value
            if not edge:
                # The format omits trailing zero event columns.
                if len(fields) > positions + event:
                    count = int(fields[positions + event])
                    costs[current] += count
                    if self_lines and self_lines.search(current.partition("'")[0]):
                        locations[source, lineno] += count
            edge = False
        elif line.startswith("totals:"):
            total = int(line.split()[1 + event])
    if sum(costs.values()) != total:
        raise ValueError(f"exclusive costs sum to {sum(costs.values())}, expected {total}")
    return costs, total


def main():
    parser = argparse.ArgumentParser(description=__doc__, fromfile_prefix_chars="@")
    parser.add_argument("part", type=argparse.FileType("r"))
    parser.add_argument("scopes", nargs="+", metavar="NAME=REGEX")
    parser.add_argument("--self-lines", type=re.compile, metavar="SYMBOL_REGEX",
                        help="show exclusive source-line costs in matching self symbols (needs debug line tables)")
    args = parser.parse_args()
    scopes = [(name, re.compile(pattern)) for name, pattern in
              (arg.split("=", 1) for arg in args.scopes)]
    locations = Counter()
    costs, total = read_costs(args.part, args.self_lines, locations)
    groups = Counter()
    unmatched = Counter()
    for context, count in costs.items():
        for name, pattern in scopes:
            if pattern.search(context):
                groups[name] += count
                break
        else:
            unmatched[context.partition("'")[0]] += count
    for group, count in groups.most_common():
        print(f"{count:12,d}  {group}")
    print(f"{sum(unmatched.values()):12,d}  unmatched")
    print(f"{total:12,d}  total Ir")
    if args.self_lines:
        print(f"{locations.total():12,d}  self Ir matching {args.self_lines.pattern} (detail)")
        for (source, line), count in locations.most_common():
            print(f"{count:12,d}    {source}:{line}")
    for symbol, count in unmatched.most_common(10):
        print(f"{count:12,d}    unmatched: {symbol}")


if __name__ == "__main__":
    main()
