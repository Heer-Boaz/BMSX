010C7A: 302A 005C      move.w  ($5c,A2), D0
010C7E: 322A 0088      move.w  ($88,A2), D1
010C82: 3541 0004      move.w  D1, ($4,A2)
010C86: 4EB8 2062      jsr     $2062.w
010C8A: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
010C90: D440           add.w   D0, D2
010C92: D641           add.w   D1, D3
010C94: 48AA 000C 0006 movem.w D2-D3, ($6,A2)
010C9A: 4E75           rts
