0173AE: 302A 0020 move.w  ($20,A2), D0
0173B2: 4840      swap    D0
0173B4: 302A 005E move.w  ($5e,A2), D0
0173B8: 0600 0010 addi.b  #$10, D0
0173BC: EA48      lsr.w   #5, D0
0173BE: D045      add.w   D5, D0
0173C0: 4EF8 31A0 jmp     $31a0.w
