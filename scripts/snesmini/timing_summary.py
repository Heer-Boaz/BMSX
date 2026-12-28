#!/usr/bin/env python3
"""Summarize host --timing-report logs: one line per log.

Usage: timing_summary.py DIR

Reads every DIR/*.log written by bmsx_libretro_host --timing-report and
prints retro_run avg, p99, p99.9 and max in milliseconds, the next three
slowest runs, core time excluding presentation, missed deadlines and frame
counts. Mini scanout reports use actual flip intervals after warmup. With
a [pmu] line (a preloaded PMU counter), it adds
instructions, cycles, IPC and cache refills per frame.
"""
import glob
import os
import re
import sys

TIMING = re.compile(r'retro_run count=(\d+) avg_ms=([\d.]+) p95_ms=\S+ p99_ms=(\S+) '
                    r'max_ms=([\d.]+) buckets_ms=(\S+)')
CORE = re.compile(r'core_without_present count=\d+ avg_ms=([\d.]+) p95_ms=\S+ p99_ms=(\S+) max_ms=([\d.]+)')
BUDGET = re.compile(r'over_period=(\d+) paced_runs=\d+ missed_deadlines=(\d+)')
PRESENT = re.compile(r'presented=(\d+) dropped=(\d+) warmup_')
SCANOUT = re.compile(r'\[scanout\] (\d+x\d+) timed_flips=(\d+) elapsed_ns=(\d+) max_interval_ns=(\d+)')


def percentile(buckets, count, fraction):
    need, seen = fraction * count, 0
    for bucket, frames in buckets:
        seen += frames
        if seen >= need:
            return bucket


def summarize(path):
    text = open(path, errors='replace').read()
    name = os.path.basename(path)[:-4]
    match = TIMING.search(text)
    if not match:
        return f'{name}: no timing report'
    count = int(match[1])
    buckets = ((int(k), int(v)) for k, v in (item.split(':') for item in match[5].split(',')))
    slow = re.findall(r'\[slow-frame\] host_frame=\d+ run_ms=([\d.]+)', text)
    core = CORE.search(text)
    over, missed = BUDGET.search(text).groups()
    presented, dropped = PRESENT.search(text).groups()
    status = 'READY' if 'CARTRIDGE READY' in text else 'NOT BOOTED'
    faults = len(re.findall(r'(?i)fault', text))
    line = (f'{name:12} {status} faults={faults} frames {count} run avg {match[2]} '
            f'p99 {match[3]} p99.9 {percentile(buckets, count, .999)} '
            f'max {match[4]} next {" ".join(slow[1:4])}'
            f' | core avg {core[1]} p99 {core[2]} max {core[3]}'
            f' | over {over} missed {missed} presented {presented} dropped {dropped}')
    for size, flips, elapsed, longest in SCANOUT.findall(text):
        hz = (int(flips) - 1) * 1e9 / int(elapsed)
        line += f' | {size} {flips} flips {hz:.3f} Hz max interval {int(longest) / 1e6:.3f} ms'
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
