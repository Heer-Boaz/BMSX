0017B0: 48E7 FFFE           movem.l D0-D7/A0-A6, -(A7)
0017B4: 41F9 00C0 0000      lea     $c00000.l, A0
0017BA: 303C 01FF           move.w  #$1ff, D0
0017BE: 7200                moveq   #$0, D1
0017C0: 20C1                move.l  D1, (A0)+
0017C2: 51C8 FFFC           dbra    D0, $17c0
0017C6: 2B7C 000E BF16 E7C8 move.l  #$ebf16, (-$1838,A5)
0017CE: 422D E7CC           clr.b   (-$1834,A5)
0017D2: 4CDF 7FFF           movem.l (A7)+, D0-D7/A0-A6
0017D6: 4E75                rts
0017D8: 45ED E850           lea     (-$17b0,A5), A2
0017DC: 7000                moveq   #$0, D0
0017DE: 101A                move.b  (A2)+, D0
0017E0: 1380 1000           move.b  D0, (A1,D1.w)
0017E4: 5340                subq.w  #1, D0
0017E6: 6004                bra     $17ec
0017E8: 139A 1000           move.b  (A2)+, (A1,D1.w)
0017EC: 5241                addq.w  #1, D1
0017EE: 0241 03FF           andi.w  #$3ff, D1
0017F2: 51C8 FFF4           dbra    D0, $17e8
0017F6: 4E75                rts
