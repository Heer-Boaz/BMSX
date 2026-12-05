02BC1C: 4EBA 001C jsr     ($1c,PC) ; ($2bc3a)
02BC20: 4A41      tst.w   D1
02BC22: 6710      beq     $2bc34
02BC24: C142      exg     D0, D2
02BC26: 4EB8 200E jsr     $200e.w
02BC2A: 4841      swap    D1
02BC2C: 4241      clr.w   D1
02BC2E: E289      lsr.l   #1, D1
02BC30: 82C0      divu.w  D0, D1
02BC32: 3002      move.w  D2, D0
02BC34: 4E75      rts
