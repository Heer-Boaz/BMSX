02FB9A: 4A2B 0016      tst.b   ($16,A3)
02FB9E: 6700 02DA      beq     $2fe7a
02FBA2: 082A 0002 0001 btst    #$2, ($1,A2)
02FBA8: 6700 02D0      beq     $2fe7a
02FBAC: 4A2D 3B48      tst.b   ($3b48,A5)
02FBB0: 6B00 02C8      bmi     $2fe7a
02FBB4: 122A 0029      move.b  ($29,A2), D1
02FBB8: 0801 0004      btst    #$4, D1
02FBBC: 6708           beq     $2fbc6
02FBBE: 0801 0005      btst    #$5, D1
02FBC2: 6600 02B6      bne     $2fe7a
02FBC6: 1001           move.b  D1, D0
02FBC8: 0240 000F      andi.w  #$f, D0
02FBCC: 303B 0320 FFA8 move.w  (-$58,PC,D0.w*2), D0
02FBD2: 6B00 02A6      bmi     $2fe7a
02FBD6: 4A6D 1B88      tst.w   ($1b88,A5)
02FBDA: 6A0A           bpl     $2fbe6
02FBDC: 0C6D 0000 3B74 cmpi.w  #$0, ($3b74,A5)
02FBE2: 6E00 0296      bgt     $2fe7a
02FBE6: 4A2B 0018      tst.b   ($18,A3)
02FBEA: 6608           bne     $2fbf4
02FBEC: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FBF2: 623E           bhi     $2fc32
02FBF4: 0C6D 0210 3BBC cmpi.w  #$210, ($3bbc,A5)
02FBFA: 6E36           bgt     $2fc32
02FBFC: 0C6D 0050 3BBC cmpi.w  #$50, ($3bbc,A5)
02FC02: 6D2E           blt     $2fc32
02FC04: 342A 0070      move.w  ($70,A2), D2
02FC08: 9440           sub.w   D0, D2
02FC0A: 0602 0020      addi.b  #$20, D2
02FC0E: 0C02 0040      cmpi.b  #$40, D2
02FC12: 621E           bhi     $2fc32
02FC14: 3540 005C      move.w  D0, ($5c,A2)
02FC18: 0801 0004      btst    #$4, D1
02FC1C: 670A           beq     $2fc28
02FC1E: 4EB9 0003 1818 jsr     $31818.l
02FC24: 6000 0258      bra     $2fe7e
02FC28: 4EB9 0003 1810 jsr     $31810.l
02FC2E: 6000 024E      bra     $2fe7e
02FC32: 4A2B 0018      tst.b   ($18,A3)
02FC36: 6608           bne     $2fc40
02FC38: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FC3E: 623E           bhi     $2fc7e
02FC40: 0C6D 0250 3BBC cmpi.w  #$250, ($3bbc,A5)
02FC46: 6E36           bgt     $2fc7e
02FC48: 0C6D 00A0 3BBC cmpi.w  #$a0, ($3bbc,A5)
02FC4E: 6D2E           blt     $2fc7e
02FC50: 342A 0070      move.w  ($70,A2), D2
02FC54: 9440           sub.w   D0, D2
02FC56: 0602 0020      addi.b  #$20, D2
02FC5A: 0C02 0040      cmpi.b  #$40, D2
02FC5E: 621E           bhi     $2fc7e
02FC60: 3540 005C      move.w  D0, ($5c,A2)
02FC64: 0801 0004      btst    #$4, D1
02FC68: 670A           beq     $2fc74
02FC6A: 4EB9 0003 19D6 jsr     $319d6.l
02FC70: 6000 020C      bra     $2fe7e
02FC74: 4EB9 0003 19CE jsr     $319ce.l
02FC7A: 6000 0202      bra     $2fe7e
02FC7E: 4A2B 0018      tst.b   ($18,A3)
02FC82: 6608           bne     $2fc8c
02FC84: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FC8A: 625E           bhi     $2fcea
02FC8C: 0C6D 0250 3BBC cmpi.w  #$250, ($3bbc,A5)
02FC92: 6E56           bgt     $2fcea
02FC94: 0C6D 0050 3BBC cmpi.w  #$50, ($3bbc,A5)
02FC9A: 6D4E           blt     $2fcea
02FC9C: 342A 0070      move.w  ($70,A2), D2
02FCA0: 9440           sub.w   D0, D2
02FCA2: 0602 00A0      addi.b  #-$60, D2
02FCA6: 0C02 0040      cmpi.b  #$40, D2
02FCAA: 623E           bhi     $2fcea
02FCAC: 3540 005C      move.w  D0, ($5c,A2)
02FCB0: 0801 0004      btst    #$4, D1
02FCB4: 671A           beq     $2fcd0
02FCB6: 0812 0001      btst    #$1, (A2)
02FCBA: 660A           bne     $2fcc6
02FCBC: 4EB9 0003 1C5A jsr     $31c5a.l
02FCC2: 6000 01BA      bra     $2fe7e
02FCC6: 4EB9 0003 24A2 jsr     $324a2.l
02FCCC: 6000 01B0      bra     $2fe7e
02FCD0: 0812 0001      btst    #$1, (A2)
02FCD4: 660A           bne     $2fce0
02FCD6: 4EB9 0003 1C52 jsr     $31c52.l
02FCDC: 6000 01A0      bra     $2fe7e
02FCE0: 4EB9 0003 249A jsr     $3249a.l
02FCE6: 6000 0196      bra     $2fe7e
02FCEA: 4A2B 0018      tst.b   ($18,A3)
02FCEE: 6608           bne     $2fcf8
02FCF0: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FCF6: 624C           bhi     $2fd44
02FCF8: 0C6D 0250 3BBC cmpi.w  #$250, ($3bbc,A5)
02FCFE: 6E44           bgt     $2fd44
02FD00: 0C6D 0180 3BBC cmpi.w  #$180, ($3bbc,A5)
02FD06: 6D3C           blt     $2fd44
02FD08: 342A 0070      move.w  ($70,A2), D2
02FD0C: 9440           sub.w   D0, D2
02FD0E: 0C02 0020      cmpi.b  #$20, D2
02FD12: 6530           bcs     $2fd44
02FD14: 0C02 0060      cmpi.b  #$60, D2
02FD18: 630C           bls     $2fd26
02FD1A: 0C02 00A0      cmpi.b  #-$60, D2
02FD1E: 6524           bcs     $2fd44
02FD20: 0C02 00E0      cmpi.b  #-$20, D2
02FD24: 621E           bhi     $2fd44
02FD26: 3540 005C      move.w  D0, ($5c,A2)
02FD2A: 0801 0004      btst    #$4, D1
02FD2E: 670A           beq     $2fd3a
02FD30: 4EB9 0003 1F1E jsr     $31f1e.l
02FD36: 6000 0146      bra     $2fe7e
02FD3A: 4EB9 0003 1F16 jsr     $31f16.l
02FD40: 6000 013C      bra     $2fe7e
02FD44: 4A2B 0018      tst.b   ($18,A3)
02FD48: 6608           bne     $2fd52
02FD4A: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FD50: 626E           bhi     $2fdc0
02FD52: 0C6D 0210 3BBC cmpi.w  #$210, ($3bbc,A5)
02FD58: 6E66           bgt     $2fdc0
02FD5A: 0C6D 0030 3BBC cmpi.w  #$30, ($3bbc,A5)
02FD60: 6D5E           blt     $2fdc0
02FD62: 342A 0070      move.w  ($70,A2), D2
02FD66: 9440           sub.w   D0, D2
02FD68: 0C02 0020      cmpi.b  #$20, D2
02FD6C: 6552           bcs     $2fdc0
02FD6E: 0C02 0060      cmpi.b  #$60, D2
02FD72: 632E           bls     $2fda2
02FD74: 0C02 00A0      cmpi.b  #-$60, D2
02FD78: 6500 0046      bcs     $2fdc0
02FD7C: 0C02 00E0      cmpi.b  #-$20, D2
02FD80: 6200 003E      bhi     $2fdc0
02FD84: 3540 005C      move.w  D0, ($5c,A2)
02FD88: 0801 0004      btst    #$4, D1
02FD8C: 670A           beq     $2fd98
02FD8E: 4EB9 0003 2276 jsr     $32276.l
02FD94: 6000 00E8      bra     $2fe7e
02FD98: 4EB9 0003 226E jsr     $3226e.l
02FD9E: 6000 00DE      bra     $2fe7e
02FDA2: 3540 005C      move.w  D0, ($5c,A2)
02FDA6: 0801 0004      btst    #$4, D1
02FDAA: 670A           beq     $2fdb6
02FDAC: 4EB9 0003 2266 jsr     $32266.l
02FDB2: 6000 00CA      bra     $2fe7e
02FDB6: 4EB9 0003 225E jsr     $3225e.l
02FDBC: 6000 00C0      bra     $2fe7e
02FDC0: 342D 3B68      move.w  ($3b68,A5), D2
02FDC4: 9400           sub.b   D0, D2
02FDC6: 0602 000C      addi.b  #$c, D2
02FDCA: 0C02 0018      cmpi.b  #$18, D2
02FDCE: 6500 00AA      bcs     $2fe7a
02FDD2: 0C00 0020      cmpi.b  #$20, D0
02FDD6: 6316           bls     $2fdee
02FDD8: 0C00 0060      cmpi.b  #$60, D0
02FDDC: 6500 009C      bcs     $2fe7a
02FDE0: 0C00 00A0      cmpi.b  #-$60, D0
02FDE4: 6308           bls     $2fdee
02FDE6: 0C00 00E0      cmpi.b  #-$20, D0
02FDEA: 6500 008E      bcs     $2fe7a
02FDEE: 0C6D 0170 3BBC cmpi.w  #$170, ($3bbc,A5)
02FDF4: 6E00 0084      bgt     $2fe7a
02FDF8: 0C6D 0008 3BBC cmpi.w  #$8, ($3bbc,A5)
02FDFE: 6D7A           blt     $2fe7a
02FE00: 0C6A 00A0 0076 cmpi.w  #$a0, ($76,A2)
02FE06: 6572           bcs     $2fe7a
02FE08: 342A 0074      move.w  ($74,A2), D2
02FE0C: 9400           sub.b   D0, D2
02FE0E: E80A           lsr.b   #4, D2
02FE10: 343B 2320 0048 move.w  ($48,PC,D2.w*2), D2
02FE16: B46A 0076      cmp.w   ($76,A2), D2
02FE1A: 655E           bcs     $2fe7a
02FE1C: 3540 005C      move.w  D0, ($5c,A2)
02FE20: 0801 0004      btst    #$4, D1
02FE24: 671A           beq     $2fe40
02FE26: 0812 0001      btst    #$1, (A2)
02FE2A: 660A           bne     $2fe36
02FE2C: 4EB9 0003 2722 jsr     $32722.l
02FE32: 6000 004A      bra     $2fe7e
02FE36: 4EB9 0003 29BA jsr     $329ba.l
02FE3C: 6000 0040      bra     $2fe7e
02FE40: 0812 0001      btst    #$1, (A2)
02FE44: 660A           bne     $2fe50
02FE46: 4EB9 0003 271A jsr     $3271a.l
02FE4C: 6000 0030      bra     $2fe7e
02FE50: 4EB9 0003 29B2 jsr     $329b2.l
02FE56: 6000 0026      bra     $2fe7e
