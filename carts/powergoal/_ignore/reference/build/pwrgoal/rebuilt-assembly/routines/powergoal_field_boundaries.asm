; Doel, uitbal en veldgrenzen
; C: logic/recovered_field.c :: powergoal_field_boundaries
; Contract: reconstructed; source SHA256: 0c2264d6eb69f28b345f1f25a6ab423324a9de81a3883c196dca63d38fcf9b41
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x005514, 0x02b2aa
; Renderer, taakstart en match-wake verschijnen als geordende events. De caller moet40fc4a volgens het oorspronkelijke contract aanleveren.
; Validation: build/pwrgoal/field/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x005514
005514: 4A6D0090                 tst.w   ($90,A5)
005518: 6614                     bne     $552e
00551A: 426D06EA                 clr.w   ($6ea,A5)
00551E: 3B400090                 move.w  D0, ($90,A5)
005522: 3F3C0021                 move.w  #$21, -(A7)
005526: 4EB80AEE                 jsr     $aee.w
00552A: 544F                     addq.w  #2, A7
00552C: 7000                     moveq   #$0, D0
00552E: 4E75                     rts

; Code interval begins at 0x02b2aa
02B2AA: 4CAA00070006             movem.w ($6,A2), D0-D2
02B2B0: 162A0001                 move.b  ($1,A2), D3
02B2B4: 422A0001                 clr.b   ($1,A2)
02B2B8: 0C401C00                 cmpi.w  #$1c00, D0
02B2BC: 6E00000A                 bgt     $2b2c8
02B2C0: 0C40E400                 cmpi.w  #-$1c00, D0
02B2C4: 6C0003DC                 bge     $2b6a2
02B2C8: 08030005                 btst    #$5, D3
02B2CC: 660001C8                 bne     $2b496
02B2D0: 0C410D00                 cmpi.w  #$d00, D1
02B2D4: 65000176                 bcs     $2b44c
02B2D8: 0C411300                 cmpi.w  #$1300, D1
02B2DC: 6200016E                 bhi     $2b44c
02B2E0: 0C420280                 cmpi.w  #$280, D2
02B2E4: 62000166                 bhi     $2b44c
02B2E8: 08030002                 btst    #$2, D3
02B2EC: 6708                     beq     $2b2f6
02B2EE: 08EA00020001             bset    #$2, ($1,A2)
02B2F4: 6014                     bra     $2b30a
02B2F6: 0C410D30                 cmpi.w  #$d30, D1
02B2FA: 6530                     bcs     $2b32c
02B2FC: 0C4112D0                 cmpi.w  #$12d0, D1
02B300: 622A                     bhi     $2b32c
02B302: 0C420250                 cmpi.w  #$250, D2
02B306: 620000CA                 bhi     $2b3d2
02B30A: 002A00A00001             ori.b   #$a0, ($1,A2)
02B310: 51EA0082                 sf      ($82,A2)
02B314: 4A6D0090                 tst.w   ($90,A5)
02B318: 660003D4                 bne     $2b6ee
02B31C: 4AAD0158                 tst.l   ($158,A5)
02B320: 670003CC                 beq     $2b6ee
02B324: 7002                     moveq   #$2, D0
02B326: 4EF900005514             jmp     $5514.l
02B32C: 3F3C0070                 move.w  #$70, -(A7)
02B330: 4EB81886                 jsr     $1886.w
02B334: 548F                     addq.l  #2, A7
02B336: 066D00100836             addi.w  #$10, ($836,A5)
02B33C: 206D1B8A                 movea.l ($1b8a,A5), A0
02B340: 08A800060001             bclr    #$6, ($1,A0)
02B346: 02120040                 andi.b  #$40, (A2)
02B34A: 08EA00020001             bset    #$2, ($1,A2)
02B350: 3B7CFFFF1B88             move.w  #$ffff, ($1b88,A5)
02B356: 357CFFFF003E             move.w  #$ffff, ($3e,A2)
02B35C: 51EA0082                 sf      ($82,A2)
02B360: 122DE860                 move.b  (-$17a0,A5), D1
02B364: E601                     asr.b   #3, D1
02B366: D22A0021                 add.b   ($21,A2), D1
02B36A: 4401                     neg.b   D1
02B36C: 06010080                 addi.b  #-$80, D1
02B370: 15410021                 move.b  D1, ($21,A2)
02B374: 322A0022                 move.w  ($22,A2), D1
02B378: E441                     asr.w   #2, D1
02B37A: 936A0022                 sub.w   D1, ($22,A2)
02B37E: 322A002C                 move.w  ($2c,A2), D1
02B382: E441                     asr.w   #2, D1
02B384: 936A002C                 sub.w   D1, ($2c,A2)
02B388: 3F3C0089                 move.w  #$89, -(A7)
02B38C: 4EB81886                 jsr     $1886.w
02B390: 548F                     addq.l  #2, A7
02B392: 4A40                     tst.w   D0
02B394: 6B1E                     bmi     $2b3b4
02B396: 357C1C000006             move.w  #$1c00, ($6,A2)
02B39C: 08120006                 btst    #$6, (A2)
02B3A0: 672E                     beq     $2b3d0
02B3A2: 2F3C0002B90C             move.l  #$2b90c, -(A7)
02B3A8: 3F3C0007                 move.w  #$7, -(A7)
02B3AC: 4EB80A8A                 jsr     $a8a.w
02B3B0: 5C4F                     addq.w  #6, A7
02B3B2: 4E75                     rts
02B3B4: 357CE4000006             move.w  #$e400, ($6,A2)
02B3BA: 08120006                 btst    #$6, (A2)
02B3BE: 6610                     bne     $2b3d0
02B3C0: 2F3C0002B90C             move.l  #$2b90c, -(A7)
02B3C6: 3F3C0007                 move.w  #$7, -(A7)
02B3CA: 4EB80A8A                 jsr     $a8a.w
02B3CE: 5C4F                     addq.w  #6, A7
02B3D0: 4E75                     rts
02B3D2: 3F3C0070                 move.w  #$70, -(A7)
02B3D6: 4EB81886                 jsr     $1886.w
02B3DA: 548F                     addq.l  #2, A7
02B3DC: 066D00100836             addi.w  #$10, ($836,A5)
02B3E2: 206D1B8A                 movea.l ($1b8a,A5), A0
02B3E6: 08A800060001             bclr    #$6, ($1,A0)
02B3EC: 02120047                 andi.b  #$47, (A2)
02B3F0: 08EA00020001             bset    #$2, ($1,A2)
02B3F6: 3B7CFFFF1B88             move.w  #$ffff, ($1b88,A5)
02B3FC: 357CFFFF003E             move.w  #$ffff, ($3e,A2)
02B402: 51EA0082                 sf      ($82,A2)
02B406: 122DE860                 move.b  (-$17a0,A5), D1
02B40A: E601                     asr.b   #3, D1
02B40C: D22A0021                 add.b   ($21,A2), D1
02B410: 4401                     neg.b   D1
02B412: 06010080                 addi.b  #-$80, D1
02B416: 15410021                 move.b  D1, ($21,A2)
02B41A: 322A0022                 move.w  ($22,A2), D1
02B41E: E441                     asr.w   #2, D1
02B420: 936A0022                 sub.w   D1, ($22,A2)
02B424: 322A002C                 move.w  ($2c,A2), D1
02B428: E441                     asr.w   #2, D1
02B42A: 936A002C                 sub.w   D1, ($2c,A2)
02B42E: 3F3C0089                 move.w  #$89, -(A7)
02B432: 4EB81886                 jsr     $1886.w
02B436: 548F                     addq.l  #2, A7
02B438: 4A40                     tst.w   D0
02B43A: 6B08                     bmi     $2b444
02B43C: 357C1C000006             move.w  #$1c00, ($6,A2)
02B442: 4E75                     rts
02B444: 357CE4000006             move.w  #$e400, ($6,A2)
02B44A: 4E75                     rts
02B44C: 08EA00050001             bset    #$5, ($1,A2)
02B452: 4A6D0090                 tst.w   ($90,A5)
02B456: 66000296                 bne     $2b6ee
02B45A: 4AAD0158                 tst.l   ($158,A5)
02B45E: 6700028E                 beq     $2b6ee
02B462: 08120004                 btst    #$4, (A2)
02B466: 6728                     beq     $2b490
02B468: 0C410700                 cmpi.w  #$700, D1
02B46C: 6522                     bcs     $2b490
02B46E: 0C411900                 cmpi.w  #$1900, D1
02B472: 621C                     bhi     $2b490
02B474: 4A40                     tst.w   D0
02B476: 6B08                     bmi     $2b480
02B478: 08120006                 btst    #$6, (A2)
02B47C: 6608                     bne     $2b486
02B47E: 6010                     bra     $2b490
02B480: 08120006                 btst    #$6, (A2)
02B484: 660A                     bne     $2b490
02B486: 3F3C0088                 move.w  #$88, -(A7)
02B48A: 4EB81886                 jsr     $1886.w
02B48E: 548F                     addq.l  #2, A7
02B490: 7004                     moveq   #$4, D0
02B492: 6000029C                 bra     $2b730
02B496: 08EA00050001             bset    #$5, ($1,A2)
02B49C: 4A03                     tst.b   D3
02B49E: 6A000194                 bpl     $2b634
02B4A2: 08EA00070001             bset    #$7, ($1,A2)
02B4A8: 7800                     moveq   #$0, D4
02B4AA: 3802                     move.w  D2, D4
02B4AC: 88FC0028                 divu.w  #$28, D4
02B4B0: 0C44000F                 cmpi.w  #$f, D4
02B4B4: 6302                     bls     $2b4b8
02B4B6: 780F                     moveq   #$f, D4
02B4B8: 383B43200432             move.w  ($432,PC,D4.w*2), D4
02B4BE: B044                     cmp.w   D4, D0
02B4C0: 6C0A                     bge     $2b4cc
02B4C2: 4444                     neg.w   D4
02B4C4: B044                     cmp.w   D4, D0
02B4C6: 6E0000A0                 bgt     $2b568
02B4CA: 4444                     neg.w   D4
02B4CC: 08120001                 btst    #$1, (A2)
02B4D0: 6600010A                 bne     $2b5dc
02B4D4: 08030001                 btst    #$1, D3
02B4D8: 661C                     bne     $2b4f6
02B4DA: 0C6A00280022             cmpi.w  #$28, ($22,A2)
02B4E0: 6514                     bcs     $2b4f6
02B4E2: 3F3C0075                 move.w  #$75, -(A7)
02B4E6: 4EB81886                 jsr     $1886.w
02B4EA: 548F                     addq.l  #2, A7
02B4EC: 3F3C0056                 move.w  #$56, -(A7)
02B4F0: 4EB81886                 jsr     $1886.w
02B4F4: 548F                     addq.l  #2, A7
02B4F6: 08EA00010001             bset    #$1, ($1,A2)
02B4FC: 064400D8                 addi.w  #$d8, D4
02B500: B044                     cmp.w   D4, D0
02B502: 6D04                     blt     $2b508
02B504: 3004                     move.w  D4, D0
02B506: 6030                     bra     $2b538
02B508: 4444                     neg.w   D4
02B50A: B044                     cmp.w   D4, D0
02B50C: 6E04                     bgt     $2b512
02B50E: 3004                     move.w  D4, D0
02B510: 6026                     bra     $2b538
02B512: 08030001                 btst    #$1, D3
02B516: 6708                     beq     $2b520
02B518: 0C6A000A0022             cmpi.w  #$a, ($22,A2)
02B51E: 633E                     bls     $2b55e
02B520: 302A0022                 move.w  ($22,A2), D0
02B524: E448                     lsr.w   #2, D0
02B526: 916A0022                 sub.w   D0, ($22,A2)
02B52A: E448                     lsr.w   #2, D0
02B52C: 916A0022                 sub.w   D0, ($22,A2)
02B530: 0C6A00120022             cmpi.w  #$12, ($22,A2)
02B536: 622C                     bhi     $2b564
02B538: 442A0021                 neg.b   ($21,A2)
02B53C: 062A00800021             addi.b  #-$80, ($21,A2)
02B542: 42AA002C                 clr.l   ($2c,A2)
02B546: 02120040                 andi.b  #$40, (A2)
02B54A: 426D06C8                 clr.w   ($6c8,A5)
02B54E: 0C6A000A0022             cmpi.w  #$a, ($22,A2)
02B554: 6308                     bls     $2b55e
02B556: 357C000A0022             move.w  #$a, ($22,A2)
02B55C: 6006                     bra     $2b564
02B55E: 357C00090022             move.w  #$9, ($22,A2)
02B564: 4EBA01EC                 jsr     ($1ec,PC) ; ($2b752)
02B568: 0C410D00                 cmpi.w  #$d00, D1
02B56C: 6220                     bhi     $2b58e
02B56E: 357C0D010008             move.w  #$d01, ($8,A2)
02B574: 442A0021                 neg.b   ($21,A2)
02B578: 322A0022                 move.w  ($22,A2), D1
02B57C: E449                     lsr.w   #2, D1
02B57E: 35410022                 move.w  D1, ($22,A2)
02B582: 3F3C0075                 move.w  #$75, -(A7)
02B586: 4EB81886                 jsr     $1886.w
02B58A: 548F                     addq.l  #2, A7
02B58C: 6024                     bra     $2b5b2
02B58E: 0C411300                 cmpi.w  #$1300, D1
02B592: 651E                     bcs     $2b5b2
02B594: 357C12FF0008             move.w  #$12ff, ($8,A2)
02B59A: 442A0021                 neg.b   ($21,A2)
02B59E: 322A0022                 move.w  ($22,A2), D1
02B5A2: E449                     lsr.w   #2, D1
02B5A4: 35410022                 move.w  D1, ($22,A2)
02B5A8: 3F3C0075                 move.w  #$75, -(A7)
02B5AC: 4EB81886                 jsr     $1886.w
02B5B0: 548F                     addq.l  #2, A7
02B5B2: 0C420280                 cmpi.w  #$280, D2
02B5B6: 651C                     bcs     $2b5d4
02B5B8: 357C0280000A             move.w  #$280, ($a,A2)
02B5BE: 322A0022                 move.w  ($22,A2), D1
02B5C2: E449                     lsr.w   #2, D1
02B5C4: 35410022                 move.w  D1, ($22,A2)
02B5C8: 302A002C                 move.w  ($2c,A2), D0
02B5CC: 4440                     neg.w   D0
02B5CE: E240                     asr.w   #1, D0
02B5D0: 3540002C                 move.w  D0, ($2c,A2)
02B5D4: 002A00A00001             ori.b   #$a0, ($1,A2)
02B5DA: 4E75                     rts
02B5DC: 08030001                 btst    #$1, D3
02B5E0: 6614                     bne     $2b5f6
02B5E2: 3F3C0044                 move.w  #$44, -(A7)
02B5E6: 4EB81886                 jsr     $1886.w
02B5EA: 548F                     addq.l  #2, A7
02B5EC: 302A0022                 move.w  ($22,A2), D0
02B5F0: E240                     asr.w   #1, D0
02B5F2: 916A0022                 sub.w   D0, ($22,A2)
02B5F6: 08EA00010001             bset    #$1, ($1,A2)
02B5FC: 0C402200                 cmpi.w  #$2200, D0
02B600: 6D08                     blt     $2b60a
02B602: 357C22000006             move.w  #$2200, ($6,A2)
02B608: 600C                     bra     $2b616
02B60A: 0C40DE00                 cmpi.w  #-$2200, D0
02B60E: 6E1E                     bgt     $2b62e
02B610: 357CDE000006             move.w  #$de00, ($6,A2)
02B616: 426A0022                 clr.w   ($22,A2)
02B61A: 02524020                 andi.w  #$4020, (A2)
02B61E: 426D06C8                 clr.w   ($6c8,A5)
02B622: 3F3C0050                 move.w  #$50, -(A7)
02B626: 4EB81886                 jsr     $1886.w
02B62A: 548F                     addq.l  #2, A7
02B62C: 4E75                     rts
02B62E: 4EBA01D6                 jsr     ($1d6,PC) ; ($2b806)
02B632: 4E75                     rts
02B634: 06401CE8                 addi.w  #$1ce8, D0
02B638: 0C4039D0                 cmpi.w  #$39d0, D0
02B63C: 625C                     bhi     $2b69a
02B63E: 0C410D00                 cmpi.w  #$d00, D1
02B642: 6556                     bcs     $2b69a
02B644: 0C411300                 cmpi.w  #$1300, D1
02B648: 6250                     bhi     $2b69a
02B64A: 0C420280                 cmpi.w  #$280, D2
02B64E: 624A                     bhi     $2b69a
02B650: 0C410D40                 cmpi.w  #$d40, D1
02B654: 6216                     bhi     $2b66c
02B656: 357C0CFF0008             move.w  #$cff, ($8,A2)
02B65C: 442A0021                 neg.b   ($21,A2)
02B660: 322A0022                 move.w  ($22,A2), D1
02B664: E449                     lsr.w   #2, D1
02B666: 35410022                 move.w  D1, ($22,A2)
02B66A: 602E                     bra     $2b69a
02B66C: 0C4112C0                 cmpi.w  #$12c0, D1
02B670: 6516                     bcs     $2b688
02B672: 357C13010008             move.w  #$1301, ($8,A2)
02B678: 442A0021                 neg.b   ($21,A2)
02B67C: 322A0022                 move.w  ($22,A2), D1
02B680: E449                     lsr.w   #2, D1
02B682: 35410022                 move.w  D1, ($22,A2)
02B686: 6012                     bra     $2b69a
02B688: 357C0281000A             move.w  #$281, ($a,A2)
02B68E: 302A002C                 move.w  ($2c,A2), D0
02B692: 4440                     neg.w   D0
02B694: E240                     asr.w   #1, D0
02B696: 3540002C                 move.w  D0, ($2c,A2)
02B69A: 08EA00050001             bset    #$5, ($1,A2)
02B6A0: 4E75                     rts
02B6A2: 04410280                 subi.w  #$280, D1
02B6A6: 0C411B00                 cmpi.w  #$1b00, D1
02B6AA: 6342                     bls     $2b6ee
02B6AC: 08EA00060001             bset    #$6, ($1,A2)
02B6B2: 06410280                 addi.w  #$280, D1
02B6B6: 0C410000                 cmpi.w  #$0, D1
02B6BA: 6E08                     bgt     $2b6c4
02B6BC: 357C00000008             move.w  #$0, ($8,A2)
02B6C2: 600C                     bra     $2b6d0
02B6C4: 0C412000                 cmpi.w  #$2000, D1
02B6C8: 6D14                     blt     $2b6de
02B6CA: 357C20000008             move.w  #$2000, ($8,A2)
02B6D0: 302A0022                 move.w  ($22,A2), D0
02B6D4: E448                     lsr.w   #2, D0
02B6D6: 35400022                 move.w  D0, ($22,A2)
02B6DA: 442A0021                 neg.b   ($21,A2)
02B6DE: 4A6D0090                 tst.w   ($90,A5)
02B6E2: 660A                     bne     $2b6ee
02B6E4: 4AAD0158                 tst.l   ($158,A5)
02B6E8: 6704                     beq     $2b6ee
02B6EA: 7004                     moveq   #$4, D0
02B6EC: 6042                     bra     $2b730
02B6EE: 4CAA00030006             movem.w ($6,A2), D0-D1
02B6F4: 06401800                 addi.w  #$1800, D0
02B6F8: 0C403000                 cmpi.w  #$3000, D0
02B6FC: 6310                     bls     $2b70e
02B6FE: 04410B80                 subi.w  #$b80, D1
02B702: 0C410900                 cmpi.w  #$900, D1
02B706: 6206                     bhi     $2b70e
02B708: 08EA00030001             bset    #$3, ($1,A2)
02B70E: 4CAA00030006             movem.w ($6,A2), D0-D1
02B714: 06401400                 addi.w  #$1400, D0
02B718: 0C402800                 cmpi.w  #$2800, D0
02B71C: 6310                     bls     $2b72e
02B71E: 04410700                 subi.w  #$700, D1
02B722: 0C411200                 cmpi.w  #$1200, D1
02B726: 6206                     bhi     $2b72e
02B728: 08EA00040001             bset    #$4, ($1,A2)
02B72E: 4E75                     rts
02B730: 206D1B8E                 movea.l ($1b8e,A5), A0
02B734: 2B481B8A                 move.l  A0, ($1b8a,A5)
02B738: 08100000                 btst    #$0, (A0)
02B73C: 660A                     bne     $2b748
02B73E: 08920006                 bclr    #$6, (A2)
02B742: 4EF900005514             jmp     $5514.l
02B748: 08D20006                 bset    #$6, (A2)
02B74C: 4EF900005514             jmp     $5514.l

; ROM DATA 0x02b8ec..0x02b90c exclusive: Zestien netdieptes
; SHA256 3ca8dbc6a2167eac5c1e832bf5408eed02194faa65094f590b8340dfec9f07f1
02B8EC: 1D061D041D021D001CFE1CFC1CFA1CF8 dc.w $1D06, $1D04, $1D02, $1D00, $1CFE, $1CFC, $1CFA, $1CF8
02B8FC: 1CF61CF41CF21CF01CEE1CEC1CEA1CE8 dc.w $1CF6, $1CF4, $1CF2, $1CF0, $1CEE, $1CEC, $1CEA, $1CE8
