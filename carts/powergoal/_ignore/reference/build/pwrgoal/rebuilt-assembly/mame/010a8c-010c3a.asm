010A8C: 302A 000C      move.w  ($c,A2), D0
010A90: 322A 005E      move.w  ($5e,A2), D1
010A94: 4EB8 4FB8      jsr     $4fb8.w
010A98: 670E           beq     $10aa8
010A9A: D000           add.b   D0, D0
010A9C: D000           add.b   D0, D0
010A9E: D12A 005F      add.b   D0, ($5f,A2)
010AA2: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
010AA8: 4A00           tst.b   D0
010AAA: 4E75           rts
010AAC: 302A 000C      move.w  ($c,A2), D0
010AB0: 322A 005E      move.w  ($5e,A2), D1
010AB4: 4EB8 4FB8      jsr     $4fb8.w
010AB8: 6710           beq     $10aca
010ABA: D000           add.b   D0, D0
010ABC: D000           add.b   D0, D0
010ABE: D000           add.b   D0, D0
010AC0: D12A 005F      add.b   D0, ($5f,A2)
010AC4: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
010ACA: 4A00           tst.b   D0
010ACC: 4E75           rts
010ACE: 610A           bsr     $10ada
010AD0: 426A 0088      clr.w   ($88,A2)
010AD4: 426A 0004      clr.w   ($4,A2)
010AD8: 4E75           rts
010ADA: 3B7C 0020 077C move.w  #$20, ($77c,A5)
010AE0: 3B7C 0010 077E move.w  #$10, ($77e,A5)
010AE6: 3007           move.w  D7, D0
010AE8: 2207           move.l  D7, D1
010AEA: 4841           swap    D1
010AEC: 906A 0006      sub.w   ($6,A2), D0
010AF0: 926A 0008      sub.w   ($8,A2), D1
010AF4: 4EB8 4EA8      jsr     $4ea8.w
010AF8: 3540 005E      move.w  D0, ($5e,A2)
010AFC: 6012           bra     $10b10
010AFE: 3007           move.w  D7, D0
010B00: 2207           move.l  D7, D1
010B02: 4841           swap    D1
010B04: 906A 0006      sub.w   ($6,A2), D0
010B08: 926A 0008      sub.w   ($8,A2), D1
010B0C: 4EB8 4EA8      jsr     $4ea8.w
010B10: 3540 005C      move.w  D0, ($5c,A2)
010B14: 3541 000E      move.w  D1, ($e,A2)
010B18: 7400           moveq   #$0, D2
010B1A: 342A 0088      move.w  ($88,A2), D2
010B1E: 5242           addq.w  #1, D2
010B20: 3602           move.w  D2, D3
010B22: 5202           addq.b  #1, D2
010B24: 7000           moveq   #$0, D0
010B26: E24B           lsr.w   #1, D3
010B28: 6402           bcc     $10b2c
010B2A: D143           addx.w  D3, D0
010B2C: C4C3           mulu.w  D3, D2
010B2E: D440           add.w   D0, D2
010B30: 302D 077C      move.w  ($77c,A5), D0
010B34: B242           cmp.w   D2, D1
010B36: 41EA 0088      lea     ($88,A2), A0
010B3A: 6F0A           ble     $10b46
010B3C: 5250           addq.w  #1, (A0)
010B3E: B050           cmp.w   (A0), D0
010B40: 6E12           bgt     $10b54
010B42: 3080           move.w  D0, (A0)
010B44: 600E           bra     $10b54
010B46: 5350           subq.w  #1, (A0)
010B48: 3210           move.w  (A0), D1
010B4A: B26D 077E      cmp.w   ($77e,A5), D1
010B4E: 6E04           bgt     $10b54
010B50: 30AD 077E      move.w  ($77e,A5), (A0)
010B54: 0C6A 0020 000E cmpi.w  #$20, ($e,A2)
010B5A: 6F16           ble     $10b72
010B5C: 4EBA 011C      jsr     ($11c,PC) ; ($10c7a)
010B60: 4EBA 021A      jsr     ($21a,PC) ; ($10d7c)
010B64: 3F3C 0001      move.w  #$1, -(A7)
010B68: 4EB8 0974      jsr     $974.w
010B6C: 544F           addq.w  #2, A7
010B6E: 6000 FF8E      bra     $10afe
010B72: 4847           swap    D7
010B74: 2547 0006      move.l  D7, ($6,A2)
010B78: 4E75           rts
010B7A: 3007           move.w  D7, D0
010B7C: 4847           swap    D7
010B7E: 3207           move.w  D7, D1
010B80: 4847           swap    D7
010B82: 906A 0006      sub.w   ($6,A2), D0
010B86: 926A 0008      sub.w   ($8,A2), D1
010B8A: 4EB8 4EA8      jsr     $4ea8.w
010B8E: 3540 005E      move.w  D0, ($5e,A2)
010B92: 6014           bra     $10ba8
010B94: 3007           move.w  D7, D0
010B96: 4847           swap    D7
010B98: 3207           move.w  D7, D1
010B9A: 4847           swap    D7
010B9C: 906A 0006      sub.w   ($6,A2), D0
010BA0: 926A 0008      sub.w   ($8,A2), D1
010BA4: 4EB8 4EA8      jsr     $4ea8.w
010BA8: 3540 005C      move.w  D0, ($5c,A2)
010BAC: 3541 000E      move.w  D1, ($e,A2)
010BB0: 302A 0088      move.w  ($88,A2), D0
010BB4: B06D 077C      cmp.w   ($77c,A5), D0
010BB8: 6C06           bge     $10bc0
010BBA: 5240           addq.w  #1, D0
010BBC: 3540 0088      move.w  D0, ($88,A2)
010BC0: B240           cmp.w   D0, D1
010BC2: 6F16           ble     $10bda
010BC4: 4EBA 00B4      jsr     ($b4,PC) ; ($10c7a)
010BC8: 4EBA 01B2      jsr     ($1b2,PC) ; ($10d7c)
010BCC: 3F3C 0001      move.w  #$1, -(A7)
010BD0: 4EB8 0974      jsr     $974.w
010BD4: 544F           addq.w  #2, A7
010BD6: 6000 FFBC      bra     $10b94
010BDA: 4847           swap    D7
010BDC: 2547 0006      move.l  D7, ($6,A2)
010BE0: 4E75           rts
010BE2: 536A 0088      subq.w  #1, ($88,A2)
010BE6: 6F14           ble     $10bfc
010BE8: 4EBA 0090      jsr     ($90,PC) ; ($10c7a)
010BEC: 4EBA 018E      jsr     ($18e,PC) ; ($10d7c)
010BF0: 3F3C 0001      move.w  #$1, -(A7)
010BF4: 4EB8 0974      jsr     $974.w
010BF8: 544F           addq.w  #2, A7
010BFA: 60E6           bra     $10be2
010BFC: 426A 0088      clr.w   ($88,A2)
010C00: 426A 0004      clr.w   ($4,A2)
010C04: 4E75           rts
010C06: 4EBA FF72      jsr     (-$8e,PC) ; ($10b7a)
010C0A: 7000           moveq   #$0, D0
010C0C: 0812 0000      btst    #$0, (A2)
010C10: 6704           beq     $10c16
010C12: 0600 0080      addi.b  #-$80, D0
010C16: 3540 000C      move.w  D0, ($c,A2)
010C1A: 026A 00F8 005E andi.w  #$f8, ($5e,A2)
010C20: 4EBA FE8A      jsr     (-$176,PC) ; ($10aac)
010C24: 6712           beq     $10c38
010C26: 6152           bsr     $10c7a
010C28: 4EBA 0152      jsr     ($152,PC) ; ($10d7c)
010C2C: 3F3C 0001      move.w  #$1, -(A7)
010C30: 4EB8 0974      jsr     $974.w
010C34: 544F           addq.w  #2, A7
010C36: 60E8           bra     $10c20
010C38: 4E75           rts
