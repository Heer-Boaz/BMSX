014C44: 6100 00CE      bsr     $14d14
014C48: 6100 00E4      bsr     $14d2e
014C4C: 102A 0029      move.b  ($29,A2), D0
014C50: 0000 00F0      ori.b   #$f0, D0
014C54: 5200           addq.b  #1, D0
014C56: 661C           bne     $14c74
014C58: 4A6A 0088      tst.w   ($88,A2)
014C5C: 6700 0076      beq     $14cd4
014C60: 556A 0088      subq.w  #2, ($88,A2)
014C64: 302A 0088      move.w  ($88,A2), D0
014C68: B06A 0044      cmp.w   ($44,A2), D0
014C6C: 6E34           bgt     $14ca2
014C6E: 426A 0088      clr.w   ($88,A2)
014C72: 602E           bra     $14ca2
014C74: 082A 0006 0001 btst    #$6, ($1,A2)
014C7A: 6606           bne     $14c82
014C7C: 322A 0040      move.w  ($40,A2), D1
014C80: 6004           bra     $14c86
014C82: 322A 0042      move.w  ($42,A2), D1
014C86: B26A 0088      cmp.w   ($88,A2), D1
014C8A: 6F12           ble     $14c9e
014C8C: 546A 0088      addq.w  #2, ($88,A2)
014C90: 302A 0044      move.w  ($44,A2), D0
014C94: B06A 0088      cmp.w   ($88,A2), D0
014C98: 6308           bls     $14ca2
014C9A: 3540 0088      move.w  D0, ($88,A2)
014C9E: 6100 0358      bsr     $14ff8
014CA2: 6100 228C      bsr     $16f30
014CA6: 4A6A 0090      tst.w   ($90,A2)
014CAA: 6618           bne     $14cc4
014CAC: 102A 005F      move.b  ($5f,A2), D0
014CB0: 902A 005D      sub.b   ($5d,A2), D0
014CB4: 0600 0088      addi.b  #-$78, D0
014CB8: 0C00 0010      cmpi.b  #$10, D0
014CBC: 6200 0006      bhi     $14cc4
014CC0: 6000 0676      bra     $15338
014CC4: 302A 005C      move.w  ($5c,A2), D0
014CC8: 4EB9 0000 50F0 jsr     $50f0.l
014CCE: 4EF9 0001 7AA4 jmp     $17aa4.l
014CD4: 302A 005C      move.w  ($5c,A2), D0
014CD8: 4EBA 23D6      jsr     ($23d6,PC) ; ($170b0)
014CDC: 4A2A 0001      tst.b   ($1,A2)
014CE0: 6B00 082E      bmi     $15510
014CE4: 0C6A 0580 0072 cmpi.w  #$580, ($72,A2)
014CEA: 6E00 0824      bgt     $15510
014CEE: 6000 08DC      bra     $155cc
014CF2: 4E75           rts
