005D5E: 4880           ext.w   D0
005D60: 0400 0020      subi.b  #$20, D0
005D64: 103B 00B8      move.b  (-$48,PC,D0.w), D0
005D68: 6B0C           bmi     $5d76
005D6A: 227B 0520 FF12 movea.l (-$ee,PC,D0.w*4), A1
005D70: 3001           move.w  D1, D0
005D72: 4EF8 3664      jmp     $3664.w
005D76: 4290           clr.l   (A0)
005D78: 42A8 FF80      clr.l   (-$80,A0)
005D7C: 42A8 FF00      clr.l   (-$100,A0)
005D80: 4E75           rts
