0037E6: D040                add.w   D0, D0
0037E8: 43F0 01B0 0044 0000 lea     ($440000,D0.w), A1
0037F0: E949                lsl.w   #4, D1
0037F2: 0641 000F           addi.w  #$f, D1
0037F6: 3001                move.w  D1, D0
0037F8: 4EB8 363E           jsr     $363e.w
0037FC: 670C                beq     $380a
0037FE: 3F3C 0001           move.w  #$1, -(A7)
003802: 4EB8 0974           jsr     $974.w
003806: 544F                addq.w  #2, A7
003808: 60EE                bra     $37f8
00380A: 4A5F                tst.w   (A7)+
00380C: 6A0E                bpl     $381c
00380E: 3F3C 0001           move.w  #$1, -(A7)
003812: 4EB8 0974           jsr     $974.w
003816: 544F                addq.w  #2, A7
003818: 4A10                tst.b   (A0)
00381A: 6EF2                bgt     $380e
00381C: 4E75                rts
00381E: 3F00                move.w  D0, -(A7)
003820: 0240 01FF           andi.w  #$1ff, D0
003824: 0241 01FF           andi.w  #$1ff, D1
003828: 48E7 C080           movem.l D0-D1/A0, -(A7)
00382C: 4EBA 00AE           jsr     ($ae,PC) ; ($38dc)
003830: 4CDF 0103           movem.l (A7)+, D0-D1/A0
003834: ED48                lsl.w   #6, D0
003836: 60B0                bra     $37e8
