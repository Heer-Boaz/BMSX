001F98: 3F07      move.w  D7, -(A7)
001F9A: 4247      clr.w   D7
001F9C: 5340      subq.w  #1, D0
001F9E: 5341      subq.w  #1, D1
001FA0: 2F08      move.l  A0, -(A7)
001FA2: 3F00      move.w  D0, -(A7)
001FA4: 3107      move.w  D7, -(A0)
001FA6: 51C8 FFFC dbra    D0, $1fa4
001FAA: 301F      move.w  (A7)+, D0
001FAC: 205F      movea.l (A7)+, A0
001FAE: 41E8 FF80 lea     (-$80,A0), A0
001FB2: 51C9 FFEC dbra    D1, $1fa0
001FB6: 3E1F      move.w  (A7)+, D7
001FB8: 4E75      rts
