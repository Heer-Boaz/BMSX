00DAD4: 302D FC48 move.w  (-$3b8,A5), D0
00DAD8: 227B 04EE movea.l (-$12,PC,D0.w*4), A1
00DADC: 302A 005E move.w  ($5e,A2), D0
00DAE0: 0600 0010 addi.b  #$10, D0
00DAE4: E648      lsr.w   #3, D0
00DAE6: 0240 001C andi.w  #$1c, D0
00DAEA: 2271 0000 movea.l (A1,D0.w), A1
00DAEE: 302A 0058 move.w  ($58,A2), D0
00DAF2: 0200 00F8 andi.b  #$f8, D0
00DAF6: E448      lsr.w   #2, D0
00DAF8: D2C0      adda.w  D0, A1
00DAFA: 1019      move.b  (A1)+, D0
00DAFC: 4880      ext.w   D0
00DAFE: 7200      moveq   #$0, D1
00DB00: 1204      move.b  D4, D1
00DB02: 6704      beq     $db08
00DB04: C1C1      muls.w  D1, D0
00DB06: E040      asr.w   #8, D0
00DB08: D440      add.w   D0, D2
00DB0A: 1019      move.b  (A1)+, D0
00DB0C: 4880      ext.w   D0
00DB0E: 3204      move.w  D4, D1
00DB10: E049      lsr.w   #8, D1
00DB12: 6704      beq     $db18
00DB14: C1C1      muls.w  D1, D0
00DB16: E040      asr.w   #8, D0
00DB18: D640      add.w   D0, D3
00DB1A: 4E75      rts
