#!/usr/bin/env python3
"""Capture unchanged original goalkeeper subroutine entry/return in MAME."""
from probe_ball_control import ENTRIES, main
ENTRIES.clear()
ENTRIES.update(keeper_normal=0x1bfa8, keeper_contact=0x213aa,
               keeper_reaction=0x22eea, keeper_target=0x22a86,
               keeper_catch=0x1ca34, keeper_catch_init=0x1c964,
               keeper_held=0x1e60a, keeper_throw=0x1f978,
               keeper_kick=0x1f9cc)
if __name__=='__main__':main()
