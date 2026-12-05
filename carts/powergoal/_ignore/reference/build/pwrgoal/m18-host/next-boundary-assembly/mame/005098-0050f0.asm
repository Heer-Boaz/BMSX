005098: 3B7C 0009 FC92 move.w  #$9, (-$36e,A5)
00509E: 48E7 0330      movem.l D6-D7/A2-A3, -(A7)
0050A2: 3E00           move.w  D0, D7
0050A4: 6194           bsr     $503a
0050A6: 7C00           moveq   #$0, D6
0050A8: 47ED FC66      lea     (-$39a,A5), A3
0050AC: 45D1           lea     (A1), A2
0050AE: 6002           bra     $50b2
0050B0: 43D2           lea     (A2), A1
0050B2: 41D2           lea     (A2), A0
0050B4: 70FF           moveq   #-$1, D0
0050B6: 322D FC92      move.w  (-$36e,A5), D1
0050BA: 4A51           tst.w   (A1)
0050BC: 6F0C           ble     $50ca
0050BE: B069 0086      cmp.w   ($86,A1), D0
0050C2: 6306           bls     $50ca
0050C4: 41D1           lea     (A1), A0
0050C6: 3029 0086      move.w  ($86,A1), D0
0050CA: 43E9 0100      lea     ($100,A1), A1
0050CE: 51C9 FFEA      dbra    D1, $50ba
0050D2: 4A50           tst.w   (A0)
0050D4: 6F04           ble     $50da
0050D6: 26C8           move.l  A0, (A3)+
0050D8: 5206           addq.b  #1, D6
0050DA: 72FF           moveq   #-$1, D1
0050DC: 3141 0086      move.w  D1, ($86,A0)
0050E0: 51CF FFCE      dbra    D7, $50b0
0050E4: 3006           move.w  D6, D0
0050E6: 3B40 FC92      move.w  D0, (-$36e,A5)
0050EA: 4CDF 0CC0      movem.l (A7)+, D6-D7/A2-A3
0050EE: 4E75           rts
