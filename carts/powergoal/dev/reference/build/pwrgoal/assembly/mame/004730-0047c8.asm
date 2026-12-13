004730: 7804           moveq   #$4, D4
004732: 4844           swap    D4
004734: 9880           sub.l   D0, D4
004736: ED8C           lsl.l   #6, D4
004738: 4844           swap    D4
00473A: 4A44           tst.w   D4
00473C: 6B16           bmi     $4754
00473E: 4A6D FC2A      tst.w   (-$3d6,A5)
004742: 6708           beq     $474c
004744: 0C6D 0050 FC2A cmpi.w  #$50, (-$3d6,A5)
00474A: 6D0C           blt     $4758
00474C: 1204           move.b  D4, D1
00474E: E14C           lsl.w   #8, D4
004750: 1801           move.b  D1, D4
004752: 4E75           rts
004754: 7800           moveq   #$0, D4
004756: 4E75           rts
004758: 48E7 3000      movem.l D2-D3, -(A7)
00475C: 7200           moveq   #$0, D1
00475E: 322D FC2A      move.w  (-$3d6,A5), D1
004762: 0C6D 0028 FC2A cmpi.w  #$28, (-$3d6,A5)
004768: 6C06           bge     $4770
00476A: 343C 0028      move.w  #$28, D2
00476E: 6004           bra     $4774
004770: 343C 0050      move.w  #$50, D2
004774: 9441           sub.w   D1, D2
004776: 7200           moveq   #$0, D1
004778: 1204           move.b  D4, D1
00477A: 0C6D 006F FC2C cmpi.w  #$6f, (-$3d4,A5)
004780: 6F14           ble     $4796
004782: 0C6D 009F FC2C cmpi.w  #$9f, (-$3d4,A5)
004788: 6F04           ble     $478e
00478A: E202           asr.b   #1, D2
00478C: 6008           bra     $4796
00478E: E202           asr.b   #1, D2
004790: 1602           move.b  D2, D3
004792: E203           asr.b   #1, D3
004794: D403           add.b   D3, D2
004796: D802           add.b   D2, D4
004798: E14C           lsl.w   #8, D4
00479A: 1801           move.b  D1, D4
00479C: 4CDF 000C      movem.l (A7)+, D2-D3
0047A0: 4E75           rts
0047A2: 302D FC2A      move.w  (-$3d6,A5), D0
0047A6: 3400           move.w  D0, D2
0047A8: 4EB8 57F0      jsr     $57f0.w
0047AC: 3E00           move.w  D0, D7
0047AE: 3B47 FC24      move.w  D7, (-$3dc,A5)
0047B2: 3002           move.w  D2, D0
0047B4: 4EB8 57FC      jsr     $57fc.w
0047B8: 3B40 FC26      move.w  D0, (-$3da,A5)
0047BC: C1ED FC2E      muls.w  (-$3d2,A5), D0
0047C0: 2C00           move.l  D0, D6
0047C2: DC86           add.l   D6, D6
0047C4: 2B46 FC20      move.l  D6, (-$3e0,A5)
