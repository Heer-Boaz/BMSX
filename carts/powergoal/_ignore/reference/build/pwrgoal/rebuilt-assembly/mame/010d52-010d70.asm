010D52: 7C50           moveq   #$50, D6
010D54: 4EB8 4580      jsr     $4580.w
010D58: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
010D5E: 2540 0054      move.l  D0, ($54,A2)
010D62: 4EB8 4730      jsr     $4730.w
010D66: 322D FC48      move.w  (-$3b8,A5), D1
010D6A: 323B 12E0      move.w  (-$20,PC,D1.w*2), D1
010D6E: 6032           bra     $10da2
