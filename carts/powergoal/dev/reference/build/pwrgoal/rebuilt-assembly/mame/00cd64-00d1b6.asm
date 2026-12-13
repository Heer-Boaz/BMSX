00CD64: 487A 0000                pea     ($0,PC) ; ($cd66)
00CD68: 43ED 06F2                lea     ($6f2,A5), A1
00CD6C: 322D 06F0                move.w  ($6f0,A5), D1
00CD70: 6A12                     bpl     $cd84
00CD72: 4EF8 0B18                jmp     $b18.w
00CD76: 487A 0000                pea     ($0,PC) ; ($cd78)
00CD7A: 43ED 0736                lea     ($736,A5), A1
00CD7E: 322D 0734                move.w  ($734,A5), D1
00CD82: 6BEE                     bmi     $cd72
00CD84: 3401                     move.w  D1, D2
00CD86: 2059                     movea.l (A1)+, A0
00CD88: 3019                     move.w  (A1)+, D0
00CD8A: 6728                     beq     $cdb4
00CD8C: 4A50                     tst.w   (A0)
00CD8E: 6F24                     ble     $cdb4
00CD90: 4A68 000A                tst.w   ($a,A0)
00CD94: 661E                     bne     $cdb4
00CD96: 08E8 0000 003D           bset    #$0, ($3d,A0)
00CD9C: 3140 003E                move.w  D0, ($3e,A0)
00CDA0: 3F28 0022                move.w  ($22,A0), -(A7)
00CDA4: 4EB8 0B8A                jsr     $b8a.w
00CDA8: 544F                     addq.w  #2, A7
00CDAA: 6508                     bcs     $cdb4
00CDAC: 5342                     subq.w  #1, D2
00CDAE: 6FFF FFFF 3D68           ble     $b18; (2+)
00CDB4: 51C9 FFD0                dbra    D1, $cd86
00CDB8: 3F3C 0001                move.w  #$1, -(A7)
00CDBC: 4EB8 0974                jsr     $974.w
00CDC0: 544F                     addq.w  #2, A7
00CDC2: 4E75                     rts
00CDC4: 51ED 06EC                sf      ($6ec,A5)
00CDC8: 7200                     moveq   #$0, D1
00CDCA: 302A 002C                move.w  ($2c,A2), D0
00CDCE: 0C40 0003                cmpi.w  #$3, D0
00CDD2: 6604                     bne     $cdd8
00CDD4: 7201                     moveq   #$1, D1
00CDD6: 6012                     bra     $cdea
00CDD8: 0C40 0006                cmpi.w  #$6, D0
00CDDC: 6604                     bne     $cde2
00CDDE: 7202                     moveq   #$2, D1
00CDE0: 6008                     bra     $cdea
00CDE2: 0C40 0009                cmpi.w  #$9, D0
00CDE6: 6602                     bne     $cdea
00CDE8: 7203                     moveq   #$3, D1
00CDEA: 1B41 06EC                move.b  D1, ($6ec,A5)
00CDEE: 4E75                     rts
00CDF0: 3F3C 0003                move.w  #$3, -(A7)
00CDF4: 4EB8 1886                jsr     $1886.w
00CDF8: 548F                     addq.l  #2, A7
00CDFA: 3F3C 0087                move.w  #$87, -(A7)
00CDFE: 4EB8 1886                jsr     $1886.w
00CE02: 548F                     addq.l  #2, A7
00CE04: 51ED 033B                sf      ($33b,A5)
00CE08: 51ED 0151                sf      ($151,A5)
00CE0C: 50ED 015E                st      ($15e,A5)
00CE10: 50ED 015D                st      ($15d,A5)
00CE14: 08ED 0003 3B48           bset    #$3, ($3b48,A5)
00CE1A: 246D 1B8A                movea.l ($1b8a,A5), A2
00CE1E: 4EB9 0002 B288           jsr     $2b288.l
00CE24: 246D 0144                movea.l ($144,A5), A2
00CE28: 266D 0140                movea.l ($140,A5), A3
00CE2C: 204A                     movea.l A2, A0
00CE2E: 4EBA 05D0                jsr     ($5d0,PC) ; ($d400)
00CE32: 2B4A 012A                move.l  A2, ($12a,A5)
00CE36: 08ED 0007 013E           bset    #$7, ($13e,A5)
00CE3C: 4EB8 6E68                jsr     $6e68.w
00CE40: 526A 0030                addq.w  #1, ($30,A2)
00CE44: 5272 0162 0066 0006      addq.w  #1, ([$66,A2],$6)
00CE4C: 200B                     move.l  A3, D0
00CE4E: 6B04                     bmi     $ce54
00CE50: 526B 0016                addq.w  #1, ($16,A3)
00CE54: 526D 06DC                addq.w  #1, ($6dc,A5)
00CE58: 4EB9 0000 8276           jsr     $8276.l
00CE5E: 08ED 0004 3AC8           bset    #$4, ($3ac8,A5)
00CE64: 3F3C 0024                move.w  #$24, -(A7)
00CE68: 4EB8 0B8A                jsr     $b8a.w
00CE6C: 544F                     addq.w  #2, A7
00CE6E: 08EA 0000 003D           bset    #$0, ($3d,A2)
00CE74: 357C 0001 003E           move.w  #$1, ($3e,A2)
00CE7A: 3F2A 0022                move.w  ($22,A2), -(A7)
00CE7E: 4EB8 0B8A                jsr     $b8a.w
00CE82: 544F                     addq.w  #2, A7
00CE84: 08D2 0007                bset    #$7, (A2)
00CE88: 2272 0162 0066 004C      movea.l ([$66,A2],$4c), A1
00CE90: 7002                     moveq   #$2, D0
00CE92: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
00CE98: 4EB8 5098                jsr     $5098.w
00CE9C: 3E00                     move.w  D0, D7
00CE9E: 6724                     beq     $cec4
00CEA0: 43ED FC66                lea     (-$39a,A5), A1
00CEA4: 5340                     subq.w  #1, D0
00CEA6: 2059                     movea.l (A1)+, A0
00CEA8: 08E8 0000 003D           bset    #$0, ($3d,A0)
00CEAE: 317C 0002 003E           move.w  #$2, ($3e,A0)
00CEB4: 3F28 0022                move.w  ($22,A0), -(A7)
00CEB8: 4EB8 0B8A                jsr     $b8a.w
00CEBC: 544F                     addq.w  #2, A7
00CEBE: 2F08                     move.l  A0, -(A7)
00CEC0: 51C8 FFE4                dbra    D0, $cea6
00CEC4: 2F0A                     move.l  A2, -(A7)
00CEC6: 3F3C 002C                move.w  #$2c, -(A7)
00CECA: 4EB8 0AEE                jsr     $aee.w
00CECE: 5C4F                     addq.w  #6, A7
00CED0: 0C72 0005 0162 0066 000A cmpi.w  #$5, ([$66,A2],$a)
00CEDA: 5DED 0152                slt     ($152,A5)
00CEDE: 6C0E                     bge     $ceee
00CEE0: 0C6A 0002 0030           cmpi.w  #$2, ($30,A2)
00CEE6: 5CED 0152                sge     ($152,A5)
00CEEA: 6C00 00E8                bge     $cfd4
00CEEE: 3F3C 000A                move.w  #$a, -(A7)
00CEF2: 4EB8 0974                jsr     $974.w
00CEF6: 544F                     addq.w  #2, A7
00CEF8: 4A2D 011D                tst.b   ($11d,A5)
00CEFC: 6A0A                     bpl     $cf08
00CEFE: 3F3C 00B4                move.w  #$b4, -(A7)
00CF02: 4EB8 1886                jsr     $1886.w
00CF06: 548F                     addq.l  #2, A7
00CF08: 700D                     moveq   #$d, D0
00CF0A: 0812 0000                btst    #$0, (A2)
00CF0E: 6702                     beq     $cf12
00CF10: 4440                     neg.w   D0
00CF12: 4EB9 0000 8256           jsr     $8256.l
00CF18: 4EB9 0000 8276           jsr     $8276.l
00CF1E: 700E                     moveq   #$e, D0
00CF20: 0812 0000                btst    #$0, (A2)
00CF24: 6702                     beq     $cf28
00CF26: 4440                     neg.w   D0
00CF28: 4EB9 0000 8256           jsr     $8256.l
00CF2E: 4EB9 0000 8276           jsr     $8276.l
00CF34: 51ED 015D                sf      ($15d,A5)
00CF38: 3F3C 002C                move.w  #$2c, -(A7)
00CF3C: 4EB8 0B8A                jsr     $b8a.w
00CF40: 544F                     addq.w  #2, A7
00CF42: 3F3C 0078                move.w  #$78, -(A7)
00CF46: 4EB8 0974                jsr     $974.w
00CF4A: 544F                     addq.w  #2, A7
00CF4C: 51ED 23C2                sf      ($23c2,A5)
00CF50: 3F3C 0001                move.w  #$1, -(A7)
00CF54: 4EB8 0974                jsr     $974.w
00CF58: 544F                     addq.w  #2, A7
00CF5A: 4A6D 23C2                tst.w   ($23c2,A5)
00CF5E: 66F0                     bne     $cf50
00CF60: 3F3C 00B4                move.w  #$b4, -(A7)
00CF64: 4EB8 1A4E                jsr     $1a4e.w
00CF68: 548F                     addq.l  #2, A7
00CF6A: 4A2D 011D                tst.b   ($11d,A5)
00CF6E: 6A00 00F8                bpl     $d068
00CF72: 082D 0005 F7B5           btst    #$5, (-$84b,A5)
00CF78: 6700 00EE                beq     $d068
00CF7C: 0C6D 0028 06DC           cmpi.w  #$28, ($6dc,A5)
00CF82: 6500 00E4                bcs     $d068
00CF86: 302D E860                move.w  (-$17a0,A5), D0
00CF8A: 0240 0003                andi.w  #$3, D0
00CF8E: 6600 00D8                bne     $d068
00CF92: 50ED 06EB                st      ($6eb,A5)
00CF96: 2B6D 014C 06E6           move.l  ($14c,A5), ($6e6,A5)
00CF9C: 700D                     moveq   #$d, D0
00CF9E: 4EB8 52BE                jsr     $52be.w
00CFA2: 6626                     bne     $cfca
00CFA4: 3F3C 0001                move.w  #$1, -(A7)
00CFA8: 4EB8 0974                jsr     $974.w
00CFAC: 544F                     addq.w  #2, A7
00CFAE: 4A2D 06EA                tst.b   ($6ea,A5)
00CFB2: 6710                     beq     $cfc4
00CFB4: 4EBA 04A2                jsr     ($4a2,PC) ; ($d458)
00CFB8: 3F3C 00BB                move.w  #$bb, -(A7)
00CFBC: 4EB8 1A4E                jsr     $1a4e.w
00CFC0: 548F                     addq.l  #2, A7
00CFC2: 6006                     bra     $cfca
00CFC4: 4A6D 06DC                tst.w   ($6dc,A5)
00CFC8: 66DA                     bne     $cfa4
00CFCA: 2B6D 06E6 014C           move.l  ($6e6,A5), ($14c,A5)
00CFD0: 6000 0096                bra     $d068
00CFD4: 526A 0034                addq.w  #1, ($34,A2)
00CFD8: 5272 0162 0066 000A      addq.w  #1, ([$66,A2],$a)
00CFE0: 200B                     move.l  A3, D0
00CFE2: 6B04                     bmi     $cfe8
00CFE4: 526B 001A                addq.w  #1, ($1a,A3)
00CFE8: 3F3C 000A                move.w  #$a, -(A7)
00CFEC: 4EB8 0974                jsr     $974.w
00CFF0: 544F                     addq.w  #2, A7
00CFF2: 4A2D 011D                tst.b   ($11d,A5)
00CFF6: 6A0A                     bpl     $d002
00CFF8: 3F3C 00B4                move.w  #$b4, -(A7)
00CFFC: 4EB8 1886                jsr     $1886.w
00D000: 548F                     addq.l  #2, A7
00D002: 700D                     moveq   #$d, D0
00D004: 0812 0000                btst    #$0, (A2)
00D008: 6702                     beq     $d00c
00D00A: 4440                     neg.w   D0
00D00C: 4EB9 0000 8256           jsr     $8256.l
00D012: 4EB9 0000 8276           jsr     $8276.l
00D018: 700F                     moveq   #$f, D0
00D01A: 0812 0000                btst    #$0, (A2)
00D01E: 6702                     beq     $d022
00D020: 4440                     neg.w   D0
00D022: 4EB9 0000 8256           jsr     $8256.l
00D028: 4EB9 0000 8276           jsr     $8276.l
00D02E: 51ED 015D                sf      ($15d,A5)
00D032: 3F3C 0001                move.w  #$1, -(A7)
00D036: 4EB8 0974                jsr     $974.w
00D03A: 544F                     addq.w  #2, A7
00D03C: 4A6D 0162                tst.w   ($162,A5)
00D040: 67F0                     beq     $d032
00D042: 4EB9 0000 8276           jsr     $8276.l
00D048: 3F3C 002C                move.w  #$2c, -(A7)
00D04C: 4EB8 0B8A                jsr     $b8a.w
00D050: 544F                     addq.w  #2, A7
00D052: 3F3C 0001                move.w  #$1, -(A7)
00D056: 4EB8 0974                jsr     $974.w
00D05A: 544F                     addq.w  #2, A7
00D05C: 4A2D 0152                tst.b   ($152,A5)
00D060: 66F0                     bne     $d052
00D062: 4A6D 23C2                tst.w   ($23c2,A5)
00D066: 66EA                     bne     $d052
00D068: 426D 06EA                clr.w   ($6ea,A5)
00D06C: 4EB9 0000 8276           jsr     $8276.l
00D072: 4EBA 03C4                jsr     ($3c4,PC) ; ($d438)
00D076: 08EA 0000 003D           bset    #$0, ($3d,A2)
00D07C: 426A 003E                clr.w   ($3e,A2)
00D080: 3F2A 0022                move.w  ($22,A2), -(A7)
00D084: 4EB8 0B8A                jsr     $b8a.w
00D088: 544F                     addq.w  #2, A7
00D08A: 3007                     move.w  D7, D0
00D08C: 671C                     beq     $d0aa
00D08E: 5340                     subq.w  #1, D0
00D090: 205F                     movea.l (A7)+, A0
00D092: 08E8 0000 003D           bset    #$0, ($3d,A0)
00D098: 4268 003E                clr.w   ($3e,A0)
00D09C: 3F28 0022                move.w  ($22,A0), -(A7)
00D0A0: 4EB8 0B8A                jsr     $b8a.w
00D0A4: 544F                     addq.w  #2, A7
00D0A6: 51C8 FFE8                dbra    D0, $d090
00D0AA: 323C 1B00                move.w  #$1b00, D1
00D0AE: 302D 014C                move.w  ($14c,A5), D0
00D0B2: 6A04                     bpl     $d0b8
00D0B4: 4440                     neg.w   D0
00D0B6: 4441                     neg.w   D1
00D0B8: 0C40 1C00                cmpi.w  #$1c00, D0
00D0BC: 6F04                     ble     $d0c2
00D0BE: 3B41 014C                move.w  D1, ($14c,A5)
00D0C2: 302D 014E                move.w  ($14e,A5), D0
00D0C6: 0C40 1000                cmpi.w  #$1000, D0
00D0CA: 6B06                     bmi     $d0d2
00D0CC: 323C 1C80                move.w  #$1c80, D1
00D0D0: 6004                     bra     $d0d6
00D0D2: 323C 0380                move.w  #$380, D1
00D0D6: 0C40 1D80                cmpi.w  #$1d80, D0
00D0DA: 6E06                     bgt     $d0e2
00D0DC: 0C40 0280                cmpi.w  #$280, D0
00D0E0: 6C04                     bge     $d0e6
00D0E2: 3B41 014E                move.w  D1, ($14e,A5)
00D0E6: 266D 0148                movea.l ($148,A5), A3
00D0EA: 4A2D 07A2                tst.b   ($7a2,A5)
00D0EE: 66FF 0000 3D60           bne     $10e50; (2+)
00D0F4: 226B 0066                movea.l ($66,A3), A1
00D0F8: 5269 0010                addq.w  #1, ($10,A1)
00D0FC: 426D 06D6                clr.w   ($6d6,A5)
00D100: 2269 004C                movea.l ($4c,A1), A1
00D104: 4CAD 000C 014C           movem.w ($14c,A5), D2-D3
00D10A: 3F3C 0001                move.w  #$1, -(A7)
00D10E: 4EB8 0974                jsr     $974.w
00D112: 544F                     addq.w  #2, A7
00D114: 4EB8 5070                jsr     $5070.w
00D118: 6FF0                     ble     $d10a
00D11A: 2B48 06D8                move.l  A0, ($6d8,A5)
00D11E: 2B48 012A                move.l  A0, ($12a,A5)
00D122: 08ED 0007 013E           bset    #$7, ($13e,A5)
00D128: 4EBA 02D6                jsr     ($2d6,PC) ; ($d400)
00D12C: 4EB9 0000 8276           jsr     $8276.l
00D132: 08E8 0000 003D           bset    #$0, ($3d,A0)
00D138: 317C 0003 003E           move.w  #$3, ($3e,A0)
00D13E: 3F28 0022                move.w  ($22,A0), -(A7)
00D142: 4EB8 0B8A                jsr     $b8a.w
00D146: 544F                     addq.w  #2, A7
00D148: 08ED 0000 3AC8           bset    #$0, ($3ac8,A5)
00D14E: 3F3C 0024                move.w  #$24, -(A7)
00D152: 4EB8 0B8A                jsr     $b8a.w
00D156: 544F                     addq.w  #2, A7
00D158: 4EF8 0B18                jmp     $b18.w
00D15C: 4EF8 0B18                jmp     $b18.w
00D160: E8ED 0042 3B49           bftst   ($3b49,A5) {1:2}; (2+)
00D166: 67F4                     beq     $d15c
00D168: 426D 06D6                clr.w   ($6d6,A5)
00D16C: 4EBA 02CA                jsr     ($2ca,PC) ; ($d438)
00D170: 51ED 033B                sf      ($33b,A5)
00D174: 50ED 015E                st      ($15e,A5)
00D178: 50ED 015D                st      ($15d,A5)
00D17C: 246D 1B8A                movea.l ($1b8a,A5), A2
00D180: 4EB9 0002 B288           jsr     $2b288.l
00D186: 08ED 0003 3B48           bset    #$3, ($3b48,A5)
00D18C: 2E2D 3B4E                move.l  ($3b4e,A5), D7
00D190: 4EB9 0000 8276           jsr     $8276.l
00D196: 526D 06DC                addq.w  #1, ($6dc,A5)
00D19A: 4A2D 011D                tst.b   ($11d,A5)
00D19E: 6A58                     bpl     $d1f8
00D1A0: 0C6D 0028 06DC           cmpi.w  #$28, ($6dc,A5)
00D1A6: 6500 0046                bcs     $d1ee
00D1AA: 302D E860                move.w  (-$17a0,A5), D0
00D1AE: 0240 0003                andi.w  #$3, D0
00D1B2: 6600 003A                bne     $d1ee
