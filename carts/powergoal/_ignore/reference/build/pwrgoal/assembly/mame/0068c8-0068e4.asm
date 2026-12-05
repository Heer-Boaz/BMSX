0068C8: 48E7 80C0 movem.l D0/A0-A1, -(A7)
0068CC: 41ED 0118 lea     ($118,A5), A0
0068D0: 43E8 0004 lea     ($4,A0), A1
0068D4: 701E      moveq   #$1e, D0
0068D6: 2320      move.l  -(A0), -(A1)
0068D8: 51C8 FFFC dbra    D0, $68d6
0068DC: 208A      move.l  A2, (A0)
0068DE: 4CDF 0301 movem.l (A7)+, D0/A0-A1
0068E2: 4E75      rts
