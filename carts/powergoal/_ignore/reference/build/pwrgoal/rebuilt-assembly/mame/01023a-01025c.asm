01023A: 426A 000A clr.w   ($a,A2)
01023E: 426D 077A clr.w   ($77a,A5)
010242: 7C04      moveq   #$4, D6
010244: 4E75      rts
010246: 3F3C 0074 move.w  #$74, -(A7)
01024A: 4EB8 1886 jsr     $1886.w
01024E: 548F      addq.l  #2, A7
010250: 426A 000A clr.w   ($a,A2)
010254: 426D 077A clr.w   ($77a,A5)
010258: 7C00      moveq   #$0, D6
01025A: 4E75      rts
