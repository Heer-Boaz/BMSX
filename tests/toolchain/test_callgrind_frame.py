from collections import Counter
from io import StringIO
import re
import unittest

from scripts.profiling.callgrind_frame import read_costs


class FrameAttribution(unittest.TestCase):
    def test_self_cost_follows_instruction_not_call_edge_or_function_base(self):
        part = """pid: 42
positions: instr line
events: Ir
ob=(1) ???
fn=(1) 0x1000
0x1000 0 9
calls=1 0x2000 0
+8 0 70
+8 0 5
* 0 3
+8 0 1
ob=(2) app.so
fn=(1)
0x1000 0 2
totals: 20
"""
        costs, total = read_costs(StringIO(part))
        self.assertEqual(costs["0x1000"], 20)
        self.assertEqual(total, 20)

    def test_inline_lines_exclude_callee_costs_and_follow_compressed_positions(self):
        part = """positions: instr line
events: Ir
fl=(1) cpu.cpp
fn=(1) loop'caller
0x10 20 4
cfi=(2) operands.h
cfn=(2) helper'loop
calls=1 0x80 3
+4 +2 100
fi=(2)
+4 -17 7
fe=(1)
+4 23 2
fn=(2)
0x80 3 11
totals: 24
"""
        locations = Counter()
        costs, total = read_costs(StringIO(part), self_lines=re.compile("^loop$"), locations=locations)
        self.assertEqual(locations, {("cpu.cpp", 20): 4, ("operands.h", 5): 7, ("cpu.cpp", 23): 2})
        self.assertEqual(locations.total(), costs["loop'caller"])
        self.assertEqual(total, 24)
