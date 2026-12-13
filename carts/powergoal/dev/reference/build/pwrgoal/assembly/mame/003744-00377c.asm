003744: 43D0      lea     (A0), A1
003746: 3002      move.w  D2, D0
003748: 4290      clr.l   (A0)
00374A: 5948      subq.w  #4, A0
00374C: 51CA FFFA dbra    D2, $3748
003750: 43E9 FF80 lea     (-$80,A1), A1
003754: 2049      movea.l A1, A0
003756: 3400      move.w  D0, D2
003758: 51CB FFEE dbra    D3, $3748
00375C: 4E75      rts
00375E: 43D0      lea     (A0), A1
003760: 3202      move.w  D2, D1
003762: 2190 0000 move.l  (A0), (A0,D0.w)
003766: 4290      clr.l   (A0)
003768: 5948      subq.w  #4, A0
00376A: 51CA FFF6 dbra    D2, $3762
00376E: 43E9 FF80 lea     (-$80,A1), A1
003772: 2049      movea.l A1, A0
003774: 3401      move.w  D1, D2
003776: 51CB FFEA dbra    D3, $3762
00377A: 4E75      rts
