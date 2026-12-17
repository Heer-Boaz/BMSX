#!/usr/bin/env python3
"""Summarize host --timing-report logs: one line per log.

Usage: timing_summary.py DIR

Reads every DIR/*.log written by bmsx_libretro_host --timing-report and
prints core_without_present avg, p99, p99.9 and max in milliseconds (p99
and p99.9 from the 1 ms buckets), the next three slowest frames, and the
cart status. With a [pmu] line (a preloaded PMU counter), it adds
instructions, cycles, IPC and cache refills per frame.
"""
import glob
import os
import re
import sys

TIMING = re.compile(r'core_without_present count=(\d+) avg_ms=([\d.]+) p95_ms=(\d+) p99_ms=(\d+) '
                    r'max_ms=([\d.]+) buckets_ms=(\S+)')


def percentile(buckets, count, fraction):
    need, seen = fraction * count, 0
    for bucket, frames in buckets:
        seen += frames
        if seen >= need:
            return bucket
    return buckets[-1][0]


def summarize(path):
    text = open(path, errors='replace').read()
    name = os.path.basename(path)[:-4]
    match = TIMING.search(text)
    if not match:
        return f'{name}: no timing report'
    count = int(match[1])
    buckets = sorted((int(k), int(v)) for k, v in (item.split(':') for item in match[6].split(',')))
    slow = sorted((int(ns) / 1e6 for ns in re.findall(r'core_without_present_ns=(\d+)', text)), reverse=True)
    status = 'READY' if 'CARTRIDGE READY' in text else 'NOT BOOTED'
    faults = len(re.findall(r'(?i)fault', text))
    line = (f'{name:12} {status} faults={faults} frames {count} avg {float(match[2]):6.3f} '
            f'p99 {percentile(buckets, count, .99):2} p99.9 {percentile(buckets, count, .999):2} '
            f'max {float(match[5]):6.2f} next {" ".join(f"{ms:.1f}" for ms in slow[1:4])}')
    pmu_lines = re.findall(r'^\[pmu\](.*)$', text, re.M)
    if pmu_lines:
        pmu = dict(item.split('=') for item in pmu_lines[-1].split())
        if pmu.get('instructions', 'fail') != 'fail':
            per = {key: float(value) / count for key, value in pmu.items() if value != 'fail'}
            line += (f' | instr/f {per["instructions"] / 1e6:5.2f}M cyc/f {per["cycles"] / 1e6:5.2f}M '
                     f'IPC {per["instructions"] / per["cycles"]:.2f} l1i/f {per["l1i_refill"]:6.0f} '
                     f'l1d/f {per["l1d_refill"]:6.0f} l2d/f {per["l2d_refill"]:5.0f} '
                     f'bmis/f {per["branch_mispred"]:6.0f}')
    return line


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    for path in sorted(glob.glob(os.path.join(sys.argv[1], '*.log'))):
        print(summarize(path))


main()
