"""Locate the exact longest measured host call, not the p99 histogram bucket."""
from decimal import Decimal

from output import digest


def read_peak(path):
    peak = outlier = None
    summary = budget = None
    positions = ("tick_before", "tick_after", "cycle_before", "cycle_after")
    with path.open() as stream:
        for line in stream:
            timing = line.startswith("[libretro-host][timing] retro_run ")
            deadlines = line.startswith("[libretro-host][timing] over_period=")
            slow = line.startswith("[libretro-host][slow-frame] ")
            if not (timing or deadlines or slow or line.startswith("[libretro-host][over-15ms] ")):
                continue
            row = dict(token.split("=", 1) for token in line.split()[1:] if "=" in token)
            if timing:
                if summary is not None:
                    raise ValueError(f"{path}: multiple timing windows; select a single run")
                summary = row
                continue
            if deadlines:
                budget = row
                continue
            sample = dict(host_frame=int(row["host_frame"]), run_ns=int(row["host_run_duration_ns" if slow else "run_ns"]))
            if positions[0] in row:
                sample.update((key, int(row[key])) for key in positions)
            # Retain the earliest tied maximum, as in the host's ranked list.
            best = peak if slow else outlier
            if best is None or (sample["run_ns"], -sample["host_frame"]) > (best["run_ns"], -best["host_frame"]):
                if slow:
                    peak = sample
                else:
                    outlier = sample
    if summary is None or budget is None or peak is None:
        raise ValueError(f"{path}: expected a complete frame timing report with exact slow-frame samples")
    if abs(Decimal(summary["max_ms"]) * 1000000 - peak["run_ns"]) > 500:
        raise ValueError(f"{path}: retained sample is not the reported maximum")
    if "tick_before" not in peak and outlier is not None and (peak["host_frame"], peak["run_ns"]) == (outlier["host_frame"], outlier["run_ns"]):
        peak = outlier  # Join the same host call, never substitute a different outlier.
    if "tick_before" not in peak:
        raise ValueError(f"maximum at host frame {peak['host_frame']} has no guest positions; use a guest-tick timing capture")
    if peak["tick_after"] == peak["tick_before"]:
        raise ValueError(f"maximum at host frame {peak['host_frame']} ({peak['run_ns']} ns) completed no guest tick; "
                         f"machine clocks {peak['cycle_before']} → {peak['cycle_after']}. Not selecting a different frame.")
    peak.update(log_sha256=digest(path), measured_calls=int(summary["count"]), p99_ms=int(summary["p99_ms"]),
                over_period=int(budget["over_period"]), missed_deadlines=int(budget["missed_deadlines"]))
    return peak
