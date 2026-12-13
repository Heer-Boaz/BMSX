0074C4: 3F3C 0094      move.w  #$94, -(A7)
0074C8: 4EB8 1886      jsr     $1886.w
0074CC: 548F           addq.l  #2, A7
0074CE: 47FA FF6E      lea     (-$92,PC) ; ($743e), A3
0074D2: 3E1B           move.w  (A3)+, D7
0074D4: 5347           subq.w  #1, D7
0074D6: 6E06           bgt     $74de
0074D8: 544B           addq.w  #2, A3
0074DA: 3E1B           move.w  (A3)+, D7
0074DC: 6734           beq     $7512
0074DE: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
0074E4: 4EB8 4580      jsr     $4580.w
0074E8: 4EB8 4730      jsr     $4730.w
0074EC: 7000           moveq   #$0, D0
0074EE: 302D FC48      move.w  (-$3b8,A5), D0
0074F2: 303B 0320 FF44 move.w  (-$bc,PC,D0.w*2), D0
0074F8: D053           add.w   (A3), D0
0074FA: 4EBA 06DA      jsr     ($6da,PC) ; ($7bd6)
0074FE: 0640 000F      addi.w  #$f, D0
007502: 4EBA 06D2      jsr     ($6d2,PC) ; ($7bd6)
007506: 3F3C 0001      move.w  #$1, -(A7)
00750A: 4EB8 0974      jsr     $974.w
00750E: 544F           addq.w  #2, A7
007510: 60C2           bra     $74d4
007512: 303C 00C0      move.w  #$c0, D0
007516: 3540 002C      move.w  D0, ($2c,A2)
00751A: 7A12           moveq   #$12, D5
00751C: 6000 FDFA      bra     $7318
