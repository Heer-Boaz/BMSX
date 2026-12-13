0434BE: 48E7 0F00 movem.l D4-D7, -(A7)
0434C2: 3800      move.w  D0, D4
0434C4: 0244 00FF andi.w  #$ff, D4
0434C8: 7A00      moveq   #$0, D5
0434CA: 7E64      moveq   #$64, D7
0434CC: 611C      bsr     $434ea
0434CE: 7E0A      moveq   #$a, D7
0434D0: 6118      bsr     $434ea
0434D2: 6106      bsr     $434da
0434D4: 4CDF 00F0 movem.l (A7)+, D4-D7
0434D8: 4E75      rts
0434DA: 1A3C 0030 move.b  #$30, D5
0434DE: 1C04      move.b  D4, D6
0434E0: DC05      add.b   D5, D6
0434E2: 3106      move.w  D6, -(A0)
0434E4: 4844      swap    D4
0434E6: 48C4      ext.l   D4
0434E8: 4E75      rts
0434EA: 88C7      divu.w  D7, D4
0434EC: 66EC      bne     $434da
0434EE: 1C05      move.b  D5, D6
0434F0: 66F0      bne     $434e2
0434F2: 60F0      bra     $434e4
