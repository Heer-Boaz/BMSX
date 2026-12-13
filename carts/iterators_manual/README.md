# BLua generic iteration: false is not nil

A custom iterator drives one generic `for` loop that requests three values.
A `false` first result still enters the body and only `nil` ends the loop;
values the iterator does not supply are nil; and the iterator receives its
own previous first result as control, even though the body assigns to that
variable. The cartridge prints three `Iter` lines with the call count, the
controls received and the values the body saw.

Manual: [Generic for](../../docs/book1/blua-programs.md#sec-blua-programs-generic-for)

Timeline for the ordinary ROM:
`tests/carts/iterators_manual/ordinary_timeline.json`.
See [Building and running a cart](../README.md).
