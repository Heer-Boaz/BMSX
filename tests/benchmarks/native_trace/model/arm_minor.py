"""One fixed local ARM32 timing model, not an emulation of a particular SoC."""

import json
import sys
from pathlib import Path

import m5
from m5.objects import (
    AddrRange,
    ArmMinorCPU,
    Cache,
    DDR3_1600_8x8,
    L2XBar,
    MemCtrl,
    Process,
    Root,
    SEWorkload,
    SrcClockDomain,
    System,
    SystemXBar,
    VoltageDomain,
)


class L1(Cache):
    size = "32KiB"
    assoc = 4
    tag_latency = data_latency = response_latency = 2
    mshrs = 4
    tgts_per_mshr = 12


class L2(Cache):
    size = "512KiB"
    assoc = 8
    tag_latency = data_latency = response_latency = 12
    mshrs = 16
    tgts_per_mshr = 12


system = System()
system.clk_domain = SrcClockDomain(clock="1GHz", voltage_domain=VoltageDomain())
system.mem_mode = "timing"
system.mem_ranges = [AddrRange("1GiB")]
system.cpu = ArmMinorCPU(executeSetTraceTimeOnCommit=True, executeSetTraceTimeOnIssue=False)
system.cpu.icache, system.cpu.dcache = L1(), L1()
system.l2bus, system.l2, system.bus = L2XBar(), L2(), SystemXBar()
system.cpu.icache_port = system.cpu.icache.cpu_side
system.cpu.dcache_port = system.cpu.dcache.cpu_side
system.cpu.icache.mem_side = system.l2bus.cpu_side_ports
system.cpu.dcache.mem_side = system.l2bus.cpu_side_ports
system.l2.cpu_side = system.l2bus.mem_side_ports
system.l2.mem_side = system.bus.cpu_side_ports
system.system_port = system.bus.cpu_side_ports
system.dram = MemCtrl(dram=DDR3_1600_8x8(range=system.mem_ranges[0]))
system.dram.port = system.bus.mem_side_ports
binary, *args = sys.argv[1:]
system.workload = SEWorkload.init_compatible(binary)
system.cpu.workload = Process(cmd=[binary, *args], executable=binary, env=[])
system.cpu.createInterruptController()
system.cpu.createThreads()
system.exit_on_work_items = True
root = Root(full_system=False, system=system)
m5.instantiate()


def stop_at(reason):
    event = m5.simulate()
    if event.getCause() != reason:
        raise RuntimeError(f"expected {reason}, got {event.getCause()} ({event.getCode()})")
    return int(m5.curTick())


begin = stop_at("workbegin")
flags = [m5.debug.flags[f] for f in ("ExecEnable", "ExecEffAddr", "ExecMicro", "ExecUser", "ExecOpClass")]
for flag in flags:
    flag.enable()
end = stop_at("workend")
for flag in flags:
    flag.disable()
finished = m5.simulate()
if finished.getCode() or finished.getCause() != "exiting with last active thread context":
    raise RuntimeError(f"{finished.getCause()} ({finished.getCode()})")
Path(m5.options.outdir, "window.json").write_text(
    json.dumps(
        {
            "begin": begin,
            "end": end,
            "period": m5.ticks.fromSeconds(1e-9),
            "model": "gem5 ArmMinorCPU, 1 GHz, L1I/D 32 KiB, L2 512 KiB, DDR3_1600_8x8",
        }
    )
)
