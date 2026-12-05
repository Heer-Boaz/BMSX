0034A8: 3013      move.w  (A3), D0
0034AA: 3200      move.w  D0, D1
0034AC: E648      lsr.w   #3, D0
0034AE: E249      lsr.w   #1, D1
0034B0: 0240 001E andi.w  #$1e, D0
0034B4: 0241 0001 andi.w  #$1, D1
0034B8: 8041      or.w    D1, D0
0034BA: 123B 003C move.b  ($3c,PC,D0.w), D1
0034BE: E099      ror.l   #8, D1
0034C0: 3013      move.w  (A3), D0
0034C2: 3200      move.w  D0, D1
0034C4: EE48      lsr.w   #7, D0
0034C6: E449      lsr.w   #2, D1
0034C8: 0240 001E andi.w  #$1e, D0
0034CC: 0241 0001 andi.w  #$1, D1
0034D0: 8041      or.w    D1, D0
0034D2: 123B 0024 move.b  ($24,PC,D0.w), D1
0034D6: E099      ror.l   #8, D1
0034D8: 301B      move.w  (A3)+, D0
0034DA: 3200      move.w  D0, D1
0034DC: EB58      rol.w   #5, D0
0034DE: E649      lsr.w   #3, D1
0034E0: 0240 001E andi.w  #$1e, D0
0034E4: 0241 0001 andi.w  #$1, D1
0034E8: 8041      or.w    D1, D0
0034EA: 123B 000C move.b  ($c,PC,D0.w), D1
0034EE: 4841      swap    D1
0034F0: 28C1      move.l  D1, (A4)+
0034F2: 51CB FFB4 dbra    D3, $34a8
0034F6: 4E75      rts
