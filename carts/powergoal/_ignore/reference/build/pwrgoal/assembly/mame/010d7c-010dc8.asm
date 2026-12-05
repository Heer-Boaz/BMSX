010D7C: 7C50           moveq   #$50, D6
010D7E: 4EB8 4580      jsr     $4580.w
010D82: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
010D88: 2540 0054      move.l  D0, ($54,A2)
010D8C: 4EB8 4730      jsr     $4730.w
010D90: 322D FC48      move.w  (-$3b8,A5), D1
010D94: 082A 0005 0001 btst    #$5, ($1,A2)
010D9A: 6702           beq     $10d9e
010D9C: 5641           addq.w  #3, D1
010D9E: 323B 12D0      move.w  (-$30,PC,D1.w*2), D1
010DA2: 302A 0088      move.w  ($88,A2), D0
010DA6: E648           lsr.w   #3, D0
010DA8: D06A 0058      add.w   ($58,A2), D0
010DAC: B046           cmp.w   D6, D0
010DAE: 6502           bcs     $10db2
010DB0: 4240           clr.w   D0
010DB2: 3540 0058      move.w  D0, ($58,A2)
010DB6: 0200 00F8      andi.b  #$f8, D0
010DBA: 3C00           move.w  D0, D6
010DBC: E44E           lsr.w   #2, D6
010DBE: D041           add.w   D1, D0
010DC0: 356A 0088 0004 move.w  ($88,A2), ($4,A2)
010DC6: 600E           bra     $10dd6
