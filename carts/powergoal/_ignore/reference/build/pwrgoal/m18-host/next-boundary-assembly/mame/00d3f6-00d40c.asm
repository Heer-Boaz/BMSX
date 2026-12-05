00D3F6: 3F3C 0001 move.w  #$1, -(A7)
00D3FA: 4EB8 0974 jsr     $974.w
00D3FE: 544F      addq.w  #2, A7
00D400: 4A10      tst.b   (A0)
00D402: 6BF2      bmi     $d3f6
00D404: 4A68 000A tst.w   ($a,A0)
00D408: 6EEC      bgt     $d3f6
00D40A: 4E75      rts
