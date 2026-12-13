00A4AE: EB49           lsl.w   #5, D1
00A4B0: D040           add.w   D0, D0
00A4B2: 4841           swap    D1
00A4B4: 3200           move.w  D0, D1
00A4B6: 4841           swap    D1
00A4B8: D041           add.w   D1, D0
00A4BA: D0FB 0092      adda.w  (-$6e,PC,D0.w), A0
00A4BE: D241           add.w   D1, D1
00A4C0: 2001           move.l  D1, D0
00A4C2: 4840           swap    D0
00A4C4: D040           add.w   D0, D0
00A4C6: D240           add.w   D0, D1
00A4C8: 4A29 0017      tst.b   ($17,A1)
00A4CC: 6606           bne     $a4d4
00A4CE: 303C C420      move.w  #$c420, D0
00A4D2: 6004           bra     $a4d8
00A4D4: 303C 8422      move.w  #$8422, D0
00A4D8: 227B 1120 FEB4 movea.l (-$14c,PC,D1.w), A1
00A4DE: 4EF8 3664      jmp     $3664.w
