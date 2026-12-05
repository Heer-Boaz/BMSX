010B7A: 3007      move.w  D7, D0
010B7C: 4847      swap    D7
010B7E: 3207      move.w  D7, D1
010B80: 4847      swap    D7
010B82: 906A 0006 sub.w   ($6,A2), D0
010B86: 926A 0008 sub.w   ($8,A2), D1
010B8A: 4EB8 4EA8 jsr     $4ea8.w
010B8E: 3540 005E move.w  D0, ($5e,A2)
010B92: 6014      bra     $10ba8
010B94: 3007      move.w  D7, D0
010B96: 4847      swap    D7
010B98: 3207      move.w  D7, D1
010B9A: 4847      swap    D7
010B9C: 906A 0006 sub.w   ($6,A2), D0
010BA0: 926A 0008 sub.w   ($8,A2), D1
010BA4: 4EB8 4EA8 jsr     $4ea8.w
010BA8: 3540 005C move.w  D0, ($5c,A2)
010BAC: 3541 000E move.w  D1, ($e,A2)
010BB0: 302A 0088 move.w  ($88,A2), D0
010BB4: B06D 077C cmp.w   ($77c,A5), D0
010BB8: 6C06      bge     $10bc0
010BBA: 5240      addq.w  #1, D0
010BBC: 3540 0088 move.w  D0, ($88,A2)
010BC0: B240      cmp.w   D0, D1
010BC2: 6F16      ble     $10bda
010BC4: 4EBA 00B4 jsr     ($b4,PC) ; ($10c7a)
010BC8: 4EBA 01B2 jsr     ($1b2,PC) ; ($10d7c)
010BCC: 3F3C 0001 move.w  #$1, -(A7)
010BD0: 4EB8 0974 jsr     $974.w
010BD4: 544F      addq.w  #2, A7
010BD6: 6000 FFBC bra     $10b94
010BDA: 4847      swap    D7
010BDC: 2547 0006 move.l  D7, ($6,A2)
010BE0: 4E75      rts
010BE2: 536A 0088 subq.w  #1, ($88,A2)
010BE6: 6F14      ble     $10bfc
010BE8: 4EBA 0090 jsr     ($90,PC) ; ($10c7a)
010BEC: 4EBA 018E jsr     ($18e,PC) ; ($10d7c)
010BF0: 3F3C 0001 move.w  #$1, -(A7)
010BF4: 4EB8 0974 jsr     $974.w
010BF8: 544F      addq.w  #2, A7
010BFA: 60E6      bra     $10be2
010BFC: 426A 0088 clr.w   ($88,A2)
010C00: 426A 0004 clr.w   ($4,A2)
010C04: 4E75      rts
