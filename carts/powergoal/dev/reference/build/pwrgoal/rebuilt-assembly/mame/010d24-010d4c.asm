010D24: 7C50           moveq   #$50, D6
010D26: 4EB8 4580      jsr     $4580.w
010D2A: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
010D30: 2540 0054      move.l  D0, ($54,A2)
010D34: 4EB8 4730      jsr     $4730.w
010D38: 322D FC48      move.w  (-$3b8,A5), D1
010D3C: 082A 0005 0001 btst    #$5, ($1,A2)
010D42: 6702           beq     $10d46
010D44: 5641           addq.w  #3, D1
010D46: 323B 12D0      move.w  (-$30,PC,D1.w*2), D1
010D4A: 6056           bra     $10da2
