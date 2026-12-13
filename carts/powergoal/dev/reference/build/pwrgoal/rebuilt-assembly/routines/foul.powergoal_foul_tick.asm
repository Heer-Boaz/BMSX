; Original foul matchtask21 coroutine
; C: logic/recovered_foul.c :: powergoal_foul_tick
; Contract: coroutine; source SHA256: f9452ab700bc5cba3398feef7401ab3b3c36adce7c25079c183085ef87b58a92
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x005070, 0x005098, 0x0052be, 0x008256, 0x008276, 0x00cdf0, 0x00d400
; Full translated controller with ordered external events; three actor LONGs, real nested returns and974 waitwords. D7.high retains incoming match context. Native input alone is not physical CPU evidence.
; Validation: build/pwrgoal/foul/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00503a
00503A: 48E70140                 movem.l D7/A1, -(A7)
00503E: 7E09                     moveq   #$9, D7
005040: 4A51                     tst.w   (A1)
005042: 6608                     bne     $504c
005044: 337CFFFF0086             move.w  #$ffff, ($86,A1)
00504A: 6016                     bra     $5062
00504C: 4CA900030006             movem.w ($6,A1), D0-D1
005052: 9042                     sub.w   D2, D0
005054: 9243                     sub.w   D3, D1
005056: C1C0                     muls.w  D0, D0
005058: C3C1                     muls.w  D1, D1
00505A: D081                     add.l   D1, D0
00505C: 4840                     swap    D0
00505E: 33400086                 move.w  D0, ($86,A1)
005062: 43E90100                 lea     ($100,A1), A1
005066: 51CFFFD8                 dbra    D7, $5040
00506A: 4CDF0280                 movem.l (A7)+, D7/A1
00506E: 4E75                     rts
005070: 61C8                     bsr     $503a
005072: 2F09                     move.l  A1, -(A7)
005074: 70FF                     moveq   #-$1, D0
005076: 2049                     movea.l A1, A0
005078: 7208                     moveq   #$8, D1
00507A: 4A51                     tst.w   (A1)
00507C: 6F0C                     ble     $508a
00507E: B0690086                 cmp.w   ($86,A1), D0
005082: 6306                     bls     $508a
005084: 2049                     movea.l A1, A0
005086: 30290086                 move.w  ($86,A1), D0
00508A: 43E90100                 lea     ($100,A1), A1
00508E: 51C9FFEA                 dbra    D1, $507a
005092: 4A50                     tst.w   (A0)
005094: 225F                     movea.l (A7)+, A1
005096: 4E75                     rts
005098: 3B7C0009FC92             move.w  #$9, (-$36e,A5)
00509E: 48E70330                 movem.l D6-D7/A2-A3, -(A7)
0050A2: 3E00                     move.w  D0, D7
0050A4: 6194                     bsr     $503a
0050A6: 7C00                     moveq   #$0, D6
0050A8: 47EDFC66                 lea     (-$39a,A5), A3
0050AC: 45D1                     lea     (A1), A2
0050AE: 6002                     bra     $50b2
0050B0: 43D2                     lea     (A2), A1
0050B2: 41D2                     lea     (A2), A0
0050B4: 70FF                     moveq   #-$1, D0
0050B6: 322DFC92                 move.w  (-$36e,A5), D1
0050BA: 4A51                     tst.w   (A1)
0050BC: 6F0C                     ble     $50ca
0050BE: B0690086                 cmp.w   ($86,A1), D0
0050C2: 6306                     bls     $50ca
0050C4: 41D1                     lea     (A1), A0
0050C6: 30290086                 move.w  ($86,A1), D0
0050CA: 43E90100                 lea     ($100,A1), A1
0050CE: 51C9FFEA                 dbra    D1, $50ba
0050D2: 4A50                     tst.w   (A0)
0050D4: 6F04                     ble     $50da
0050D6: 26C8                     move.l  A0, (A3)+
0050D8: 5206                     addq.b  #1, D6
0050DA: 72FF                     moveq   #-$1, D1
0050DC: 31410086                 move.w  D1, ($86,A0)
0050E0: 51CFFFCE                 dbra    D7, $50b0
0050E4: 3006                     move.w  D6, D0
0050E6: 3B40FC92                 move.w  D0, (-$36e,A5)
0050EA: 4CDF0CC0                 movem.l (A7)+, D6-D7/A2-A3
0050EE: 4E75                     rts

; Code interval begins at 0x0052be
0052BE: 41EDFC96                 lea     (-$36a,A5), A0
0052C2: 720F                     moveq   #$f, D1
0052C4: 4A90                     tst.l   (A0)
0052C6: 41E80020                 lea     ($20,A0), A0
0052CA: 57C9FFF8                 dbeq    D1, $52c4
0052CE: 6612                     bne     $52e2
0052D0: 41E8FFE0                 lea     (-$20,A0), A0
0052D4: 20BB0520000E             move.l  ($e,PC,D0.w*4), (A0)
0052DA: 48A8001C0004             movem.w D2-D4, ($4,A0)
0052E0: 7200                     moveq   #$0, D1
0052E2: 4E75                     rts

; Code interval begins at 0x006e68
006E68: 3B7C00780138             move.w  #$78, ($138,A5)
006E6E: 3B7C0030013A             move.w  #$30, ($13a,A5)
006E74: 604A                     bra     $6ec0

; Code interval begins at 0x006ec0
006EC0: 08ED0006013E             bset    #$6, ($13e,A5)
006EC6: 4E75                     rts

; Code interval begins at 0x008252
008252: 4240                     clr.w   D0
008254: 4E75                     rts
008256: 4A40                     tst.w   D0
008258: 67F8                     beq     $8252
00825A: 611A                     bsr     $8276
00825C: 3B400162                 move.w  D0, ($162,A5)
008260: 3F3C0025                 move.w  #$25, -(A7)
008264: 4EB80A80                 jsr     $a80.w
008268: 544F                     addq.w  #2, A7
00826A: 4E75                     rts
00826C: 3F3C0001                 move.w  #$1, -(A7)
008270: 4EB80974                 jsr     $974.w
008274: 544F                     addq.w  #2, A7
008276: 4A6D0162                 tst.w   ($162,A5)
00827A: 66F0                     bne     $826c
00827C: 4E75                     rts

; Code interval begins at 0x00cdf0
00CDF0: 3F3C0003                 move.w  #$3, -(A7)
00CDF4: 4EB81886                 jsr     $1886.w
00CDF8: 548F                     addq.l  #2, A7
00CDFA: 3F3C0087                 move.w  #$87, -(A7)
00CDFE: 4EB81886                 jsr     $1886.w
00CE02: 548F                     addq.l  #2, A7
00CE04: 51ED033B                 sf      ($33b,A5)
00CE08: 51ED0151                 sf      ($151,A5)
00CE0C: 50ED015E                 st      ($15e,A5)
00CE10: 50ED015D                 st      ($15d,A5)
00CE14: 08ED00033B48             bset    #$3, ($3b48,A5)
00CE1A: 246D1B8A                 movea.l ($1b8a,A5), A2
00CE1E: 4EB90002B288             jsr     $2b288.l
00CE24: 246D0144                 movea.l ($144,A5), A2
00CE28: 266D0140                 movea.l ($140,A5), A3
00CE2C: 204A                     movea.l A2, A0
00CE2E: 4EBA05D0                 jsr     ($5d0,PC) ; ($d400)
00CE32: 2B4A012A                 move.l  A2, ($12a,A5)
00CE36: 08ED0007013E             bset    #$7, ($13e,A5)
00CE3C: 4EB86E68                 jsr     $6e68.w
00CE40: 526A0030                 addq.w  #1, ($30,A2)
00CE44: 5272016200660006         addq.w  #1, ([$66,A2],$6)
00CE4C: 200B                     move.l  A3, D0
00CE4E: 6B04                     bmi     $ce54
00CE50: 526B0016                 addq.w  #1, ($16,A3)
00CE54: 526D06DC                 addq.w  #1, ($6dc,A5)
00CE58: 4EB900008276             jsr     $8276.l
00CE5E: 08ED00043AC8             bset    #$4, ($3ac8,A5)
00CE64: 3F3C0024                 move.w  #$24, -(A7)
00CE68: 4EB80B8A                 jsr     $b8a.w
00CE6C: 544F                     addq.w  #2, A7
00CE6E: 08EA0000003D             bset    #$0, ($3d,A2)
00CE74: 357C0001003E             move.w  #$1, ($3e,A2)
00CE7A: 3F2A0022                 move.w  ($22,A2), -(A7)
00CE7E: 4EB80B8A                 jsr     $b8a.w
00CE82: 544F                     addq.w  #2, A7
00CE84: 08D20007                 bset    #$7, (A2)
00CE88: 227201620066004C         movea.l ([$66,A2],$4c), A1
00CE90: 7002                     moveq   #$2, D0
00CE92: 4CAA000C0006             movem.w ($6,A2), D2-D3
00CE98: 4EB85098                 jsr     $5098.w
00CE9C: 3E00                     move.w  D0, D7
00CE9E: 6724                     beq     $cec4
00CEA0: 43EDFC66                 lea     (-$39a,A5), A1
00CEA4: 5340                     subq.w  #1, D0
00CEA6: 2059                     movea.l (A1)+, A0
00CEA8: 08E80000003D             bset    #$0, ($3d,A0)
00CEAE: 317C0002003E             move.w  #$2, ($3e,A0)
00CEB4: 3F280022                 move.w  ($22,A0), -(A7)
00CEB8: 4EB80B8A                 jsr     $b8a.w
00CEBC: 544F                     addq.w  #2, A7
00CEBE: 2F08                     move.l  A0, -(A7)
00CEC0: 51C8FFE4                 dbra    D0, $cea6
00CEC4: 2F0A                     move.l  A2, -(A7)
00CEC6: 3F3C002C                 move.w  #$2c, -(A7)
00CECA: 4EB80AEE                 jsr     $aee.w
00CECE: 5C4F                     addq.w  #6, A7
00CED0: 0C72000501620066000A     cmpi.w  #$5, ([$66,A2],$a)
00CEDA: 5DED0152                 slt     ($152,A5)
00CEDE: 6C0E                     bge     $ceee
00CEE0: 0C6A00020030             cmpi.w  #$2, ($30,A2)
00CEE6: 5CED0152                 sge     ($152,A5)
00CEEA: 6C0000E8                 bge     $cfd4
00CEEE: 3F3C000A                 move.w  #$a, -(A7)
00CEF2: 4EB80974                 jsr     $974.w
00CEF6: 544F                     addq.w  #2, A7
00CEF8: 4A2D011D                 tst.b   ($11d,A5)
00CEFC: 6A0A                     bpl     $cf08
00CEFE: 3F3C00B4                 move.w  #$b4, -(A7)
00CF02: 4EB81886                 jsr     $1886.w
00CF06: 548F                     addq.l  #2, A7
00CF08: 700D                     moveq   #$d, D0
00CF0A: 08120000                 btst    #$0, (A2)
00CF0E: 6702                     beq     $cf12
00CF10: 4440                     neg.w   D0
00CF12: 4EB900008256             jsr     $8256.l
00CF18: 4EB900008276             jsr     $8276.l
00CF1E: 700E                     moveq   #$e, D0
00CF20: 08120000                 btst    #$0, (A2)
00CF24: 6702                     beq     $cf28
00CF26: 4440                     neg.w   D0
00CF28: 4EB900008256             jsr     $8256.l
00CF2E: 4EB900008276             jsr     $8276.l
00CF34: 51ED015D                 sf      ($15d,A5)
00CF38: 3F3C002C                 move.w  #$2c, -(A7)
00CF3C: 4EB80B8A                 jsr     $b8a.w
00CF40: 544F                     addq.w  #2, A7
00CF42: 3F3C0078                 move.w  #$78, -(A7)
00CF46: 4EB80974                 jsr     $974.w
00CF4A: 544F                     addq.w  #2, A7
00CF4C: 51ED23C2                 sf      ($23c2,A5)
00CF50: 3F3C0001                 move.w  #$1, -(A7)
00CF54: 4EB80974                 jsr     $974.w
00CF58: 544F                     addq.w  #2, A7
00CF5A: 4A6D23C2                 tst.w   ($23c2,A5)
00CF5E: 66F0                     bne     $cf50
00CF60: 3F3C00B4                 move.w  #$b4, -(A7)
00CF64: 4EB81A4E                 jsr     $1a4e.w
00CF68: 548F                     addq.l  #2, A7
00CF6A: 4A2D011D                 tst.b   ($11d,A5)
00CF6E: 6A0000F8                 bpl     $d068
00CF72: 082D0005F7B5             btst    #$5, (-$84b,A5)
00CF78: 670000EE                 beq     $d068
00CF7C: 0C6D002806DC             cmpi.w  #$28, ($6dc,A5)
00CF82: 650000E4                 bcs     $d068
00CF86: 302DE860                 move.w  (-$17a0,A5), D0
00CF8A: 02400003                 andi.w  #$3, D0
00CF8E: 660000D8                 bne     $d068
00CF92: 50ED06EB                 st      ($6eb,A5)
00CF96: 2B6D014C06E6             move.l  ($14c,A5), ($6e6,A5)
00CF9C: 700D                     moveq   #$d, D0
00CF9E: 4EB852BE                 jsr     $52be.w
00CFA2: 6626                     bne     $cfca
00CFA4: 3F3C0001                 move.w  #$1, -(A7)
00CFA8: 4EB80974                 jsr     $974.w
00CFAC: 544F                     addq.w  #2, A7
00CFAE: 4A2D06EA                 tst.b   ($6ea,A5)
00CFB2: 6710                     beq     $cfc4
00CFB4: 4EBA04A2                 jsr     ($4a2,PC) ; ($d458)
00CFB8: 3F3C00BB                 move.w  #$bb, -(A7)
00CFBC: 4EB81A4E                 jsr     $1a4e.w
00CFC0: 548F                     addq.l  #2, A7
00CFC2: 6006                     bra     $cfca
00CFC4: 4A6D06DC                 tst.w   ($6dc,A5)
00CFC8: 66DA                     bne     $cfa4
00CFCA: 2B6D06E6014C             move.l  ($6e6,A5), ($14c,A5)
00CFD0: 60000096                 bra     $d068
00CFD4: 526A0034                 addq.w  #1, ($34,A2)
00CFD8: 527201620066000A         addq.w  #1, ([$66,A2],$a)
00CFE0: 200B                     move.l  A3, D0
00CFE2: 6B04                     bmi     $cfe8
00CFE4: 526B001A                 addq.w  #1, ($1a,A3)
00CFE8: 3F3C000A                 move.w  #$a, -(A7)
00CFEC: 4EB80974                 jsr     $974.w
00CFF0: 544F                     addq.w  #2, A7
00CFF2: 4A2D011D                 tst.b   ($11d,A5)
00CFF6: 6A0A                     bpl     $d002
00CFF8: 3F3C00B4                 move.w  #$b4, -(A7)
00CFFC: 4EB81886                 jsr     $1886.w
00D000: 548F                     addq.l  #2, A7
00D002: 700D                     moveq   #$d, D0
00D004: 08120000                 btst    #$0, (A2)
00D008: 6702                     beq     $d00c
00D00A: 4440                     neg.w   D0
00D00C: 4EB900008256             jsr     $8256.l
00D012: 4EB900008276             jsr     $8276.l
00D018: 700F                     moveq   #$f, D0
00D01A: 08120000                 btst    #$0, (A2)
00D01E: 6702                     beq     $d022
00D020: 4440                     neg.w   D0
00D022: 4EB900008256             jsr     $8256.l
00D028: 4EB900008276             jsr     $8276.l
00D02E: 51ED015D                 sf      ($15d,A5)
00D032: 3F3C0001                 move.w  #$1, -(A7)
00D036: 4EB80974                 jsr     $974.w
00D03A: 544F                     addq.w  #2, A7
00D03C: 4A6D0162                 tst.w   ($162,A5)
00D040: 67F0                     beq     $d032
00D042: 4EB900008276             jsr     $8276.l
00D048: 3F3C002C                 move.w  #$2c, -(A7)
00D04C: 4EB80B8A                 jsr     $b8a.w
00D050: 544F                     addq.w  #2, A7
00D052: 3F3C0001                 move.w  #$1, -(A7)
00D056: 4EB80974                 jsr     $974.w
00D05A: 544F                     addq.w  #2, A7
00D05C: 4A2D0152                 tst.b   ($152,A5)
00D060: 66F0                     bne     $d052
00D062: 4A6D23C2                 tst.w   ($23c2,A5)
00D066: 66EA                     bne     $d052
00D068: 426D06EA                 clr.w   ($6ea,A5)
00D06C: 4EB900008276             jsr     $8276.l
00D072: 4EBA03C4                 jsr     ($3c4,PC) ; ($d438)
00D076: 08EA0000003D             bset    #$0, ($3d,A2)
00D07C: 426A003E                 clr.w   ($3e,A2)
00D080: 3F2A0022                 move.w  ($22,A2), -(A7)
00D084: 4EB80B8A                 jsr     $b8a.w
00D088: 544F                     addq.w  #2, A7
00D08A: 3007                     move.w  D7, D0
00D08C: 671C                     beq     $d0aa
00D08E: 5340                     subq.w  #1, D0
00D090: 205F                     movea.l (A7)+, A0
00D092: 08E80000003D             bset    #$0, ($3d,A0)
00D098: 4268003E                 clr.w   ($3e,A0)
00D09C: 3F280022                 move.w  ($22,A0), -(A7)
00D0A0: 4EB80B8A                 jsr     $b8a.w
00D0A4: 544F                     addq.w  #2, A7
00D0A6: 51C8FFE8                 dbra    D0, $d090
00D0AA: 323C1B00                 move.w  #$1b00, D1
00D0AE: 302D014C                 move.w  ($14c,A5), D0
00D0B2: 6A04                     bpl     $d0b8
00D0B4: 4440                     neg.w   D0
00D0B6: 4441                     neg.w   D1
00D0B8: 0C401C00                 cmpi.w  #$1c00, D0
00D0BC: 6F04                     ble     $d0c2
00D0BE: 3B41014C                 move.w  D1, ($14c,A5)
00D0C2: 302D014E                 move.w  ($14e,A5), D0
00D0C6: 0C401000                 cmpi.w  #$1000, D0
00D0CA: 6B06                     bmi     $d0d2
00D0CC: 323C1C80                 move.w  #$1c80, D1
00D0D0: 6004                     bra     $d0d6
00D0D2: 323C0380                 move.w  #$380, D1
00D0D6: 0C401D80                 cmpi.w  #$1d80, D0
00D0DA: 6E06                     bgt     $d0e2
00D0DC: 0C400280                 cmpi.w  #$280, D0
00D0E0: 6C04                     bge     $d0e6
00D0E2: 3B41014E                 move.w  D1, ($14e,A5)
00D0E6: 266D0148                 movea.l ($148,A5), A3
00D0EA: 4A2D07A2                 tst.b   ($7a2,A5)
00D0EE: 66FF00003D60             bne     $10e50; (2+)
00D0F4: 226B0066                 movea.l ($66,A3), A1
00D0F8: 52690010                 addq.w  #1, ($10,A1)
00D0FC: 426D06D6                 clr.w   ($6d6,A5)
00D100: 2269004C                 movea.l ($4c,A1), A1
00D104: 4CAD000C014C             movem.w ($14c,A5), D2-D3
00D10A: 3F3C0001                 move.w  #$1, -(A7)
00D10E: 4EB80974                 jsr     $974.w
00D112: 544F                     addq.w  #2, A7
00D114: 4EB85070                 jsr     $5070.w
00D118: 6FF0                     ble     $d10a
00D11A: 2B4806D8                 move.l  A0, ($6d8,A5)
00D11E: 2B48012A                 move.l  A0, ($12a,A5)
00D122: 08ED0007013E             bset    #$7, ($13e,A5)
00D128: 4EBA02D6                 jsr     ($2d6,PC) ; ($d400)
00D12C: 4EB900008276             jsr     $8276.l
00D132: 08E80000003D             bset    #$0, ($3d,A0)
00D138: 317C0003003E             move.w  #$3, ($3e,A0)
00D13E: 3F280022                 move.w  ($22,A0), -(A7)
00D142: 4EB80B8A                 jsr     $b8a.w
00D146: 544F                     addq.w  #2, A7
00D148: 08ED00003AC8             bset    #$0, ($3ac8,A5)
00D14E: 3F3C0024                 move.w  #$24, -(A7)
00D152: 4EB80B8A                 jsr     $b8a.w
00D156: 544F                     addq.w  #2, A7
00D158: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x00d3f6
00D3F6: 3F3C0001                 move.w  #$1, -(A7)
00D3FA: 4EB80974                 jsr     $974.w
00D3FE: 544F                     addq.w  #2, A7
00D400: 4A10                     tst.b   (A0)
00D402: 6BF2                     bmi     $d3f6
00D404: 4A68000A                 tst.w   ($a,A0)
00D408: 6EEC                     bgt     $d3f6
00D40A: 4E75                     rts

; Code interval begins at 0x00d438
00D438: 082D0004F7B5             btst    #$4, (-$84b,A5)
00D43E: 670A                     beq     $d44a
00D440: 3F3C00A8                 move.w  #$a8, -(A7)
00D444: 4EB81886                 jsr     $1886.w
00D448: 548F                     addq.l  #2, A7
00D44A: 4E75                     rts

; ROM DATA 0x0052e4..0x005328 exclusive: Seventeen original effect worker entries; D0=13 selects13b8c
; SHA256 ceda75a40075859ad7160da0df0411c4f77625543702b06ba3d9a3842f064a8f
0052E4: 000066DC000098F00002A8F20002A994 dc.l $000066DC, $000098F0, $0002A8F2, $0002A994
0052F4: 0000B6800000BB540000BD0E0000B92A dc.l $0000B680, $0000BB54, $0000BD0E, $0000B92A
005304: 0000FBFC0000A252000110C8000135CE dc.l $0000FBFC, $0000A252, $000110C8, $000135CE
005314: 0002348000013B8C00013E3A00013F06 dc.l $00023480, $00013B8C, $00013E3A, $00013F06
005324: 00014122                         dc.l $00014122

; ROM DATA 0x00555c..0x00557c exclusive: External557c dispatch; state3 selects cdf0
; SHA256 a4df2de55983cac2dcddf9a3a93b315f5eb6ab69ac0d66accb679b513dad51fe
00555C: 00000B180000C8580000C9CA0000CDF0 dc.l $00000B18, $0000C858, $0000C9CA, $0000CDF0
00556C: 0000D1600000D3F20000B0DC0001131A dc.l $0000D160, $0000D3F2, $0000B0DC, $0001131A

; ROM DATA 0x005590..0x0055e0 exclusive: External actor reaction dispatch; actions1/2/3 select dd90/e1de/e452
; SHA256 777d895b0f88f339463db73483b1ba7ccf2449129f43e656fd47cb7aaa25d142
005590: 00014BA80000DD900000E1DE0000E452 dc.l $00014BA8, $0000DD90, $0000E1DE, $0000E452
0055A0: 00010F0E0000E8100000EBB60000EF80 dc.l $00010F0E, $0000E810, $0000EBB6, $0000EF80
0055B0: 0000F3480000F550000103440001044E dc.l $0000F348, $0000F550, $00010344, $0001044E
0055C0: 0001058400010608000106BE0000FAA2 dc.l $00010584, $00010608, $000106BE, $0000FAA2
0055D0: 0000B3D20000B56C0000BA180000BC12 dc.l $0000B3D2, $0000B56C, $0000BA18, $0000BC12
