0057F0: 0240 00FF      andi.w  #$ff, D0
0057F4: 303B 0320 FDFA move.w  (-$206,PC,D0.w*2), D0
0057FA: 4E75           rts
0057FC: 0240 00FF      andi.w  #$ff, D0
005800: 4640           not.w   D0
005802: 303B 02EC      move.w  (-$14,PC,D0.w*2), D0
005806: 4E75           rts
