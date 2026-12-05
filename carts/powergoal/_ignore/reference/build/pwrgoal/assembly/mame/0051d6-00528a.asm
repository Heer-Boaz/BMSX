0051D6: 0828 0005 0001 btst    #$5, ($1,A0)
0051DC: 6638           bne     $5216
0051DE: 3009           move.w  A1, D0
0051E0: 6B10           bmi     $51f2
0051E2: 322A 005E      move.w  ($5e,A2), D1
0051E6: 3141 005C      move.w  D1, ($5c,A0)
0051EA: 0601 0080      addi.b  #-$80, D1
0051EE: 3141 005E      move.w  D1, ($5e,A0)
0051F2: 0050 C000      ori.w   #$c000, (A0)
0051F6: 3228 003C      move.w  ($3c,A0), D1
0051FA: 0240 7FFF      andi.w  #$7fff, D0
0051FE: 01C1           bset    D0, D1
005200: 3141 003C      move.w  D1, ($3c,A0)
005204: 214A 0082      move.l  A2, ($82,A0)
005208: 3F28 0022      move.w  ($22,A0), -(A7)
00520C: 4EB8 0B8A      jsr     $b8a.w
005210: 544F           addq.w  #2, A7
005212: 70FF           moveq   #-$1, D0
005214: 4E75           rts
005216: 7000           moveq   #$0, D0
005218: 4E75           rts
00521A: 4A6A 0078      tst.w   ($78,A2)
00521E: 6B2C           bmi     $524c
005220: 3041           movea.w D1, A0
005222: 302A 007E      move.w  ($7e,A2), D0
005226: 906A 005E      sub.w   ($5e,A2), D0
00522A: 322A 0080      move.w  ($80,A2), D1
00522E: 4EB8 2062      jsr     $2062.w
005232: 9048           sub.w   A0, D0
005234: D042           add.w   D2, D0
005236: D442           add.w   D2, D2
005238: B042           cmp.w   D2, D0
00523A: 6210           bhi     $524c
00523C: D243           add.w   D3, D1
00523E: D643           add.w   D3, D3
005240: B243           cmp.w   D3, D1
005242: 6208           bhi     $524c
005244: 206A 007A      movea.l ($7a,A2), A0
005248: 70FF           moveq   #-$1, D0
00524A: 4E75           rts
00524C: 7000           moveq   #$0, D0
00524E: 4E75           rts
005250: 302D 3B52      move.w  ($3b52,A5), D0
005254: 906A 000A      sub.w   ($a,A2), D0
005258: 6B2C           bmi     $5286
00525A: B044           cmp.w   D4, D0
00525C: 6228           bhi     $5286
00525E: 3041           movea.w D1, A0
005260: 302A 0070      move.w  ($70,A2), D0
005264: 906A 005E      sub.w   ($5e,A2), D0
005268: 322A 0072      move.w  ($72,A2), D1
00526C: 4EB8 2062      jsr     $2062.w
005270: 9048           sub.w   A0, D0
005272: D042           add.w   D2, D0
005274: D442           add.w   D2, D2
005276: B042           cmp.w   D2, D0
005278: 620C           bhi     $5286
00527A: D243           add.w   D3, D1
00527C: D643           add.w   D3, D3
00527E: B243           cmp.w   D3, D1
005280: 6204           bhi     $5286
005282: 70FF           moveq   #-$1, D0
005284: 4E75           rts
005286: 7000           moveq   #$0, D0
005288: 4E75           rts
