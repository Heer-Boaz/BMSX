0168D6: 0052 C000 ori.w   #$c000, (A2)
0168DA: 302A 003C move.w  ($3c,A2), D0
0168DE: 720F      moveq   #$f, D1
0168E0: D040      add.w   D0, D0
0168E2: 655A      bcs     $1693e
0168E4: 51C9 FFFA dbra    D1, $168e0
0168E8: 4A6A 003C tst.w   ($3c,A2)
0168EC: 66E8      bne     $168d6
0168EE: 0252 3FFF andi.w  #$3fff, (A2)
0168F2: 487A FFE2 pea     (-$1e,PC) ; ($168d6)
0168F6: 4EB8 0B7E jsr     $b7e.w
0168FA: 584F      addq.w  #4, A7
0168FC: 4E75      rts
