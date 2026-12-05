008498: 45F9 0061 1000 lea     $611000.l, A2
00849E: 342D 39CA      move.w  ($39ca,A5), D2
0084A2: 362D 3A4A      move.w  ($3a4a,A5), D3
0084A6: 182E 0032      move.b  ($32,A6), D4
0084AA: 7A00           moveq   #$0, D5
0084AC: 3D7C 0001 0030 move.w  #$1, ($30,A6)
0084B2: 0C42 000A      cmpi.w  #$a, D2
0084B6: 5CC0           sge     D0
0084B8: 6D02           blt     $84bc
0084BA: 7A10           moveq   #$10, D5
0084BC: 4845           swap    D5
0084BE: 0C43 000A      cmpi.w  #$a, D3
0084C2: 5CC1           sge     D1
0084C4: 6D04           blt     $84ca
0084C6: 3A3C 0010      move.w  #$10, D5
0084CA: 4845           swap    D5
0084CC: B300           eor.b   D1, D0
0084CE: 6604           bne     $84d4
0084D0: D201           add.b   D1, D1
0084D2: D001           add.b   D1, D0
0084D4: 4400           neg.b   D0
0084D6: 4880           ext.w   D0
0084D8: 203B 04B2      move.l  (-$4e,PC,D0.w*4), D0
0084DC: 3C3C 0010      move.w  #$10, D6
0084E0: 4A04           tst.b   D4
0084E2: 6A0A           bpl     $84ee
0084E4: 4840           swap    D0
0084E6: C543           exg     D2, D3
0084E8: 4845           swap    D5
0084EA: 4446           neg.w   D6
0084EC: D045           add.w   D5, D0
0084EE: D4C0           adda.w  D0, A2
0084F0: 41D2           lea     (A2), A0
0084F2: 3002           move.w  D2, D0
0084F4: 323C C600      move.w  #$c600, D1
0084F8: D26D 0166      add.w   ($166,A5), D1
0084FC: 4EB8 5DAA      jsr     $5daa.w
008500: 94C6           suba.w  D6, A2
008502: 4A04           tst.b   D4
008504: 6B02           bmi     $8508
008506: 94C5           suba.w  D5, A2
008508: 3E3C 000B      move.w  #$b, D7
00850C: 4EBA 010C      jsr     ($10c,PC) ; ($861a)
008510: 3F3C 0001      move.w  #$1, -(A7)
008514: 4EB8 0974      jsr     $974.w
008518: 544F           addq.w  #2, A7
00851A: 51CF FFF0      dbra    D7, $850c
00851E: 4845           swap    D5
008520: 41D2           lea     (A2), A0
008522: 70FF           moveq   #-$1, D0
008524: 323C C600      move.w  #$c600, D1
008528: D26D 0166      add.w   ($166,A5), D1
00852C: 4EB8 5DAA      jsr     $5daa.w
008530: 94C6           suba.w  D6, A2
008532: 4A04           tst.b   D4
008534: 6A02           bpl     $8538
008536: D4C5           adda.w  D5, A2
008538: 3E3C 0007      move.w  #$7, D7
00853C: 4EBA 00DC      jsr     ($dc,PC) ; ($861a)
008540: 3F3C 0001      move.w  #$1, -(A7)
008544: 4EB8 0974      jsr     $974.w
008548: 544F           addq.w  #2, A7
00854A: 51CF FFF0      dbra    D7, $853c
00854E: 41D2           lea     (A2), A0
008550: 3003           move.w  D3, D0
008552: 323C C600      move.w  #$c600, D1
008556: D26D 0166      add.w   ($166,A5), D1
00855A: 4EB8 5DAA      jsr     $5daa.w
00855E: 3E3C 0015      move.w  #$15, D7
008562: 4EBA 00B6      jsr     ($b6,PC) ; ($861a)
008566: 3F3C 0001      move.w  #$1, -(A7)
00856A: 4EB8 0974      jsr     $974.w
00856E: 544F           addq.w  #2, A7
008570: 51CF FFF0      dbra    D7, $8562
008574: 6000 FEC6      bra     $843c
008578: 47D6           lea     (A6), A3
00857A: 49EE 0010      lea     ($10,A6), A4
00857E: 323C C600      move.w  #$c600, D1
008582: D26D 0166      add.w   ($166,A5), D1
008586: 3C2E 0030      move.w  ($30,A6), D6
00858A: 48C6           ext.l   D6
00858C: 1A2E 0032      move.b  ($32,A6), D5
008590: 49C5           extb.l  D5; (2+)
008592: 2805           move.l  D5, D4
008594: D844           add.w   D4, D4
008596: D844           add.w   D4, D4
008598: 2053           movea.l (A3), A0
00859A: 2254           movea.l (A4), A1
00859C: 1011           move.b  (A1), D0
00859E: 6742           beq     $85e2
0085A0: 4880           ext.w   D0
0085A2: DB94           add.l   D5, (A4)
0085A4: 0C00 0020      cmpi.b  #$20, D0
0085A8: 6706           beq     $85b0
0085AA: 0C00 0049      cmpi.b  #$49, D0
0085AE: 662C           bne     $85dc
0085B0: 4A44           tst.w   D4
0085B2: 6A02           bpl     $85b6
0085B4: D0C4           adda.w  D4, A0
0085B6: 4EB8 5D5E      jsr     $5d5e.w
0085BA: 9993           sub.l   D4, (A3)
0085BC: 2053           movea.l (A3), A0
0085BE: 2254           movea.l (A4), A1
0085C0: 1011           move.b  (A1), D0
0085C2: 671E           beq     $85e2
0085C4: 4880           ext.w   D0
0085C6: DB94           add.l   D5, (A4)
0085C8: 0C00 0020      cmpi.b  #$20, D0
0085CC: 6706           beq     $85d4
0085CE: 0C00 0049      cmpi.b  #$49, D0
0085D2: 6608           bne     $85dc
0085D4: 4A44           tst.w   D4
0085D6: 6A06           bpl     $85de
0085D8: D0C4           adda.w  D4, A0
0085DA: 6002           bra     $85de
0085DC: 9993           sub.l   D4, (A3)
0085DE: 4EB8 5D5E      jsr     $5d5e.w
0085E2: 999B           sub.l   D4, (A3)+
0085E4: 584C           addq.w  #4, A4
0085E6: 51CE FFB0      dbra    D6, $8598
0085EA: 4E75           rts
0085EC: 41D2           lea     (A2), A0
0085EE: 303C 007C      move.w  #$7c, D0
0085F2: 322E 0030      move.w  ($30,A6), D1
0085F6: 4290           clr.l   (A0)
0085F8: 42A0           clr.l   -(A0)
0085FA: 90C0           suba.w  D0, A0
0085FC: 4290           clr.l   (A0)
0085FE: 42A0           clr.l   -(A0)
008600: 90C0           suba.w  D0, A0
008602: 4290           clr.l   (A0)
008604: 42A0           clr.l   -(A0)
008606: 90C0           suba.w  D0, A0
008608: 51C9 FFEC      dbra    D1, $85f6
00860C: 4A2E 0032      tst.b   ($32,A6)
008610: 6B04           bmi     $8616
008612: 514A           subq.w  #8, A2
008614: 6002           bra     $8618
008616: 504A           addq.w  #8, A2
008618: 4E75           rts
00861A: 226E 0024      movea.l ($24,A6), A1
00861E: 302E 002C      move.w  ($2c,A6), D0
008622: D06E 002A      add.w   ($2a,A6), D0
008626: 3D40 002C      move.w  D0, ($2c,A6)
00862A: 0A40 003F      eori.w  #$3f, D0
00862E: 3200           move.w  D0, D1
008630: 4840           swap    D0
008632: 3001           move.w  D1, D0
008634: 322E 0028      move.w  ($28,A6), D1
008638: 4EB8 35F0      jsr     $35f0.w
00863C: 6602           bne     $8640
00863E: 4E75           rts
