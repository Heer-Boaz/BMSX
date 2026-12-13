010DD6: 6116      bsr     $10dee
010DD8: 7210      moveq   #$10, D1
010DDA: D22A 005F add.b   ($5f,A2), D1
010DDE: EA49      lsr.w   #5, D1
010DE0: D240      add.w   D0, D1
010DE2: 302A 0020 move.w  ($20,A2), D0
010DE6: 4840      swap    D0
010DE8: 3001      move.w  D1, D0
010DEA: 4EF8 31A0 jmp     $31a0.w
010DEE: 3202      move.w  D2, D1
010DF0: 0641 00E0 addi.w  #$e0, D1
010DF4: 0C41 01C0 cmpi.w  #$1c0, D1
010DF8: 640C      bcc     $10e06
010DFA: 3203      move.w  D3, D1
010DFC: 0641 0070 addi.w  #$70, D1
010E00: 0C41 0170 cmpi.w  #$170, D1
010E04: 6502      bcs     $10e08
010E06: 584F      addq.w  #4, A7
010E08: 4E75      rts
