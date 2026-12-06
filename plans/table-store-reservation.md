# No reservation operand on a table store

LuaJIT [`expr_table` and `bcemit_store`](../third_party/luajit/src/lj_parse.c)
size `TNEW` or build a `TDUP` template from the constructor's own fields.
An assignment to a string field becomes `TSETS`: its operands name the
value, receiver and string key. There is no estimate of subsequent inserts.
[`lj_tab_newkey` and `rehashtab`](../third_party/luajit/src/lj_tab.c) use the
actual table and incoming key when no free node remains. In the recorder,
[`lj_record_idx`](../third_party/luajit/src/lj_record.c) distinguishes a
missing hash slot from an existing slot holding nil. It guards the observed
lookup and metamethod path and emits `NEWREF` when a slot is needed.
Even the optional `rec_idx_bump` updates the *constructor* or template
from observed growth; it does not add an operand to `TSETS`.

BMSX no longer scans statements following a constructor or factory call
to predict growth. A field store does not request, decode, record or save
spare capacity. A refused assignment retains the resolved receiver, key and
value; rehash sizes the destination for live entries and the incoming key.
Normal operand widening and constructor-local capacities remain.

On the same Lua input, a factory returned `{}`; its caller wrote
`first = 5`, `second = 7`, then `first = 11`. LuaJIT emitted `TNEW 0 0`
and three `TSETS`; BLua32 O3 emitted `NEWT r0, 0, 0` and three
`SETFIELD`. Both returned 117 for `t.first * 10 + t.second`. This checks
the compiler decision and result, not native continuation or performance.
