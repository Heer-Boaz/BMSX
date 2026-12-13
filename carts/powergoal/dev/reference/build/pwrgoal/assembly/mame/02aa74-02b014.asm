02AA74: 4A6D 0090           tst.w   ($90,A5)
02AA78: 6600 0190           bne     $2ac0a
02AA7C: 4A12                tst.b   (A2)
02AA7E: 6B00 018A           bmi     $2ac0a
02AA82: 0C6A 0008 003C      cmpi.w  #$8, ($3c,A2)
02AA88: 6500 0180           bcs     $2ac0a
02AA8C: 41ED 23C8           lea     ($23c8,A5), A0
02AA90: 4EBA 000A           jsr     ($a,PC) ; ($2aa9c)
02AA94: 6702                beq     $2aa98
02AA96: 4E75                rts
02AA98: 41ED 2EC8           lea     ($2ec8,A5), A0
02AA9C: 7409                moveq   #$9, D2
02AA9E: 1612                move.b  (A2), D3
02AAA0: 382A 000A           move.w  ($a,A2), D4
02AAA4: 3A2A 0022           move.w  ($22,A2), D5
02AAA8: 3010                move.w  (A0), D0
02AAAA: 0240 A041           andi.w  #$a041, D0
02AAAE: 0C40 0001           cmpi.w  #$1, D0
02AAB2: 6600 014E           bne     $2ac02
02AAB6: 3004                move.w  D4, D0
02AAB8: 9068 000A           sub.w   ($a,A0), D0
02AABC: 0C40 01C0           cmpi.w  #$1c0, D0
02AAC0: 6200 0140           bhi     $2ac02
02AAC4: 0803 0000           btst    #$0, D3
02AAC8: 6706                beq     $2aad0
02AACA: 303C 0180           move.w  #$180, D0
02AACE: 6024                bra     $2aaf4
02AAD0: 0803 0006           btst    #$6, D3
02AAD4: 56C0                sne     D0
02AAD6: 0810 0000           btst    #$0, (A0)
02AADA: 56C1                sne     D1
02AADC: B101                eor.b   D0, D1
02AADE: 6706                beq     $2aae6
02AAE0: 303C 0080           move.w  #$80, D0
02AAE4: 600E                bra     $2aaf4
02AAE6: 303C 00A0           move.w  #$a0, D0
02AAEA: 0C45 0028           cmpi.w  #$28, D5
02AAEE: 6304                bls     $2aaf4
02AAF0: 303C 00B0           move.w  #$b0, D0
02AAF4: B068 0072           cmp.w   ($72,A0), D0
02AAF8: 6500 0108           bcs     $2ac02
02AAFC: 0C45 0010           cmpi.w  #$10, D5
02AB00: 620A                bhi     $2ab0c
02AB02: 3568 005E 0020      move.w  ($5e,A0), ($20,A2)
02AB08: 6000 00B8           bra     $2abc2
02AB0C: 0812 0000           btst    #$0, (A2)
02AB10: 6600 00C6           bne     $2abd8
02AB14: 4A01                tst.b   D1
02AB16: 6700 007E           beq     $2ab96
02AB1A: 302A 003E           move.w  ($3e,A2), D0
02AB1E: 6B76                bmi     $2ab96
02AB20: 322D E860           move.w  (-$17a0,A5), D1
02AB24: 0241 000F           andi.w  #$f, D1
02AB28: D228 0047           add.b   ($47,A0), D1
02AB2C: B240                cmp.w   D0, D1
02AB2E: 6466                bcc     $2ab96
02AB30: 0C45 0022           cmpi.w  #$22, D5
02AB34: 6360                bls     $2ab96
02AB36: 082D 0000 E860      btst    #$0, (-$17a0,A5)
02AB3C: 6658                bne     $2ab96
02AB3E: 08E8 0002 003D      bset    #$2, ($3d,A0)
02AB44: 302A 0020           move.w  ($20,A2), D0
02AB48: 0600 0080           addi.b  #-$80, D0
02AB4C: 3140 005E           move.w  D0, ($5e,A0)
02AB50: 3F28 0022           move.w  ($22,A0), -(A7)
02AB54: 4EB8 0B8A           jsr     $b8a.w
02AB58: 544F                addq.w  #2, A7
02AB5A: 3F3C 006F           move.w  #$6f, -(A7)
02AB5E: 4EB8 1886           jsr     $1886.w
02AB62: 548F                addq.l  #2, A7
02AB64: 2B48 1B8E           move.l  A0, ($1b8e,A5)
02AB68: 7000                moveq   #$0, D0
02AB6A: 102D E860           move.b  (-$17a0,A5), D0
02AB6E: 7200                moveq   #$0, D1
02AB70: 122D E861           move.b  (-$179f,A5), D1
02AB74: 0641 01A0           addi.w  #$1a0, D1
02AB78: 3405                move.w  D5, D2
02AB7A: E44A                lsr.w   #2, D2
02AB7C: 0C42 000C           cmpi.w  #$c, D2
02AB80: 6206                bhi     $2ab88
02AB82: 740C                moveq   #$c, D2
02AB84: 0441 0060           subi.w  #$60, D1
02AB88: 4EBA 062E           jsr     ($62e,PC) ; ($2b1b8)
02AB8C: 3B7C 0008 0836      move.w  #$8, ($836,A5)
02AB92: 70FF                moveq   #-$1, D0
02AB94: 4E75                rts
02AB96: 08E8 0001 003D      bset    #$1, ($3d,A0)
02AB9C: 4A6D 1B88           tst.w   ($1b88,A5)
02ABA0: 6A06                bpl     $2aba8
02ABA2: 0C45 0024           cmpi.w  #$24, D5
02ABA6: 6310                bls     $2abb8
02ABA8: 302A 0020           move.w  ($20,A2), D0
02ABAC: 0600 0080           addi.b  #-$80, D0
02ABB0: 3140 005E           move.w  D0, ($5e,A0)
02ABB4: 3140 005C           move.w  D0, ($5c,A0)
02ABB8: 3F28 0022           move.w  ($22,A0), -(A7)
02ABBC: 4EB8 0B8A           jsr     $b8a.w
02ABC0: 544F                addq.w  #2, A7
02ABC2: 224A                movea.l A2, A1
02ABC4: 2448                movea.l A0, A2
02ABC6: 4EBA 0662           jsr     ($662,PC) ; ($2b22a)
02ABCA: 2449                movea.l A1, A2
02ABCC: 426A 0022           clr.w   ($22,A2)
02ABD0: 42AA 002C           clr.l   ($2c,A2)
02ABD4: 70FF                moveq   #-$1, D0
02ABD6: 4E75                rts
02ABD8: 4A01                tst.b   D1
02ABDA: 672E                beq     $2ac0a
02ABDC: 08E8 0002 003D      bset    #$2, ($3d,A0)
02ABE2: 302A 0020           move.w  ($20,A2), D0
02ABE6: 0600 0080           addi.b  #-$80, D0
02ABEA: 3140 005E           move.w  D0, ($5e,A0)
02ABEE: 3F28 0022           move.w  ($22,A0), -(A7)
02ABF2: 4EB8 0B8A           jsr     $b8a.w
02ABF6: 544F                addq.w  #2, A7
02ABF8: 3F3C 006F           move.w  #$6f, -(A7)
02ABFC: 4EB8 1886           jsr     $1886.w
02AC00: 548F                addq.l  #2, A7
02AC02: 41E8 0100           lea     ($100,A0), A0
02AC06: 51CA FEA0           dbra    D2, $2aaa8
02AC0A: 7000                moveq   #$0, D0
02AC0C: 4E75                rts
02AC0E: 4A6D 0090           tst.w   ($90,A5)
02AC12: 6600 00CC           bne     $2ace0
02AC16: 082D 0006 3AC8      btst    #$6, ($3ac8,A5)
02AC1C: 6600 00C2           bne     $2ace0
02AC20: 082D 0005 3AC8      btst    #$5, ($3ac8,A5)
02AC26: 6600 00B8           bne     $2ace0
02AC2A: 0C6A 0008 0022      cmpi.w  #$8, ($22,A2)
02AC30: 6300 00AE           bls     $2ace0
02AC34: 302A 000A           move.w  ($a,A2), D0
02AC38: 906D 3AD2           sub.w   ($3ad2,A5), D0
02AC3C: 0C40 0180           cmpi.w  #$180, D0
02AC40: 6200 009E           bhi     $2ace0
02AC44: 4CAA 0003 0006      movem.w ($6,A2), D0-D1
02AC4A: 906D 3ACE           sub.w   ($3ace,A5), D0
02AC4E: 926D 3AD0           sub.w   ($3ad0,A5), D1
02AC52: 4EBA 0FC8           jsr     ($fc8,PC) ; ($2bc1c)
02AC56: 0C41 0048           cmpi.w  #$48, D1
02AC5A: 6200 0084           bhi     $2ace0
02AC5E: 3F3C 0024           move.w  #$24, -(A7)
02AC62: 4EB8 0B8A           jsr     $b8a.w
02AC66: 544F                addq.w  #2, A7
02AC68: 6576                bcs     $2ace0
02AC6A: 4A12                tst.b   (A2)
02AC6C: 6B5C                bmi     $2acca
02AC6E: 3B6A 0020 3AEC      move.w  ($20,A2), ($3aec,A5)
02AC74: 3B6A 0022 3AEE      move.w  ($22,A2), ($3aee,A5)
02AC7A: 0812 0000           btst    #$0, (A2)
02AC7E: 660A                bne     $2ac8a
02AC80: 102D E860           move.b  (-$17a0,A5), D0
02AC84: 0200 0003           andi.b  #$3, D0
02AC88: 6708                beq     $2ac92
02AC8A: 08ED 0005 3AC8      bset    #$5, ($3ac8,A5)
02AC90: 604A                bra     $2acdc
02AC92: 3F3C 006F           move.w  #$6f, -(A7)
02AC96: 4EB8 1886           jsr     $1886.w
02AC9A: 548F                addq.l  #2, A7
02AC9C: 08ED 0006 3AC8      bset    #$6, ($3ac8,A5)
02ACA2: 7000                moveq   #$0, D0
02ACA4: 102D E860           move.b  (-$17a0,A5), D0
02ACA8: 7200                moveq   #$0, D1
02ACAA: 122D E861           move.b  (-$179f,A5), D1
02ACAE: 0641 01C0           addi.w  #$1c0, D1
02ACB2: 342A 0022           move.w  ($22,A2), D2
02ACB6: E44A                lsr.w   #2, D2
02ACB8: 0C42 000C           cmpi.w  #$c, D2
02ACBC: 6206                bhi     $2acc4
02ACBE: 740C                moveq   #$c, D2
02ACC0: 0441 0060           subi.w  #$60, D1
02ACC4: 4EBA 04F2           jsr     ($4f2,PC) ; ($2b1b8)
02ACC8: 6012                bra     $2acdc
02ACCA: 08ED 0006 3AC8      bset    #$6, ($3ac8,A5)
02ACD0: 3B6A 0020 3AEC      move.w  ($20,A2), ($3aec,A5)
02ACD6: 3B6A 0022 3AEE      move.w  ($22,A2), ($3aee,A5)
02ACDC: 70FF                moveq   #-$1, D0
02ACDE: 4E75                rts
02ACE0: 7000                moveq   #$0, D0
02ACE2: 4E75                rts
02ACE4: 242A 002C           move.l  ($2c,A2), D2
02ACE8: 4CAA 0038 0006      movem.w ($6,A2), D3-D5
02ACEE: 3C2A 0020           move.w  ($20,A2), D6
02ACF2: 3E2A 0022           move.w  ($22,A2), D7
02ACF6: 306A 003C           movea.w ($3c,A2), A0
02ACFA: 102A 0082           move.b  ($82,A2), D0
02ACFE: 3240                movea.w D0, A1
02AD00: 4EBA 004C           jsr     ($4c,PC) ; ($2ad4e)
02AD04: 4A45                tst.w   D5
02AD06: 6610                bne     $2ad18
02AD08: 3B7C FFFF 1B88      move.w  #$ffff, ($1b88,A5)
02AD0E: 357C FFFF 003E      move.w  #$ffff, ($3e,A2)
02AD14: 51EA 0082           sf      ($82,A2)
02AD18: 3540 0024           move.w  D0, ($24,A2)
02AD1C: 3541 0028           move.w  D1, ($28,A2)
02AD20: 2542 002C           move.l  D2, ($2c,A2)
02AD24: 48AA 0038 0006      movem.w D3-D5, ($6,A2)
02AD2A: 3546 0020           move.w  D6, ($20,A2)
02AD2E: 3547 0022           move.w  D7, ($22,A2)
02AD32: 700A                moveq   #$a, D0
02AD34: 47EA 0040           lea     ($40,A2), A3
02AD38: 3840                movea.w D0, A4
02AD3A: 5248                addq.w  #1, A0
02AD3C: 4EBA 0010           jsr     ($10,PC) ; ($2ad4e)
02AD40: 36C3                move.w  D3, (A3)+
02AD42: 36C4                move.w  D4, (A3)+
02AD44: 36C5                move.w  D5, (A3)+
02AD46: 300C                move.w  A4, D0
02AD48: 5340                subq.w  #1, D0
02AD4A: 6AEC                bpl     $2ad38
02AD4C: 4E75                rts
02AD4E: 082D 0000 3B48      btst    #$0, ($3b48,A5)
02AD54: 6664                bne     $2adba
02AD56: 0682 FFFE 4000      addi.l  #-$1c000, D2
02AD5C: 4842                swap    D2
02AD5E: DA42                add.w   D2, D5
02AD60: 4842                swap    D2
02AD62: 4A45                tst.w   D5
02AD64: 6A48                bpl     $2adae
02AD66: 7A00                moveq   #$0, D5
02AD68: 3245                movea.w D5, A1
02AD6A: 0C82 FFF4 0000      cmpi.l  #-$c0000, D2
02AD70: 6D04                blt     $2ad76
02AD72: 7400                moveq   #$0, D2
02AD74: 6004                bra     $2ad7a
02AD76: 4482                neg.l   D2
02AD78: E282                asr.l   #1, D2
02AD7A: 082D 0001 3B49      btst    #$1, ($3b49,A5)
02AD80: 6638                bne     $2adba
02AD82: 3007                move.w  D7, D0
02AD84: 6742                beq     $2adc8
02AD86: 4A2D 3B48           tst.b   ($3b48,A5)
02AD8A: 6B06                bmi     $2ad92
02AD8C: 0C40 0020           cmpi.w  #$20, D0
02AD90: 6404                bcc     $2ad96
02AD92: 7001                moveq   #$1, D0
02AD94: 6008                bra     $2ad9e
02AD96: E248                lsr.w   #1, D0
02AD98: 3200                move.w  D0, D1
02AD9A: E449                lsr.w   #2, D1
02AD9C: 9041                sub.w   D1, D0
02AD9E: 9E40                sub.w   D0, D7
02ADA0: 0C47 0002           cmpi.w  #$2, D7
02ADA4: 6414                bcc     $2adba
02ADA6: 7000                moveq   #$0, D0
02ADA8: 7200                moveq   #$0, D1
02ADAA: 7E00                moveq   #$0, D7
02ADAC: 4E75                rts
02ADAE: 3008                move.w  A0, D0
02ADB0: 0240 0003           andi.w  #$3, D0
02ADB4: 6604                bne     $2adba
02ADB6: 3009                move.w  A1, D0
02ADB8: DC00                add.b   D0, D6
02ADBA: 3006                move.w  D6, D0
02ADBC: 3207                move.w  D7, D1
02ADBE: 4EB8 2062           jsr     $2062.w
02ADC2: D640                add.w   D0, D3
02ADC4: D841                add.w   D1, D4
02ADC6: 4E75                rts
02ADC8: 7200                moveq   #$0, D1
02ADCA: 4E75                rts
02ADCC: 48E7 3F40           movem.l D2-D7/A1, -(A7)
02ADD0: 242D 3B74           move.l  ($3b74,A5), D2
02ADD4: 4CAD 0038 3B4E      movem.w ($3b4e,A5), D3-D5
02ADDA: 3C2D 3B68           move.w  ($3b68,A5), D6
02ADDE: 3E2D 3B6A           move.w  ($3b6a,A5), D7
02ADE2: 306D 3B84           movea.w ($3b84,A5), A0
02ADE6: 102D 3BCA           move.b  ($3bca,A5), D0
02ADEA: 3240                movea.w D0, A1
02ADEC: 4EBA FF60           jsr     (-$a0,PC) ; ($2ad4e)
02ADF0: 3B40 3B6C           move.w  D0, ($3b6c,A5)
02ADF4: 3B41 3B70           move.w  D1, ($3b70,A5)
02ADF8: 2B42 3B74           move.l  D2, ($3b74,A5)
02ADFC: 48AD 0038 3B4E      movem.w D3-D5, ($3b4e,A5)
02AE02: 3B46 3B68           move.w  D6, ($3b68,A5)
02AE06: 3B47 3B6A           move.w  D7, ($3b6a,A5)
02AE0A: 700A                moveq   #$a, D0
02AE0C: 41ED 3B88           lea     ($3b88,A5), A0
02AE10: 30C3                move.w  D3, (A0)+
02AE12: 30C4                move.w  D4, (A0)+
02AE14: 30C5                move.w  D5, (A0)+
02AE16: 51C8 FFF8           dbra    D0, $2ae10
02AE1A: 4CDF 02FC           movem.l (A7)+, D2-D7/A1
02AE1E: 4E75                rts
02AE20: 226D 1B8A           movea.l ($1b8a,A5), A1
02AE24: 322A 0020           move.w  ($20,A2), D1
02AE28: 9229 005F           sub.b   ($5f,A1), D1
02AE2C: 6626                bne     $2ae54
02AE2E: 3029 0070           move.w  ($70,A1), D0
02AE32: 9029 005F           sub.b   ($5f,A1), D0
02AE36: 0C00 0018           cmpi.b  #$18, D0
02AE3A: 6310                bls     $2ae4c
02AE3C: 0C00 00E8           cmpi.b  #-$18, D0
02AE40: 640A                bcc     $2ae4c
02AE42: 3569 0070 0020      move.w  ($70,A1), ($20,A2)
02AE48: 1200                move.b  D0, D1
02AE4A: 6008                bra     $2ae54
02AE4C: 0C6A 0040 000A      cmpi.w  #$40, ($a,A2)
02AE52: 634A                bls     $2ae9e
02AE54: 70F8                moveq   #-$8, D0
02AE56: 4A01                tst.b   D1
02AE58: 6A04                bpl     $2ae5e
02AE5A: 4400                neg.b   D0
02AE5C: 4401                neg.b   D1
02AE5E: 426A 0022           clr.w   ($22,A2)
02AE62: 0C01 0008           cmpi.b  #$8, D1
02AE66: 6306                bls     $2ae6e
02AE68: D12A 0021           add.b   D0, ($21,A2)
02AE6C: 6006                bra     $2ae74
02AE6E: 3569 005E 0020      move.w  ($5e,A1), ($20,A2)
02AE74: 302A 0020           move.w  ($20,A2), D0
02AE78: 3229 0072           move.w  ($72,A1), D1
02AE7C: 0441 0018           subi.w  #$18, D1
02AE80: 0C41 0044           cmpi.w  #$44, D1
02AE84: 6E02                bgt     $2ae88
02AE86: 7244                moveq   #$44, D1
02AE88: 4EB8 2062           jsr     $2062.w
02AE8C: D069 0006           add.w   ($6,A1), D0
02AE90: D269 0008           add.w   ($8,A1), D1
02AE94: 48AA 0003 0006      movem.w D0-D1, ($6,A2)
02AE9A: 6000 007C           bra     $2af18
02AE9E: 0C69 0034 0072      cmpi.w  #$34, ($72,A1)
02AEA4: 624A                bhi     $2aef0
02AEA6: 0C6A 0018 000A      cmpi.w  #$18, ($a,A2)
02AEAC: 6220                bhi     $2aece
02AEAE: 426A 000A           clr.w   ($a,A2)
02AEB2: 257C 0006 0000 002C move.l  #$60000, ($2c,A2)
02AEBA: 3029 0088           move.w  ($88,A1), D0
02AEBE: 6754                beq     $2af14
02AEC0: 3200                move.w  D0, D1
02AEC2: E449                lsr.w   #2, D1
02AEC4: D041                add.w   D1, D0
02AEC6: 5840                addq.w  #4, D0
02AEC8: 0C40 0014           cmpi.w  #$14, D0
02AECC: 6408                bcc     $2aed6
02AECE: 7014                moveq   #$14, D0
02AED0: 3540 0022           move.w  D0, ($22,A2)
02AED4: 6042                bra     $2af18
02AED6: 3540 0022           move.w  D0, ($22,A2)
02AEDA: 7000                moveq   #$0, D0
02AEDC: 4CAA 001C 0006      movem.w ($6,A2), D2-D4
02AEE2: 4EB8 52BE           jsr     $52be.w
02AEE6: 6630                bne     $2af18
02AEE8: 316A 0020 000A      move.w  ($20,A2), ($a,A0)
02AEEE: 6028                bra     $2af18
02AEF0: 3029 0088           move.w  ($88,A1), D0
02AEF4: B069 0042           cmp.w   ($42,A1), D0
02AEF8: 6408                bcc     $2af02
02AEFA: 302A 0022           move.w  ($22,A2), D0
02AEFE: E248                lsr.w   #1, D0
02AF00: 6012                bra     $2af14
02AF02: 4A6A 0022           tst.w   ($22,A2)
02AF06: 6710                beq     $2af18
02AF08: 3029 0088           move.w  ($88,A1), D0
02AF0C: B06A 0022           cmp.w   ($22,A2), D0
02AF10: 6306                bls     $2af18
02AF12: 5340                subq.w  #1, D0
02AF14: 3540 0022           move.w  D0, ($22,A2)
02AF18: 0C6A 1C00 0006      cmpi.w  #$1c00, ($6,A2)
02AF1E: 6D18                blt     $2af38
02AF20: 0C69 1C00 0006      cmpi.w  #$1c00, ($6,A1)
02AF26: 6E6C                bgt     $2af94
02AF28: 357C 1C00 0006      move.w  #$1c00, ($6,A2)
02AF2E: 426A 0022           clr.w   ($22,A2)
02AF32: 42AA 002C           clr.l   ($2c,A2)
02AF36: 601E                bra     $2af56
02AF38: 0C6A E400 0006      cmpi.w  #-$1c00, ($6,A2)
02AF3E: 6E16                bgt     $2af56
02AF40: 0C69 E400 0006      cmpi.w  #-$1c00, ($6,A1)
02AF46: 6D4C                blt     $2af94
02AF48: 357C E400 0006      move.w  #$e400, ($6,A2)
02AF4E: 426A 0022           clr.w   ($22,A2)
02AF52: 42AA 002C           clr.l   ($2c,A2)
02AF56: 0C6A 1D80 0008      cmpi.w  #$1d80, ($8,A2)
02AF5C: 6D18                blt     $2af76
02AF5E: 0C69 1D80 0008      cmpi.w  #$1d80, ($8,A1)
02AF64: 6E2E                bgt     $2af94
02AF66: 357C 1D80 0008      move.w  #$1d80, ($8,A2)
02AF6C: 426A 0022           clr.w   ($22,A2)
02AF70: 42AA 002C           clr.l   ($2c,A2)
02AF74: 601E                bra     $2af94
02AF76: 0C6A 0280 0008      cmpi.w  #$280, ($8,A2)
02AF7C: 6E16                bgt     $2af94
02AF7E: 0C69 0280 0008      cmpi.w  #$280, ($8,A1)
02AF84: 6D0E                blt     $2af94
02AF86: 357C 0280 0008      move.w  #$280, ($8,A2)
02AF8C: 426A 0022           clr.w   ($22,A2)
02AF90: 42AA 002C           clr.l   ($2c,A2)
02AF94: 4E75                rts
02AF96: 1B7C 00FF 3BCA      move.b  #$ff, ($3bca,A5)
02AF9C: 600C                bra     $2afaa
02AF9E: 1B7C 0001 3BCA      move.b  #$1, ($3bca,A5)
02AFA4: 6004                bra     $2afaa
02AFA6: 51ED 3BCA           sf      ($3bca,A5)
02AFAA: 3F3C 0069           move.w  #$69, -(A7)
02AFAE: 4EB8 1886           jsr     $1886.w
02AFB2: 548F                addq.l  #2, A7
02AFB4: 08AA 0006 0001      bclr    #$6, ($1,A2)
02AFBA: 022D 0047 3B48      andi.b  #$47, ($3b48,A5)
02AFC0: 08ED 0004 3B48      bset    #$4, ($3b48,A5)
02AFC6: 3B40 2EB8           move.w  D0, ($2eb8,A5)
02AFCA: 3B40 39B8           move.w  D0, ($39b8,A5)
02AFCE: 3B40 3B68           move.w  D0, ($3b68,A5)
02AFD2: 3B41 3B6A           move.w  D1, ($3b6a,A5)
02AFD6: 2B42 3B74           move.l  D2, ($3b74,A5)
02AFDA: 4EB8 2062           jsr     $2062.w
02AFDE: 3B40 3B6C           move.w  D0, ($3b6c,A5)
02AFE2: 3B41 3B70           move.w  D1, ($3b70,A5)
02AFE6: 302D E860           move.w  (-$17a0,A5), D0
02AFEA: 0240 000F           andi.w  #$f, D0
02AFEE: 0640 0018           addi.w  #$18, D0
02AFF2: 7200                moveq   #$0, D1
02AFF4: 122A 004A           move.b  ($4a,A2), D1
02AFF8: D041                add.w   D1, D0
02AFFA: 3B40 3B86           move.w  D0, ($3b86,A5)
02AFFE: 426D 3B84           clr.w   ($3b84,A5)
02B002: 4E75                rts
02B004: 1B7C 00FF 3BCA      move.b  #$ff, ($3bca,A5)
02B00A: 6016                bra     $2b022
02B00C: 1B7C 0001 3BCA      move.b  #$1, ($3bca,A5)
02B012: 600E                bra     $2b022
