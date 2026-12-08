# GEO manual example

Runs the GEO chapter's small worked examples on two 4 × 4 squares, one moved
by (1, 1): XFORM2 on both, SAT2 on the transformed vertices, OVERLAP2D as a
candidate job and as a full pass, then a deliberately bad XFORM2 record
(fault `BAD_RECORD_FLAGS`), its acknowledgement and a zero-count recovery
job. GEO only writes RAM; the cart draws nothing.

Manual: [Geometry batch unit](../../docs/book1/geo.md#sec-geo)

`results.lua` declares the layouts and BSS that `cart.lua` fills and the test
reads.

Guest test: `tests/carts/geo_manual/geo_manual_assert.lua`. A separate
conformance suite covers SAT2 and OVERLAP2D result bits:
`npm test -- geometry-parity`. See
[Building and running a cart](../README.md).
