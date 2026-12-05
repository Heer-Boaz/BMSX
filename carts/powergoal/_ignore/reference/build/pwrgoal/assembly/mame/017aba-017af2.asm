017ABA: 4A2A 00FD      tst.b   ($fd,A2)
017ABE: 670C           beq     $17acc
017AC0: 51EA 00FD      sf      ($fd,A2)
017AC4: 6A00 DB6E      bpl     $15634
017AC8: 6000 DB72      bra     $1563c
017ACC: 4A2A 0060      tst.b   ($60,A2)
017AD0: 6700 DC1E      beq     $156f0
017AD4: 532A 0060      subq.b  #1, ($60,A2)
017AD8: 4EF9 0003 2D26 jmp     $32d26.l
017ADE: 302A 007E      move.w  ($7e,A2), D0
017AE2: 902A 005F      sub.b   ($5f,A2), D0
017AE6: 0600 0010      addi.b  #$10, D0
017AEA: EA08           lsr.b   #5, D0
017AEC: 4EFB 0521 0004 jmp     ([$4,PC,D0.w*4])
