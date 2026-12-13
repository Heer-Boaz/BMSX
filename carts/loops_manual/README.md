# BLua numeric-loop observations

Seven finite numeric `for` loops show that the start, limit and step are
evaluated once, in that order; that changing the locals they came from does
not change the iteration, while writing the loop variable in the body does;
and that a zero step raises no error. With step 0, start 1 and limit 3 skip
the body; start 3 with limit 1 and start 2 with limit 2 enter it and keep
their value until the written `break`. The cartridge prints six `Loops` lines
with the counts and sums.

Manual: [Numeric for](../../docs/book1/blua-programs.md#sec-blua-programs-numeric-for)

Guest test: `tests/carts/loops_manual/loops_manual_assert.lua`. Timeline for
the ordinary ROM: `tests/carts/loops_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
