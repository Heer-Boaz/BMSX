016CFE: 08D2 0007      bset    #$7, (A2)
016D02: 357C 0010 0088 move.w  #$10, ($88,A2)
016D08: 4EB9 0002 B288 jsr     $2b288.l
016D0E: 7801           moveq   #$1, D4
016D10: 357C 0028 009A move.w  #$28, ($9a,A2)
016D16: 426A 0058      clr.w   ($58,A2)
016D1A: 47FA FFDA      lea     (-$26,PC) ; ($16cf6), A3
016D1E: 49FA 0070      lea     ($70,PC) ; ($16d90), A4
016D22: 3C1C           move.w  (A4)+, D6
016D24: 4A6A 0058      tst.w   ($58,A2)
016D28: 671C           beq     $16d46
016D2A: 4A44           tst.w   D4
016D2C: 6718           beq     $16d46
016D2E: D86A 009A      add.w   ($9a,A2), D4
016D32: 6B06           bmi     $16d3a
016D34: 596A 009A      subq.w  #4, ($9a,A2)
016D38: 600C           bra     $16d46
016D3A: 7800           moveq   #$0, D4
016D3C: 3F3C 006D      move.w  #$6d, -(A7)
016D40: 4EB8 1886      jsr     $1886.w
016D44: 548F           addq.l  #2, A7
016D46: 4EBA 01F0      jsr     ($1f0,PC) ; ($16f38)
016D4A: 3A2A 0058      move.w  ($58,A2), D5
016D4E: 0C6A 00C0 005C cmpi.w  #$c0, ($5c,A2)
016D54: 6C08           bge     $16d5e
016D56: 0C6A 0040 005C cmpi.w  #$40, ($5c,A2)
016D5C: 6E02           bgt     $16d60
016D5E: 5C45           addq.w  #6, D5
016D60: 3544 000A      move.w  D4, ($a,A2)
016D64: 48E7 0E18      movem.l D4-D6/A3-A4, -(A7)
016D68: 6100 0412      bsr     $1717c
016D6C: 7A00           moveq   #$0, D5
016D6E: 4EBA 0A8A      jsr     ($a8a,PC) ; ($177fa)
016D72: 4CDF 1870      movem.l (A7)+, D4-D6/A3-A4
016D76: 3F3C 0001      move.w  #$1, -(A7)
016D7A: 4EB8 0974      jsr     $974.w
016D7E: 544F           addq.w  #2, A7
016D80: 51CE FFA2      dbra    D6, $16d24
016D84: 526A 0058      addq.w  #1, ($58,A2)
016D88: 3C1C           move.w  (A4)+, D6
016D8A: 6A98           bpl     $16d24
016D8C: 6000 FE88      bra     $16c16
