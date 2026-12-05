001A4E: 48E7 E0F0      movem.l D0-D2/A0-A3, -(A7)
001A52: 302F 0020      move.w  ($20,A7), D0
001A56: 43F9 00C0 0000 lea     $c00000.l, A1
001A5C: 3229 0480      move.w  ($480,A1), D1
001A60: E249           lsr.w   #1, D1
001A62: 206D E7C8      movea.l (-$1838,A5), A0
001A66: 2070 0400      movea.l (A0,D0.w*4), A0
001A6A: 7000           moveq   #$0, D0
001A6C: 1018           move.b  (A0)+, D0
001A6E: 303B 0216      move.w  ($16,PC,D0.w*2), D0
001A72: 4E71           nop
001A74: 4E71           nop
001A76: 4EBB 000E      jsr     ($e,PC,D0.w)
001A7A: D241           add.w   D1, D1
001A7C: 3341 0480      move.w  D1, ($480,A1)
001A80: 4CDF 0F07      movem.l (A7)+, D0-D2/A0-A3
001A84: 4E75           rts
