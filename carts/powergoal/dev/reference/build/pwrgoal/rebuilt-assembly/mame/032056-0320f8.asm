032056: 357C 0006 0058 move.w  #$6, ($58,A2)
03205C: 357C 0003 005A move.w  #$3, ($5a,A2)
032062: 082A 0006 0001 btst    #$6, ($1,A2)
032068: 6700 0074      beq     $320de
03206C: 302A 005E      move.w  ($5e,A2), D0
032070: EA48           lsr.w   #5, D0
032072: 3200           move.w  D0, D1
032074: D040           add.w   D0, D0
032076: D041           add.w   D1, D0
032078: 41FB 0320 007E lea     ($7e,PC,D0.w*2), A0
03207E: 4CAA 0007 0006 movem.w ($6,A2), D0-D2
032084: D058           add.w   (A0)+, D0
032086: D258           add.w   (A0)+, D1
032088: D450           add.w   (A0), D2
03208A: 48AD 0007 3B4E movem.w D0-D2, ($3b4e,A5)
032090: 4A6A 008A      tst.w   ($8a,A2)
032094: 672A           beq     $320c0
032096: 302A 005C      move.w  ($5c,A2), D0
03209A: 4EB9 0003 03BA jsr     $303ba.l
0320A0: 082A 0004 0029 btst    #$4, ($29,A2)
0320A6: 670A           beq     $320b2
0320A8: 7240           moveq   #$40, D1
0320AA: 243C FFE6 0000 move.l  #$ffe60000, D2
0320B0: 6008           bra     $320ba
0320B2: 7242           moveq   #$42, D1
0320B4: 243C 000C 0000 move.l  #$c0000, D2
0320BA: 4EBA 0ED6      jsr     ($ed6,PC) ; ($32f92)
0320BE: 601E           bra     $320de
0320C0: 302A 005C      move.w  ($5c,A2), D0
0320C4: 082A 0005 0029 btst    #$5, ($29,A2)
0320CA: 6708           beq     $320d4
0320CC: 323C 0500      move.w  #$500, D1
0320D0: 7422           moveq   #$22, D2
0320D2: 6006           bra     $320da
0320D4: 323C 0900      move.w  #$900, D1
0320D8: 742A           moveq   #$2a, D2
0320DA: 4EBA 0E66      jsr     ($e66,PC) ; ($32f42)
0320DE: 536A 0058      subq.w  #1, ($58,A2)
0320E2: 6B44           bmi     $32128
0320E4: 4EBA FD8A      jsr     (-$276,PC) ; ($31e70)
0320E8: 4EBA 00E6      jsr     ($e6,PC) ; ($321d0)
0320EC: 3F3C 0001      move.w  #$1, -(A7)
0320F0: 4EB8 0974      jsr     $974.w
0320F4: 544F           addq.w  #2, A7
0320F6: 60E6           bra     $320de
