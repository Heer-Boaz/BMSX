; powergoal_ai_special
; C: logic/recovered_ai.c :: powergoal_ai_special
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fb6a, 0x02fb9a
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fb6a
02FB6A: 082A00020001             btst    #$2, ($1,A2)
02FB70: 67000308                 beq     $2fe7a
02FB74: 6060                     bra     $2fbd6

; Code interval begins at 0x02fb9a
02FB9A: 4A2B0016                 tst.b   ($16,A3)
02FB9E: 670002DA                 beq     $2fe7a
02FBA2: 082A00020001             btst    #$2, ($1,A2)
02FBA8: 670002D0                 beq     $2fe7a
02FBAC: 4A2D3B48                 tst.b   ($3b48,A5)
02FBB0: 6B0002C8                 bmi     $2fe7a
02FBB4: 122A0029                 move.b  ($29,A2), D1
02FBB8: 08010004                 btst    #$4, D1
02FBBC: 6708                     beq     $2fbc6
02FBBE: 08010005                 btst    #$5, D1
02FBC2: 660002B6                 bne     $2fe7a
02FBC6: 1001                     move.b  D1, D0
02FBC8: 0240000F                 andi.w  #$f, D0
02FBCC: 303B0320FFA8             move.w  (-$58,PC,D0.w*2), D0
02FBD2: 6B0002A6                 bmi     $2fe7a
02FBD6: 4A6D1B88                 tst.w   ($1b88,A5)
02FBDA: 6A0A                     bpl     $2fbe6
02FBDC: 0C6D00003B74             cmpi.w  #$0, ($3b74,A5)
02FBE2: 6E000296                 bgt     $2fe7a
02FBE6: 4A2B0018                 tst.b   ($18,A3)
02FBEA: 6608                     bne     $2fbf4
02FBEC: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FBF2: 623E                     bhi     $2fc32
02FBF4: 0C6D02103BBC             cmpi.w  #$210, ($3bbc,A5)
02FBFA: 6E36                     bgt     $2fc32
02FBFC: 0C6D00503BBC             cmpi.w  #$50, ($3bbc,A5)
02FC02: 6D2E                     blt     $2fc32
02FC04: 342A0070                 move.w  ($70,A2), D2
02FC08: 9440                     sub.w   D0, D2
02FC0A: 06020020                 addi.b  #$20, D2
02FC0E: 0C020040                 cmpi.b  #$40, D2
02FC12: 621E                     bhi     $2fc32
02FC14: 3540005C                 move.w  D0, ($5c,A2)
02FC18: 08010004                 btst    #$4, D1
02FC1C: 670A                     beq     $2fc28
02FC1E: 4EB900031818             jsr     $31818.l
02FC24: 60000258                 bra     $2fe7e
02FC28: 4EB900031810             jsr     $31810.l
02FC2E: 6000024E                 bra     $2fe7e
02FC32: 4A2B0018                 tst.b   ($18,A3)
02FC36: 6608                     bne     $2fc40
02FC38: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FC3E: 623E                     bhi     $2fc7e
02FC40: 0C6D02503BBC             cmpi.w  #$250, ($3bbc,A5)
02FC46: 6E36                     bgt     $2fc7e
02FC48: 0C6D00A03BBC             cmpi.w  #$a0, ($3bbc,A5)
02FC4E: 6D2E                     blt     $2fc7e
02FC50: 342A0070                 move.w  ($70,A2), D2
02FC54: 9440                     sub.w   D0, D2
02FC56: 06020020                 addi.b  #$20, D2
02FC5A: 0C020040                 cmpi.b  #$40, D2
02FC5E: 621E                     bhi     $2fc7e
02FC60: 3540005C                 move.w  D0, ($5c,A2)
02FC64: 08010004                 btst    #$4, D1
02FC68: 670A                     beq     $2fc74
02FC6A: 4EB9000319D6             jsr     $319d6.l
02FC70: 6000020C                 bra     $2fe7e
02FC74: 4EB9000319CE             jsr     $319ce.l
02FC7A: 60000202                 bra     $2fe7e
02FC7E: 4A2B0018                 tst.b   ($18,A3)
02FC82: 6608                     bne     $2fc8c
02FC84: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FC8A: 625E                     bhi     $2fcea
02FC8C: 0C6D02503BBC             cmpi.w  #$250, ($3bbc,A5)
02FC92: 6E56                     bgt     $2fcea
02FC94: 0C6D00503BBC             cmpi.w  #$50, ($3bbc,A5)
02FC9A: 6D4E                     blt     $2fcea
02FC9C: 342A0070                 move.w  ($70,A2), D2
02FCA0: 9440                     sub.w   D0, D2
02FCA2: 060200A0                 addi.b  #-$60, D2
02FCA6: 0C020040                 cmpi.b  #$40, D2
02FCAA: 623E                     bhi     $2fcea
02FCAC: 3540005C                 move.w  D0, ($5c,A2)
02FCB0: 08010004                 btst    #$4, D1
02FCB4: 671A                     beq     $2fcd0
02FCB6: 08120001                 btst    #$1, (A2)
02FCBA: 660A                     bne     $2fcc6
02FCBC: 4EB900031C5A             jsr     $31c5a.l
02FCC2: 600001BA                 bra     $2fe7e
02FCC6: 4EB9000324A2             jsr     $324a2.l
02FCCC: 600001B0                 bra     $2fe7e
02FCD0: 08120001                 btst    #$1, (A2)
02FCD4: 660A                     bne     $2fce0
02FCD6: 4EB900031C52             jsr     $31c52.l
02FCDC: 600001A0                 bra     $2fe7e
02FCE0: 4EB90003249A             jsr     $3249a.l
02FCE6: 60000196                 bra     $2fe7e
02FCEA: 4A2B0018                 tst.b   ($18,A3)
02FCEE: 6608                     bne     $2fcf8
02FCF0: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FCF6: 624C                     bhi     $2fd44
02FCF8: 0C6D02503BBC             cmpi.w  #$250, ($3bbc,A5)
02FCFE: 6E44                     bgt     $2fd44
02FD00: 0C6D01803BBC             cmpi.w  #$180, ($3bbc,A5)
02FD06: 6D3C                     blt     $2fd44
02FD08: 342A0070                 move.w  ($70,A2), D2
02FD0C: 9440                     sub.w   D0, D2
02FD0E: 0C020020                 cmpi.b  #$20, D2
02FD12: 6530                     bcs     $2fd44
02FD14: 0C020060                 cmpi.b  #$60, D2
02FD18: 630C                     bls     $2fd26
02FD1A: 0C0200A0                 cmpi.b  #-$60, D2
02FD1E: 6524                     bcs     $2fd44
02FD20: 0C0200E0                 cmpi.b  #-$20, D2
02FD24: 621E                     bhi     $2fd44
02FD26: 3540005C                 move.w  D0, ($5c,A2)
02FD2A: 08010004                 btst    #$4, D1
02FD2E: 670A                     beq     $2fd3a
02FD30: 4EB900031F1E             jsr     $31f1e.l
02FD36: 60000146                 bra     $2fe7e
02FD3A: 4EB900031F16             jsr     $31f16.l
02FD40: 6000013C                 bra     $2fe7e
02FD44: 4A2B0018                 tst.b   ($18,A3)
02FD48: 6608                     bne     $2fd52
02FD4A: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FD50: 626E                     bhi     $2fdc0
02FD52: 0C6D02103BBC             cmpi.w  #$210, ($3bbc,A5)
02FD58: 6E66                     bgt     $2fdc0
02FD5A: 0C6D00303BBC             cmpi.w  #$30, ($3bbc,A5)
02FD60: 6D5E                     blt     $2fdc0
02FD62: 342A0070                 move.w  ($70,A2), D2
02FD66: 9440                     sub.w   D0, D2
02FD68: 0C020020                 cmpi.b  #$20, D2
02FD6C: 6552                     bcs     $2fdc0
02FD6E: 0C020060                 cmpi.b  #$60, D2
02FD72: 632E                     bls     $2fda2
02FD74: 0C0200A0                 cmpi.b  #-$60, D2
02FD78: 65000046                 bcs     $2fdc0
02FD7C: 0C0200E0                 cmpi.b  #-$20, D2
02FD80: 6200003E                 bhi     $2fdc0
02FD84: 3540005C                 move.w  D0, ($5c,A2)
02FD88: 08010004                 btst    #$4, D1
02FD8C: 670A                     beq     $2fd98
02FD8E: 4EB900032276             jsr     $32276.l
02FD94: 600000E8                 bra     $2fe7e
02FD98: 4EB90003226E             jsr     $3226e.l
02FD9E: 600000DE                 bra     $2fe7e
02FDA2: 3540005C                 move.w  D0, ($5c,A2)
02FDA6: 08010004                 btst    #$4, D1
02FDAA: 670A                     beq     $2fdb6
02FDAC: 4EB900032266             jsr     $32266.l
02FDB2: 600000CA                 bra     $2fe7e
02FDB6: 4EB90003225E             jsr     $3225e.l
02FDBC: 600000C0                 bra     $2fe7e
02FDC0: 342D3B68                 move.w  ($3b68,A5), D2
02FDC4: 9400                     sub.b   D0, D2
02FDC6: 0602000C                 addi.b  #$c, D2
02FDCA: 0C020018                 cmpi.b  #$18, D2
02FDCE: 650000AA                 bcs     $2fe7a
02FDD2: 0C000020                 cmpi.b  #$20, D0
02FDD6: 6316                     bls     $2fdee
02FDD8: 0C000060                 cmpi.b  #$60, D0
02FDDC: 6500009C                 bcs     $2fe7a
02FDE0: 0C0000A0                 cmpi.b  #-$60, D0
02FDE4: 6308                     bls     $2fdee
02FDE6: 0C0000E0                 cmpi.b  #-$20, D0
02FDEA: 6500008E                 bcs     $2fe7a
02FDEE: 0C6D01703BBC             cmpi.w  #$170, ($3bbc,A5)
02FDF4: 6E000084                 bgt     $2fe7a
02FDF8: 0C6D00083BBC             cmpi.w  #$8, ($3bbc,A5)
02FDFE: 6D7A                     blt     $2fe7a
02FE00: 0C6A00A00076             cmpi.w  #$a0, ($76,A2)
02FE06: 6572                     bcs     $2fe7a
02FE08: 342A0074                 move.w  ($74,A2), D2
02FE0C: 9400                     sub.b   D0, D2
02FE0E: E80A                     lsr.b   #4, D2
02FE10: 343B23200048             move.w  ($48,PC,D2.w*2), D2
02FE16: B46A0076                 cmp.w   ($76,A2), D2
02FE1A: 655E                     bcs     $2fe7a
02FE1C: 3540005C                 move.w  D0, ($5c,A2)
02FE20: 08010004                 btst    #$4, D1
02FE24: 671A                     beq     $2fe40
02FE26: 08120001                 btst    #$1, (A2)
02FE2A: 660A                     bne     $2fe36
02FE2C: 4EB900032722             jsr     $32722.l
02FE32: 6000004A                 bra     $2fe7e
02FE36: 4EB9000329BA             jsr     $329ba.l
02FE3C: 60000040                 bra     $2fe7e
02FE40: 08120001                 btst    #$1, (A2)
02FE44: 660A                     bne     $2fe50
02FE46: 4EB90003271A             jsr     $3271a.l
02FE4C: 60000030                 bra     $2fe7e
02FE50: 4EB9000329B2             jsr     $329b2.l
02FE56: 60000026                 bra     $2fe7e

; Code interval begins at 0x02fe7a
02FE7A: 7000                     moveq   #$0, D0
02FE7C: 4E75                     rts
02FE7E: 70FF                     moveq   #-$1, D0
02FE80: 4E75                     rts

; ROM DATA 0x02fb76..0x02fb96 exclusive: Active-low directional table
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
02FB76: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.b $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $FF, $00, $A0, $00, $60, $00, $80
02FB86: FFFF00E000200000FFFF00C00040FFFF dc.b $FF, $FF, $00, $E0, $00, $20, $00, $00, $FF, $FF, $00, $C0, $00, $40, $FF, $FF

; ROM DATA 0x02fe5a..0x02fe7a exclusive: Sixteen directional distance thresholds
; SHA256 fc4126f209c376776ac135b422c4bc9ba660cd0f6d4fb4d4499409ae54f60156
02FE5A: 01B001A0000000000000000000000000 dc.b $01, $B0, $01, $A0, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00
02FE6A: 000000000000000000000000000001A0 dc.b $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $01, $A0
