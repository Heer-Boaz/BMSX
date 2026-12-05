016F30: 6100 0006 bsr     $16f38
016F34: 6000 017A bra     $170b0
016F38: 302A 0088 move.w  ($88,A2), D0
016F3C: 3540 0004 move.w  D0, ($4,A2)
016F40: 302A 005C move.w  ($5c,A2), D0
016F44: 322A 0004 move.w  ($4,A2), D1
016F48: 4EB8 2062 jsr     $2062.w
016F4C: D16A 0006 add.w   D0, ($6,A2)
016F50: D36A 0008 add.w   D1, ($8,A2)
016F54: 322A 0008 move.w  ($8,A2), D1
016F58: 4A2D 0126 tst.b   ($126,A5)
016F5C: 660A      bne     $16f68
016F5E: 4A6D FC4A tst.w   (-$3b6,A5)
016F62: 6604      bne     $16f68
016F64: 6100 0008 bsr     $16f6e
016F68: 302A 005C move.w  ($5c,A2), D0
016F6C: 4E75      rts
