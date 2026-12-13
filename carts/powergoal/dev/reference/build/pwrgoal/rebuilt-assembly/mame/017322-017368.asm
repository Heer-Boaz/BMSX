017322: 426A 00A4      clr.w   ($a4,A2)
017326: 3C1C           move.w  (A4)+, D6
017328: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
01732E: 302A 0088      move.w  ($88,A2), D0
017332: 6A06           bpl     $1733a
017334: 4440           neg.w   D0
017336: 3540 0004      move.w  D0, ($4,A2)
01733A: 6100 FBF4      bsr     $16f30
01733E: 3A2A 00A4      move.w  ($a4,A2), D5
017342: 4EBA 0024      jsr     ($24,PC) ; ($17368)
017346: 3F3C 0001      move.w  #$1, -(A7)
01734A: 4EB8 0974      jsr     $974.w
01734E: 544F           addq.w  #2, A7
017350: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
017356: 51CE FFD6      dbra    D6, $1732e
01735A: 506A 00A4      addq.w  #8, ($a4,A2)
01735E: 3C1C           move.w  (A4)+, D6
017360: 6ACC           bpl     $1732e
017362: 426A 0088      clr.w   ($88,A2)
017366: 4E75           rts
