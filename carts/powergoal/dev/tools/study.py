"""Local Power Goal research bundle; not part of the shared CPU model."""
from pathlib import Path

CART = Path(__file__).resolve().parents[2]
REF = CART / 'dev/reference'
REGIONS = REF / 'build/pwrgoal/regions'
ROM = REGIONS / 'maincpu.bin'
