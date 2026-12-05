#!/usr/bin/env python3
"""Passively capture complete original keeper distance-based ball launches."""
from probe_ball_control import ENTRIES,main
ENTRIES.clear();ENTRIES.update(kick=0x2b01e,throw=0x2b0f0,target=0x30460)
if __name__=='__main__':main()
