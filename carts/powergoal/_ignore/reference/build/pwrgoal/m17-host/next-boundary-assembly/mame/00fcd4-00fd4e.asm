00FCD4: 3E1B           move.w  (A3)+, D7
00FCD6: 5347           subq.w  #1, D7
00FCD8: 6E0A           bgt     $fce4
00FCDA: 544B           addq.w  #2, A3
00FCDC: 3E1B           move.w  (A3)+, D7
00FCDE: 6734           beq     $fd14
00FCE0: 6A02           bpl     $fce4
00FCE2: 4E94           jsr     (A4)
00FCE4: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
00FCEA: 4EB8 4580      jsr     $4580.w
00FCEE: 4EB8 4730      jsr     $4730.w
00FCF2: 2005           move.l  D5, D0
00FCF4: 302D FC48      move.w  (-$3b8,A5), D0
00FCF8: 3035 0325 0782 move.w  ([$782,A5],D0.w*2), D0
00FCFE: 4E71           nop
00FD00: D053           add.w   (A3), D0
00FD02: D045           add.w   D5, D0
00FD04: 4EB8 31A0      jsr     $31a0.w
00FD08: 3F3C 0001      move.w  #$1, -(A7)
00FD0C: 4EB8 0974      jsr     $974.w
00FD10: 544F           addq.w  #2, A7
00FD12: 60C2           bra     $fcd6
00FD14: 6000 F8DA      bra     $f5f0
00FD18: 584F           addq.w  #4, A7
00FD1A: 536D 0778      subq.w  #1, ($778,A5)
00FD1E: 6E1A           bgt     $fd3a
00FD20: 5CAD 0782      addq.l  #6, ($782,A5)
00FD24: 47FA FF60      lea     (-$a0,PC) ; ($fc86), A3
00FD28: 49FA 0016      lea     ($16,PC) ; ($fd40), A4
00FD2C: 4A2A 005D      tst.b   ($5d,A2)
00FD30: 6A04           bpl     $fd36
00FD32: 3A3C 0004      move.w  #$4, D5
00FD36: 6000 FF9C      bra     $fcd4
00FD3A: D6C7           adda.w  D7, A3
00FD3C: 6000 FF96      bra     $fcd4
00FD40: 4887           ext.w   D7
00FD42: 3F3C 0089      move.w  #$89, -(A7)
00FD46: 4EB8 1886      jsr     $1886.w
00FD4A: 548F           addq.l  #2, A7
00FD4C: 4E75           rts
