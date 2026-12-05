; powergoal_ai_attack
; C: logic/recovered_ai.c :: powergoal_ai_attack
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x030c48
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x030c48
030C48: 4A2B0016                 tst.b   ($16,A3)
030C4C: 6608                     bne     $30c56
030C4E: 302A00C2                 move.w  ($c2,A2), D0
030C52: 6A000478                 bpl     $310cc
030C56: 4A2D3B48                 tst.b   ($3b48,A5)
030C5A: 6B74                     bmi     $30cd0
030C5C: 302A0024                 move.w  ($24,A2), D0
030C60: B06B0024                 cmp.w   ($24,A3), D0
030C64: 660004B8                 bne     $3111e
030C68: 4A2B0016                 tst.b   ($16,A3)
030C6C: 660004F2                 bne     $31160
030C70: 322D0122                 move.w  ($122,A5), D1
030C74: 5341                     subq.w  #1, D1
030C76: D241                     add.w   D1, D1
030C78: 7400                     moveq   #$0, D2
030C7A: 142A004A                 move.b  ($4a,A2), D2
030C7E: E24A                     lsr.w   #1, D2
030C80: D42A0047                 add.b   ($47,A2), D2
030C84: E24A                     lsr.w   #1, D2
030C86: D242                     add.w   D2, D1
030C88: 302D8114                 move.w  (-$7eec,A5), D0
030C8C: 0240003F                 andi.w  #$3f, D0
030C90: B041                     cmp.w   D1, D0
030C92: 630C                     bls     $30ca0
030C94: 0240001F                 andi.w  #$1f, D0
030C98: B041                     cmp.w   D1, D0
030C9A: 6326                     bls     $30cc2
030C9C: 600004C2                 bra     $31160
030CA0: 4EB90002FF98             jsr     $2ff98.l
030CA6: 66000564                 bne     $3120c
030CAA: 302A0006                 move.w  ($6,A2), D0
030CAE: 06401380                 addi.w  #$1380, D0
030CB2: 0C402700                 cmpi.w  #$2700, D0
030CB6: 620A                     bhi     $30cc2
030CB8: 4EB900030012             jsr     $30012.l
030CBE: 66000560                 bne     $31220
030CC2: 4EB90002FE82             jsr     $2fe82.l
030CC8: 66000522                 bne     $311ec
030CCC: 60000492                 bra     $31160
030CD0: 082A00060001             btst    #$6, ($1,A2)
030CD6: 67000446                 beq     $3111e
030CDA: 4A2B0016                 tst.b   ($16,A3)
030CDE: 66FFFFFFEE2A             bne     $2fb0a; (2+)
030CE4: 0C6A004000BC             cmpi.w  #$40, ($bc,A2)
030CEA: 6606                     bne     $30cf2
030CEC: 4EF2016100BE             jmp     ([$be,A2])
030CF2: 357C004000BC             move.w  #$40, ($bc,A2)
030CF8: 257C00030D0400BE         move.l  #$30d04, ($be,A2)
030D00: 426A00BA                 clr.w   ($ba,A2)
030D04: 4A6A00BA                 tst.w   ($ba,A2)
030D08: 6600030A                 bne     $31014
030D0C: 4EB90002FE82             jsr     $2fe82.l
030D12: 670000BE                 beq     $30dd2
030D16: 257C00030D6E00BE         move.l  #$30d6e, ($be,A2)
030D1E: 7000                     moveq   #$0, D0
030D20: 102A0048                 move.b  ($48,A2), D0
030D24: D02A004A                 add.b   ($4a,A2), D0
030D28: E648                     lsr.w   #3, D0
030D2A: D06B001A                 add.w   ($1a,A3), D0
030D2E: 4440                     neg.w   D0
030D30: 0640000C                 addi.w  #$c, D0
030D34: 354000BA                 move.w  D0, ($ba,A2)
030D38: 4EB90002FECE             jsr     $2fece.l
030D3E: 354000D8                 move.w  D0, ($d8,A2)
030D42: 3541008A                 move.w  D1, ($8a,A2)
030D46: 3200                     move.w  D0, D1
030D48: 926A005C                 sub.w   ($5c,A2), D1
030D4C: 06010098                 addi.b  #-$68, D1
030D50: 0C010030                 cmpi.b  #$30, D1
030D54: 6218                     bhi     $30d6e
030D56: 357C000000BA             move.w  #$0, ($ba,A2)
030D5C: 3540005C                 move.w  D0, ($5c,A2)
030D60: 06000080                 addi.b  #-$80, D0
030D64: 3540005E                 move.w  D0, ($5e,A2)
030D68: 4EF900015442             jmp     $15442.l
030D6E: 536A00BA                 subq.w  #1, ($ba,A2)
030D72: 6B000016                 bmi     $30d8a
030D76: 4EB9000302E0             jsr     $302e0.l
030D7C: 3540005C                 move.w  D0, ($5c,A2)
030D80: 342A0042                 move.w  ($42,A2), D2
030D84: 4EF90002F9F0             jmp     $2f9f0.l
030D8A: 356A00D8005C             move.w  ($d8,A2), ($5c,A2)
030D90: 322DE860                 move.w  (-$17a0,A5), D1
030D94: 02410003                 andi.w  #$3, D1
030D98: 0C410001                 cmpi.w  #$1, D1
030D9C: 6216                     bhi     $30db4
030D9E: 302A005C                 move.w  ($5c,A2), D0
030DA2: EA48                     lsr.w   #5, D0
030DA4: 4A41                     tst.w   D1
030DA6: 6704                     beq     $30dac
030DA8: 06400008                 addi.w  #$8, D0
030DAC: 157B012002560029         move.b  ($256,PC,D0.w), ($29,A2)
030DB4: 302A008A                 move.w  ($8a,A2), D0
030DB8: 4EBB0521000C             jsr     ([$c,PC,D0.w*4])
030DBE: 157C00FF0029             move.b  #$ff, ($29,A2)
030DC4: 4E75                     rts

; Code interval begins at 0x030dd2
030DD2: 4EB90002FF98             jsr     $2ff98.l
030DD8: 670000C0                 beq     $30e9a
030DDC: 257C00030E2C00BE         move.l  #$30e2c, ($be,A2)
030DE4: 7000                     moveq   #$0, D0
030DE6: 102A0048                 move.b  ($48,A2), D0
030DEA: E448                     lsr.w   #2, D0
030DEC: D06B001A                 add.w   ($1a,A3), D0
030DF0: 4440                     neg.w   D0
030DF2: 06400012                 addi.w  #$12, D0
030DF6: 354000BA                 move.w  D0, ($ba,A2)
030DFA: 4EB90002FFCC             jsr     $2ffcc.l
030E00: 354000D8                 move.w  D0, ($d8,A2)
030E04: 3200                     move.w  D0, D1
030E06: 926A005C                 sub.w   ($5c,A2), D1
030E0A: 06010098                 addi.b  #-$68, D1
030E0E: 0C010030                 cmpi.b  #$30, D1
030E12: 6218                     bhi     $30e2c
030E14: 046A000800BA             subi.w  #$8, ($ba,A2)
030E1A: 3540005C                 move.w  D0, ($5c,A2)
030E1E: 06000080                 addi.b  #-$80, D0
030E22: 3540005E                 move.w  D0, ($5e,A2)
030E26: 4EF900015442             jmp     $15442.l
030E2C: 536A00BA                 subq.w  #1, ($ba,A2)
030E30: 6B000016                 bmi     $30e48
030E34: 4EB9000302E0             jsr     $302e0.l
030E3A: 3540005C                 move.w  D0, ($5c,A2)
030E3E: 342A0042                 move.w  ($42,A2), D2
030E42: 4EF90002F9F0             jmp     $2f9f0.l
030E48: 356A00D8005C             move.w  ($d8,A2), ($5c,A2)
030E4E: 322DE860                 move.w  (-$17a0,A5), D1
030E52: 02410003                 andi.w  #$3, D1
030E56: 0C410001                 cmpi.w  #$1, D1
030E5A: 6216                     bhi     $30e72
030E5C: 302A005C                 move.w  ($5c,A2), D0
030E60: EA48                     lsr.w   #5, D0
030E62: 4A41                     tst.w   D1
030E64: 6704                     beq     $30e6a
030E66: 06400008                 addi.w  #$8, D0
030E6A: 157B012001980029         move.b  ($198,PC,D0.w), ($29,A2)
030E72: 4EB9000157B8             jsr     $157b8.l
030E78: 157C00FF0029             move.b  #$ff, ($29,A2)
030E7E: 4A2D3B48                 tst.b   ($3b48,A5)
030E82: 6B0003F8                 bmi     $3127c
030E86: 207201620066003C         movea.l ([$66,A2],$3c), A0
030E8E: 317C000000C2             move.w  #$0, ($c2,A0)
030E94: 214A00C4                 move.l  A2, ($c4,A0)
030E98: 4E75                     rts
030E9A: 302D1B9C                 move.w  ($1b9c,A5), D0
030E9E: D06B001A                 add.w   ($1a,A3), D0
030EA2: D040                     add.w   D0, D0
030EA4: 4440                     neg.w   D0
030EA6: 064000F0                 addi.w  #$f0, D0
030EAA: B06D3B84                 cmp.w   ($3b84,A5), D0
030EAE: 6324                     bls     $30ed4
030EB0: 4A6A0078                 tst.w   ($78,A2)
030EB4: 6B00015E                 bmi     $31014
030EB8: 302A007E                 move.w  ($7e,A2), D0
030EBC: 902A005D                 sub.b   ($5d,A2), D0
030EC0: 06000008                 addi.b  #$8, D0
030EC4: E848                     lsr.w   #4, D0
030EC6: 303B0320011C             move.w  ($11c,PC,D0.w*2), D0
030ECC: B06A0080                 cmp.w   ($80,A2), D0
030ED0: 65000142                 bcs     $31014
030ED4: 4EB900030012             jsr     $30012.l
030EDA: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x030ef0
030EF0: 4EB9000300B6             jsr     $300b6.l
030EF6: 60000040                 bra     $30f38
030EFA: 4EB9000300F4             jsr     $300f4.l
030F00: 6036                     bra     $30f38
030F02: 4CAD00033BCC             movem.w ($3bcc,A5), D0-D1
030F08: 4A2B0017                 tst.b   ($17,A3)
030F0C: 6706                     beq     $30f14
030F0E: 4CAD00033BD0             movem.w ($3bd0,A5), D0-D1
030F14: 0C411600                 cmpi.w  #$1600, D1
030F18: 630000FA                 bls     $31014
030F1C: 06000010                 addi.b  #$10, D0
030F20: 024000E0                 andi.w  #$e0, D0
030F24: 0C410E80                 cmpi.w  #$e80, D1
030F28: 6304                     bls     $30f2e
030F2A: 323C0E80                 move.w  #$e80, D1
030F2E: 357C0028008A             move.w  #$28, ($8a,A2)
030F34: 3541008C                 move.w  D1, ($8c,A2)
030F38: 257C00030F8000BE         move.l  #$30f80, ($be,A2)
030F40: 7200                     moveq   #$0, D1
030F42: 122A0048                 move.b  ($48,A2), D1
030F46: E449                     lsr.w   #2, D1
030F48: D26B001A                 add.w   ($1a,A3), D1
030F4C: 4441                     neg.w   D1
030F4E: 06410014                 addi.w  #$14, D1
030F52: 354100BA                 move.w  D1, ($ba,A2)
030F56: 354000D8                 move.w  D0, ($d8,A2)
030F5A: 3200                     move.w  D0, D1
030F5C: 926A005C                 sub.w   ($5c,A2), D1
030F60: 06010098                 addi.b  #-$68, D1
030F64: 0C010030                 cmpi.b  #$30, D1
030F68: 6216                     bhi     $30f80
030F6A: 516A00BA                 subq.w  #8, ($ba,A2)
030F6E: 3540005C                 move.w  D0, ($5c,A2)
030F72: 06000080                 addi.b  #-$80, D0
030F76: 3540005E                 move.w  D0, ($5e,A2)
030F7A: 4EF900015442             jmp     $15442.l
030F80: 536A00BA                 subq.w  #1, ($ba,A2)
030F84: 6B000016                 bmi     $30f9c
030F88: 4EB9000302E0             jsr     $302e0.l
030F8E: 3540005C                 move.w  D0, ($5c,A2)
030F92: 342A0042                 move.w  ($42,A2), D2
030F96: 4EF90002F9F0             jmp     $2f9f0.l
030F9C: 356A00D8005C             move.w  ($d8,A2), ($5c,A2)
030FA2: 0C6A0440008C             cmpi.w  #$440, ($8c,A2)
030FA8: 63FFFFFE47E6             bls     $15790; (2+)
030FAE: 322DE860                 move.w  (-$17a0,A5), D1
030FB2: 02410007                 andi.w  #$7, D1
030FB6: 0C410001                 cmpi.w  #$1, D1
030FBA: 62FFFFFE47FC             bhi     $157b8; (2+)
030FC0: 302A005C                 move.w  ($5c,A2), D0
030FC4: EA48                     lsr.w   #5, D0
030FC6: 4A41                     tst.w   D1
030FC8: 6704                     beq     $30fce
030FCA: 06400008                 addi.w  #$8, D0
030FCE: 157B012000340029         move.b  ($34,PC,D0.w), ($29,A2)
030FD6: 4EB9000157B8             jsr     $157b8.l
030FDC: 157C00FF0029             move.b  #$ff, ($29,A2)
030FE2: 4E75                     rts

; Code interval begins at 0x031014
031014: 536A00BA                 subq.w  #1, ($ba,A2)
031018: 6A00009E                 bpl     $310b8
03101C: 7000                     moveq   #$0, D0
03101E: 102A0048                 move.b  ($48,A2), D0
031022: D06B001A                 add.w   ($1a,A3), D0
031026: 4440                     neg.w   D0
031028: 06400028                 addi.w  #$28, D0
03102C: 4A6A0078                 tst.w   ($78,A2)
031030: 6A04                     bpl     $31036
031032: 0640000C                 addi.w  #$c, D0
031036: 0C400008                 cmpi.w  #$8, D0
03103A: 6C02                     bge     $3103e
03103C: 7008                     moveq   #$8, D0
03103E: 354000BA                 move.w  D0, ($ba,A2)
031042: 0C6A000300B8             cmpi.w  #$3, ($b8,A2)
031048: 6718                     beq     $31062
03104A: 0C6A000700B8             cmpi.w  #$7, ($b8,A2)
031050: 6710                     beq     $31062
031052: 302D3BCC                 move.w  ($3bcc,A5), D0
031056: 4A2B0017                 tst.b   ($17,A3)
03105A: 6730                     beq     $3108c
03105C: 302D3BD0                 move.w  ($3bd0,A5), D0
031060: 602A                     bra     $3108c
031062: 303C1900                 move.w  #$1900, D0
031066: 4A2B0017                 tst.b   ($17,A3)
03106A: 6602                     bne     $3106e
03106C: 4440                     neg.w   D0
03106E: 323C0200                 move.w  #$200, D1
031072: 0C6A10000008             cmpi.w  #$1000, ($8,A2)
031078: 6F04                     ble     $3107e
03107A: 323C1E00                 move.w  #$1e00, D1
03107E: 906A0006                 sub.w   ($6,A2), D0
031082: 926A0008                 sub.w   ($8,A2), D1
031086: 4EB90002BC3A             jsr     $2bc3a.l
03108C: 4EB900030154             jsr     $30154.l
031092: 354000D8                 move.w  D0, ($d8,A2)
031096: 3200                     move.w  D0, D1
031098: 926A005C                 sub.w   ($5c,A2), D1
03109C: 06010098                 addi.b  #-$68, D1
0310A0: 0C010030                 cmpi.b  #$30, D1
0310A4: 6212                     bhi     $310b8
0310A6: 3540005C                 move.w  D0, ($5c,A2)
0310AA: 06000080                 addi.b  #-$80, D0
0310AE: 3540005E                 move.w  D0, ($5e,A2)
0310B2: 4EF900015442             jmp     $15442.l
0310B8: 4EB9000302E0             jsr     $302e0.l
0310BE: 3540005C                 move.w  D0, ($5c,A2)
0310C2: 342A0042                 move.w  ($42,A2), D2
0310C6: 4EF90002F9F0             jmp     $2f9f0.l
0310CC: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x0310d6
0310D6: 4A2D3B48                 tst.b   ($3b48,A5)
0310DA: 6B32                     bmi     $3110e
0310DC: 4EB90002FECE             jsr     $2fece.l
0310E2: 670A                     beq     $310ee
0310E4: 257CEFEFFF000028         move.l  #$efefff00, ($28,A2)
0310EC: 6008                     bra     $310f6
0310EE: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
0310F6: 123C00EF                 move.b  #$ef, D1
0310FA: 4EB90002FB6A             jsr     $2fb6a.l
031100: 660C                     bne     $3110e
031102: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
03110A: 60000054                 bra     $31160
03110E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031116: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03111C: 4E75                     rts
03111E: 0C6A005000BC             cmpi.w  #$50, ($bc,A2)
031124: 6606                     bne     $3112c
031126: 4EF2016100BE             jmp     ([$be,A2])
03112C: 357C005000BC             move.w  #$50, ($bc,A2)
031132: 257C0003114000BE         move.l  #$31140, ($be,A2)
03113A: 357C000A00BA             move.w  #$a, ($ba,A2)
031140: 536A00BA                 subq.w  #1, ($ba,A2)
031144: 6B08                     bmi     $3114e
031146: 7400                     moveq   #$0, D2
031148: 4EF90002FA30             jmp     $2fa30.l
03114E: 257C0003323600BE         move.l  #$33236, ($be,A2)
031156: 426A0088                 clr.w   ($88,A2)
03115A: 4EF900033236             jmp     $33236.l
031160: 4A6D1B88                 tst.w   ($1b88,A5)
031164: 6A28                     bpl     $3118e
031166: 4A2B006C                 tst.b   ($6c,A3)
03116A: 6AB2                     bpl     $3111e
03116C: 0C6A003000BC             cmpi.w  #$30, ($bc,A2)
031172: 6606                     bne     $3117a
031174: 4EF2016100BE             jmp     ([$be,A2])
03117A: 357C003000BC             move.w  #$30, ($bc,A2)
031180: 257C0002FA4000BE         move.l  #$2fa40, ($be,A2)
031188: 4EF90002FA40             jmp     $2fa40.l
03118E: 0C6A002000BC             cmpi.w  #$20, ($bc,A2)
031194: 6606                     bne     $3119c
031196: 4EF2016100BE             jmp     ([$be,A2])
03119C: 357C002000BC             move.w  #$20, ($bc,A2)
0311A2: 257C000311AA00BE         move.l  #$311aa, ($be,A2)
0311AA: 0C6A000A0076             cmpi.w  #$a, ($76,A2)
0311B0: 632C                     bls     $311de
0311B2: 356A0074005C             move.w  ($74,A2), ($5c,A2)
0311B8: 0C6D000C1B88             cmpi.w  #$c, ($1b88,A5)
0311BE: 6F12                     ble     $311d2
0311C0: 0C6A01000076             cmpi.w  #$100, ($76,A2)
0311C6: 620A                     bhi     $311d2
0311C8: 342A0044                 move.w  ($44,A2), D2
0311CC: 4EF90002FA30             jmp     $2fa30.l
0311D2: 342A0040                 move.w  ($40,A2), D2
0311D6: 5642                     addq.w  #3, D2
0311D8: 4EF90002F9F0             jmp     $2f9f0.l
0311DE: 257C0002FB0A00BE         move.l  #$2fb0a, ($be,A2)
0311E6: 4EF90002FB0A             jmp     $2fb0a.l
0311EC: 4EB90002FECE             jsr     $2fece.l
0311F2: 670A                     beq     $311fe
0311F4: 257CEFEFFF000028         move.l  #$efefff00, ($28,A2)
0311FC: 6008                     bra     $31206
0311FE: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031206: 123C00EF                 move.b  #$ef, D1
03120A: 604A                     bra     $31256
03120C: 4EB90002FFCC             jsr     $2ffcc.l
031212: 257CDFDFFF000028         move.l  #$dfdfff00, ($28,A2)
03121A: 123C00DF                 move.b  #$df, D1
03121E: 6036                     bra     $31256
031220: 0C400002                 cmpi.w  #$2, D0
031224: 670E                     beq     $31234
031226: 0C400001                 cmpi.w  #$1, D0
03122A: 6644                     bne     $31270
03122C: 4EB9000300B6             jsr     $300b6.l
031232: 6006                     bra     $3123a
031234: 4EB9000300F4             jsr     $300f4.l
03123A: 257CDFDFFF000028         move.l  #$dfdfff00, ($28,A2)
031242: 123C00DF                 move.b  #$df, D1
031246: 0C6806000072             cmpi.w  #$600, ($72,A0)
03124C: 6208                     bhi     $31256
03124E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031256: 4EB90002FB6A             jsr     $2fb6a.l
03125C: 6712                     beq     $31270
03125E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031266: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03126C: 6000000E                 bra     $3127c
031270: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031278: 6000FEE6                 bra     $31160
03127C: 4E75                     rts

; ROM DATA 0x030dc6..0x030dd2 exclusive: Three ground-shot-strength pointers
; SHA256 92cf28f84054f9ee124228b756ab89a1d71b74c7902f6e51b67dbb9f293e245e
030DC6: 000159D4000159EA000159F4         dc.b $00, $01, $59, $D4, $00, $01, $59, $EA, $00, $01, $59, $F4

; ROM DATA 0x030ee0..0x030ef0 exclusive: Four pass-choice branches
; SHA256 bbcd62d8103d3cb1082868cc9a8861f976e50b2e92ba2dbc9f055fd6f3c8d588
030EE0: 0003101400030EF000030EFA00030F02 dc.b $00, $03, $10, $14, $00, $03, $0E, $F0, $00, $03, $0E, $FA, $00, $03, $0F, $02

; ROM DATA 0x030fe4..0x031004 exclusive: Sixteen opponent-distance thresholds
; SHA256 ff49f65e29a25f392aa8fc78751b8555d4c7786b60d79c4dc2c7c718b2d8d899
030FE4: 04C004800440040003C0038003400300 dc.b $04, $C0, $04, $80, $04, $40, $04, $00, $03, $C0, $03, $80, $03, $40, $03, $00
030FF4: 02C003000340038003C0040004400480 dc.b $02, $C0, $03, $00, $03, $40, $03, $80, $03, $C0, $04, $00, $04, $40, $04, $80

; ROM DATA 0x031004..0x031014 exclusive: Direction-to-active-low-input bytes
; SHA256 80a4b5d3d87cf3bdef0c35ae167985974e5a0a2957cdfbecfcf7a03b4ecb49aa
031004: FEF6F7F5FDF9FBFAFDF9FBFAFEF6F7F5 dc.b $FE, $F6, $F7, $F5, $FD, $F9, $FB, $FA, $FD, $F9, $FB, $FA, $FE, $F6, $F7, $F5

; ROM DATA 0x0310d2..0x0310d6 exclusive: Special continuation pointer
; SHA256 50309bdfaea11345c7fb4b04ccd9a3cedce2a605eb02c67d549e906d9ac54b62
0310D2: 000310D6                         dc.b $00, $03, $10, $D6
