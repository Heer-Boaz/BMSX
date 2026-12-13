001818: 48E7 F8E0      movem.l D0-D4/A0-A2, -(A7)
00181C: 43F9 00C0 0000 lea     $c00000.l, A1
001822: 3229 0480      move.w  ($480,A1), D1
001826: E249           lsr.w   #1, D1
001828: 343C 0001      move.w  #$1, D2
00182C: 383C 0002      move.w  #$2, D4
001830: 6044           bra     $1876
001832: 7601           moveq   #$1, D3
001834: 3002           move.w  D2, D0
001836: 0440 0001      subi.w  #$1, D0
00183A: E740           asl.w   #3, D0
00183C: D003           add.b   D3, D0
00183E: 45F5 0320 7C0E lea     ($7c0e,A5,D0.w*2), A2
001844: 4A52           tst.w   (A2)
001846: 6724           beq     $186c
001848: 6B22           bmi     $186c
00184A: 5352           subq.w  #1, (A2)
00184C: 661E           bne     $186c
00184E: 45F5 0120 7BFF lea     ($7bff,A5,D0.w), A2
001854: 1012           move.b  (A2), D0
001856: 6714           beq     $186c
001858: 4212           clr.b   (A2)
00185A: 45ED E850      lea     (-$17b0,A5), A2
00185E: 34FC 058F      move.w  #$58f, (A2)+
001862: 14C2           move.b  D2, (A2)+
001864: 14C3           move.b  D3, (A2)+
001866: 14C0           move.b  D0, (A2)+
001868: 6100 FF6E      bsr     $17d8
00186C: 5243           addq.w  #1, D3
00186E: 0C43 0008      cmpi.w  #$8, D3
001872: 63C0           bls     $1834
001874: 5242           addq.w  #1, D2
001876: 51CC FFBA      dbra    D4, $1832
00187A: D241           add.w   D1, D1
00187C: 3341 0480      move.w  D1, ($480,A1)
001880: 4CDF 071F      movem.l (A7)+, D0-D4/A0-A2
001884: 4E75           rts
001886: 4A2D 8110      tst.b   (-$7ef0,A5)
00188A: 660E           bne     $189a
00188C: 4A2D 011D      tst.b   ($11d,A5)
001890: 6B0A           bmi     $189c
001892: 082D 0006 F7AA btst    #$6, (-$856,A5)
001898: 6602           bne     $189c
00189A: 4E75           rts
00189C: 4A2D E7CC      tst.b   (-$1834,A5)
0018A0: 66F8           bne     $189a
0018A2: 48E7 E0E0      movem.l D0-D2/A0-A2, -(A7)
0018A6: 302F 001C      move.w  ($1c,A7), D0
0018AA: 6B34           bmi     $18e0
0018AC: 3439 000E C25A move.w  $ec25a.l, D2
0018B2: B042           cmp.w   D2, D0
0018B4: 6E2A           bgt     $18e0
0018B6: 43F9 00C0 0000 lea     $c00000.l, A1
0018BC: 3229 0480      move.w  ($480,A1), D1
0018C0: E249           lsr.w   #1, D1
0018C2: 206D E7C8      movea.l (-$1838,A5), A0
0018C6: 2070 0400      movea.l (A0,D0.w*4), A0
0018CA: 7000           moveq   #$0, D0
0018CC: 1018           move.b  (A0)+, D0
0018CE: 303B 0216      move.w  ($16,PC,D0.w*2), D0
0018D2: 4E71           nop
0018D4: 4E71           nop
0018D6: 4EBB 000E      jsr     ($e,PC,D0.w)
0018DA: D241           add.w   D1, D1
0018DC: 3341 0480      move.w  D1, ($480,A1)
0018E0: 4CDF 0707      movem.l (A7)+, D0-D2/A0-A2
0018E4: 4E75           rts
