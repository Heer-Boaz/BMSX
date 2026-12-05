005514: 4A6D 0090 tst.w   ($90,A5)
005518: 6614      bne     $552e
00551A: 426D 06EA clr.w   ($6ea,A5)
00551E: 3B40 0090 move.w  D0, ($90,A5)
005522: 3F3C 0021 move.w  #$21, -(A7)
005526: 4EB8 0AEE jsr     $aee.w
00552A: 544F      addq.w  #2, A7
00552C: 7000      moveq   #$0, D0
00552E: 4E75      rts
