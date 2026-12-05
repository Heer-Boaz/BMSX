00D438: 082D 0004 F7B5 btst    #$4, (-$84b,A5)
00D43E: 670A           beq     $d44a
00D440: 3F3C 00A8      move.w  #$a8, -(A7)
00D444: 4EB8 1886      jsr     $1886.w
00D448: 548F           addq.l  #2, A7
00D44A: 4E75           rts
