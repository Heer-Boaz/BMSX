02C6FE: 4A6D 0126      tst.w   ($126,A5)
02C702: 6664           bne     $2c768
02C704: 48E7 3000      movem.l D2-D3, -(A7)
02C708: 3028 0002      move.w  ($2,A0), D0
02C70C: 0C40 0063      cmpi.w  #$63, D0
02C710: 6302           bls     $2c714
02C712: 7063           moveq   #$63, D0
02C714: 43FB 0320 034A lea     ($34a,PC,D0.w*2), A1
02C71A: 7200           moveq   #$0, D1
02C71C: 7400           moveq   #$0, D2
02C71E: 1219           move.b  (A1)+, D1
02C720: 1411           move.b  (A1), D2
02C722: 4A28 0017      tst.b   ($17,A0)
02C726: 660C           bne     $2c734
02C728: 263C 0061 1734 move.l  #$611734, D3
02C72E: 4A01           tst.b   D1
02C730: 671C           beq     $2c74e
02C732: 600A           bra     $2c73e
02C734: 263C 0061 1718 move.l  #$611718, D3
02C73A: 4A01           tst.b   D1
02C73C: 6716           beq     $2c754
02C73E: 2043           movea.l D3, A0
02C740: 227B 1520 02F6 movea.l ($2f6,PC,D1.w*4), A1
02C746: 303C C56C      move.w  #$c56c, D0
02C74A: 4EB8 3664      jsr     $3664.w
02C74E: 0483 0000 0004 subi.l  #$4, D3
02C754: 2043           movea.l D3, A0
02C756: 227B 2520 02E0 movea.l ($2e0,PC,D2.w*4), A1
02C75C: 303C C56C      move.w  #$c56c, D0
02C760: 4EB8 3664      jsr     $3664.w
02C764: 4CDF 000C      movem.l (A7)+, D2-D3
02C768: 4E75           rts
