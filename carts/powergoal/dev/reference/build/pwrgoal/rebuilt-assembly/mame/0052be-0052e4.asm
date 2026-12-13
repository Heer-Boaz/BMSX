0052BE: 41ED FC96      lea     (-$36a,A5), A0
0052C2: 720F           moveq   #$f, D1
0052C4: 4A90           tst.l   (A0)
0052C6: 41E8 0020      lea     ($20,A0), A0
0052CA: 57C9 FFF8      dbeq    D1, $52c4
0052CE: 6612           bne     $52e2
0052D0: 41E8 FFE0      lea     (-$20,A0), A0
0052D4: 20BB 0520 000E move.l  ($e,PC,D0.w*4), (A0)
0052DA: 48A8 001C 0004 movem.w D2-D4, ($4,A0)
0052E0: 7200           moveq   #$0, D1
0052E2: 4E75           rts
