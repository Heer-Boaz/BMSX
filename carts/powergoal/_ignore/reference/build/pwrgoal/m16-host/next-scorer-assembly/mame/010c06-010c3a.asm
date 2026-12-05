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
