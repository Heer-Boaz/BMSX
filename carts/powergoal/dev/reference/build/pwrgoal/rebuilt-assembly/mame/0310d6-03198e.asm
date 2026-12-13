0310D6: 4A2D 3B48                tst.b   ($3b48,A5)
0310DA: 6B32                     bmi     $3110e
0310DC: 4EB9 0002 FECE           jsr     $2fece.l
0310E2: 670A                     beq     $310ee
0310E4: 257C EFEF FF00 0028      move.l  #$efefff00, ($28,A2)
0310EC: 6008                     bra     $310f6
0310EE: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
0310F6: 123C 00EF                move.b  #$ef, D1
0310FA: 4EB9 0002 FB6A           jsr     $2fb6a.l
031100: 660C                     bne     $3110e
031102: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
03110A: 6000 0054                bra     $31160
03110E: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
031116: 357C FFFF 00C2           move.w  #$ffff, ($c2,A2)
03111C: 4E75                     rts
03111E: 0C6A 0050 00BC           cmpi.w  #$50, ($bc,A2)
031124: 6606                     bne     $3112c
031126: 4EF2 0161 00BE           jmp     ([$be,A2])
03112C: 357C 0050 00BC           move.w  #$50, ($bc,A2)
031132: 257C 0003 1140 00BE      move.l  #$31140, ($be,A2)
03113A: 357C 000A 00BA           move.w  #$a, ($ba,A2)
031140: 536A 00BA                subq.w  #1, ($ba,A2)
031144: 6B08                     bmi     $3114e
031146: 7400                     moveq   #$0, D2
031148: 4EF9 0002 FA30           jmp     $2fa30.l
03114E: 257C 0003 3236 00BE      move.l  #$33236, ($be,A2)
031156: 426A 0088                clr.w   ($88,A2)
03115A: 4EF9 0003 3236           jmp     $33236.l
031160: 4A6D 1B88                tst.w   ($1b88,A5)
031164: 6A28                     bpl     $3118e
031166: 4A2B 006C                tst.b   ($6c,A3)
03116A: 6AB2                     bpl     $3111e
03116C: 0C6A 0030 00BC           cmpi.w  #$30, ($bc,A2)
031172: 6606                     bne     $3117a
031174: 4EF2 0161 00BE           jmp     ([$be,A2])
03117A: 357C 0030 00BC           move.w  #$30, ($bc,A2)
031180: 257C 0002 FA40 00BE      move.l  #$2fa40, ($be,A2)
031188: 4EF9 0002 FA40           jmp     $2fa40.l
03118E: 0C6A 0020 00BC           cmpi.w  #$20, ($bc,A2)
031194: 6606                     bne     $3119c
031196: 4EF2 0161 00BE           jmp     ([$be,A2])
03119C: 357C 0020 00BC           move.w  #$20, ($bc,A2)
0311A2: 257C 0003 11AA 00BE      move.l  #$311aa, ($be,A2)
0311AA: 0C6A 000A 0076           cmpi.w  #$a, ($76,A2)
0311B0: 632C                     bls     $311de
0311B2: 356A 0074 005C           move.w  ($74,A2), ($5c,A2)
0311B8: 0C6D 000C 1B88           cmpi.w  #$c, ($1b88,A5)
0311BE: 6F12                     ble     $311d2
0311C0: 0C6A 0100 0076           cmpi.w  #$100, ($76,A2)
0311C6: 620A                     bhi     $311d2
0311C8: 342A 0044                move.w  ($44,A2), D2
0311CC: 4EF9 0002 FA30           jmp     $2fa30.l
0311D2: 342A 0040                move.w  ($40,A2), D2
0311D6: 5642                     addq.w  #3, D2
0311D8: 4EF9 0002 F9F0           jmp     $2f9f0.l
0311DE: 257C 0002 FB0A 00BE      move.l  #$2fb0a, ($be,A2)
0311E6: 4EF9 0002 FB0A           jmp     $2fb0a.l
0311EC: 4EB9 0002 FECE           jsr     $2fece.l
0311F2: 670A                     beq     $311fe
0311F4: 257C EFEF FF00 0028      move.l  #$efefff00, ($28,A2)
0311FC: 6008                     bra     $31206
0311FE: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
031206: 123C 00EF                move.b  #$ef, D1
03120A: 604A                     bra     $31256
03120C: 4EB9 0002 FFCC           jsr     $2ffcc.l
031212: 257C DFDF FF00 0028      move.l  #$dfdfff00, ($28,A2)
03121A: 123C 00DF                move.b  #$df, D1
03121E: 6036                     bra     $31256
031220: 0C40 0002                cmpi.w  #$2, D0
031224: 670E                     beq     $31234
031226: 0C40 0001                cmpi.w  #$1, D0
03122A: 6644                     bne     $31270
03122C: 4EB9 0003 00B6           jsr     $300b6.l
031232: 6006                     bra     $3123a
031234: 4EB9 0003 00F4           jsr     $300f4.l
03123A: 257C DFDF FF00 0028      move.l  #$dfdfff00, ($28,A2)
031242: 123C 00DF                move.b  #$df, D1
031246: 0C68 0600 0072           cmpi.w  #$600, ($72,A0)
03124C: 6208                     bhi     $31256
03124E: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
031256: 4EB9 0002 FB6A           jsr     $2fb6a.l
03125C: 6712                     beq     $31270
03125E: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
031266: 357C FFFF 00C2           move.w  #$ffff, ($c2,A2)
03126C: 6000 000E                bra     $3127c
031270: 257C FFFF FF00 0028      move.l  #$ffffff00, ($28,A2)
031278: 6000 FEE6                bra     $31160
03127C: 4E75                     rts
03127E: 4A6D 1B88                tst.w   ($1b88,A5)
031282: 6A0C                     bpl     $31290
031284: 4A2D 3B48                tst.b   ($3b48,A5)
031288: 6A00 0146                bpl     $313d0
03128C: 6000 0222                bra     $314b0
031290: 0C6A 0110 00BC           cmpi.w  #$110, ($bc,A2)
031296: 6606                     bne     $3129e
031298: 4EF2 0161 00BE           jmp     ([$be,A2])
03129E: 4A2B 0019                tst.b   ($19,A3)
0312A2: 671E                     beq     $312c2
0312A4: 4A2B 0016                tst.b   ($16,A3)
0312A8: 6618                     bne     $312c2
0312AA: 302A 0024                move.w  ($24,A2), D0
0312AE: B06B 0024                cmp.w   ($24,A3), D0
0312B2: 6700 00AC                beq     $31360
0312B6: B06B 0026                cmp.w   ($26,A3), D0
0312BA: 6700 0060                beq     $3131c
0312BE: 6000 049C                bra     $3175c
0312C2: 302A 0024                move.w  ($24,A2), D0
0312C6: B06B 0024                cmp.w   ($24,A3), D0
0312CA: 6600 0490                bne     $3175c
0312CE: 4A2B 0016                tst.b   ($16,A3)
0312D2: 6648                     bne     $3131c
0312D4: 7000                     moveq   #$0, D0
0312D6: 102A 004B                move.b  ($4b,A2), D0
0312DA: D06B 001A                add.w   ($1a,A3), D0
0312DE: E948                     lsl.w   #4, D0
0312E0: 0640 04E0                addi.w  #$4e0, D0
0312E4: B06A 0076                cmp.w   ($76,A2), D0
0312E8: 6500 0472                bcs     $3175c
0312EC: 302A 004C                move.w  ($4c,A2), D0
0312F0: 0640 00A4                addi.w  #$a4, D0
0312F4: 0C40 0148                cmpi.w  #$148, D0
0312F8: 6200 0462                bhi     $3175c
0312FC: 7000                     moveq   #$0, D0
0312FE: D02A 004B                add.b   ($4b,A2), D0
031302: D02A 0048                add.b   ($48,A2), D0
031306: E248                     lsr.w   #1, D0
031308: D06B 001A                add.w   ($1a,A3), D0
03130C: 4440                     neg.w   D0
03130E: 0640 0028                addi.w  #$28, D0
031312: B06B 0056                cmp.w   ($56,A3), D0
031316: 6EFF 0000 1F1E           bgt     $33236; (2+)
03131C: 357C 0110 00BC           move.w  #$110, ($bc,A2)
031322: 257C 0003 132A 00BE      move.l  #$3132a, ($be,A2)
03132A: 4A2B 0019                tst.b   ($19,A3)
03132E: 671A                     beq     $3134a
031330: 4A2B 0016                tst.b   ($16,A3)
031334: 6614                     bne     $3134a
031336: 302A 0024                move.w  ($24,A2), D0
03133A: B06B 0024                cmp.w   ($24,A3), D0
03133E: 6720                     beq     $31360
031340: B06B 0026                cmp.w   ($26,A3), D0
031344: 6710                     beq     $31356
031346: 6000 03B8                bra     $31700
03134A: 302A 0024                move.w  ($24,A2), D0
03134E: B06B 0024                cmp.w   ($24,A3), D0
031352: 6600 03AC                bne     $31700
031356: 4CAD 000C 1B84           movem.w ($1b84,A5), D2-D3
03135C: 6000 0440                bra     $3179e
031360: 357C 0110 00BC           move.w  #$110, ($bc,A2)
031366: 257C 0003 1372 00BE      move.l  #$31372, ($be,A2)
03136E: 426A 00BA                clr.w   ($ba,A2)
031372: 302A 0024                move.w  ($24,A2), D0
031376: B06B 0024                cmp.w   ($24,A3), D0
03137A: 6708                     beq     $31384
03137C: B06B 0026                cmp.w   ($26,A3), D0
031380: 6600 037E                bne     $31700
031384: 0C6A 0048 0076           cmpi.w  #$48, ($76,A2)
03138A: 630A                     bls     $31396
03138C: 356A 0074 00D8           move.w  ($74,A2), ($d8,A2)
031392: 6000 0456                bra     $317ea
031396: 4A6A 0078                tst.w   ($78,A2)
03139A: 6BFF FFFF E76E           bmi     $2fb0a; (2+)
0313A0: 302A 0006                move.w  ($6,A2), D0
0313A4: 0640 1400                addi.w  #$1400, D0
0313A8: 0C40 2800                cmpi.w  #$2800, D0
0313AC: 650E                     bcs     $313bc
0313AE: 102D E860                move.b  (-$17a0,A5), D0
0313B2: 0240 007F                andi.w  #$7f, D0
0313B6: 66FF FFFF E752           bne     $2fb0a; (2+)
0313BC: 4CAA 0003 007E           movem.w ($7e,A2), D0-D1
0313C2: 4EB9 0003 0336           jsr     $30336.l
0313C8: 66FF FFFF E740           bne     $2fb0a; (2+)
0313CE: 4E75                     rts
0313D0: 4A2B 006C                tst.b   ($6c,A3)
0313D4: 6A00 0386                bpl     $3175c
0313D8: 0C6A 0120 00BC           cmpi.w  #$120, ($bc,A2)
0313DE: 6606                     bne     $313e6
0313E0: 4EF2 0161 00BE           jmp     ([$be,A2])
0313E6: 302A 0024                move.w  ($24,A2), D0
0313EA: B06B 0024                cmp.w   ($24,A3), D0
0313EE: 6600 036C                bne     $3175c
0313F2: 4A2B 0019                tst.b   ($19,A3)
0313F6: 664E                     bne     $31446
0313F8: 4A2B 0016                tst.b   ($16,A3)
0313FC: 6648                     bne     $31446
0313FE: 7000                     moveq   #$0, D0
031400: 102A 004B                move.b  ($4b,A2), D0
031404: D06B 001A                add.w   ($1a,A3), D0
031408: E948                     lsl.w   #4, D0
03140A: 0640 01C0                addi.w  #$1c0, D0
03140E: B06A 0076                cmp.w   ($76,A2), D0
031412: 6500 0348                bcs     $3175c
031416: 302A 004C                move.w  ($4c,A2), D0
03141A: 0640 00A4                addi.w  #$a4, D0
03141E: 0C40 0148                cmpi.w  #$148, D0
031422: 6200 0338                bhi     $3175c
031426: 7000                     moveq   #$0, D0
031428: D02A 004B                add.b   ($4b,A2), D0
03142C: D02A 0048                add.b   ($48,A2), D0
031430: E248                     lsr.w   #1, D0
031432: D06B 001A                add.w   ($1a,A3), D0
031436: 4440                     neg.w   D0
031438: 0640 002B                addi.w  #$2b, D0
03143C: B06B 0056                cmp.w   ($56,A3), D0
031440: 6EFF 0000 1DF4           bgt     $33236; (2+)
031446: 357C 0120 00BC           move.w  #$120, ($bc,A2)
03144C: 257C 0003 1454 00BE      move.l  #$31454, ($be,A2)
031454: 302A 0024                move.w  ($24,A2), D0
031458: B06B 0024                cmp.w   ($24,A3), D0
03145C: 6600 02A2                bne     $31700
031460: 4A2B 0019                tst.b   ($19,A3)
031464: 6734                     beq     $3149a
031466: 4A2B 0016                tst.b   ($16,A3)
03146A: 662E                     bne     $3149a
03146C: 4A6A 0078                tst.w   ($78,A2)
031470: 6B28                     bmi     $3149a
031472: 302A 0006                move.w  ($6,A2), D0
031476: 0640 1400                addi.w  #$1400, D0
03147A: 0C40 2800                cmpi.w  #$2800, D0
03147E: 650A                     bcs     $3148a
031480: 102D E860                move.b  (-$17a0,A5), D0
031484: 0240 007F                andi.w  #$7f, D0
031488: 6610                     bne     $3149a
03148A: 4CAA 0003 007E           movem.w ($7e,A2), D0-D1
031490: 4EB9 0003 0336           jsr     $30336.l
031496: 6602                     bne     $3149a
031498: 4E75                     rts
03149A: 0C6A 0048 0076           cmpi.w  #$48, ($76,A2)
0314A0: 63FF FFFF E668           bls     $2fb0a; (2+)
0314A6: 356A 0074 00D8           move.w  ($74,A2), ($d8,A2)
0314AC: 6000 033C                bra     $317ea
0314B0: 0C6A 0130 00BC           cmpi.w  #$130, ($bc,A2)
0314B6: 6606                     bne     $314be
0314B8: 4EF2 0161 00BE           jmp     ([$be,A2])
0314BE: 4A2B 0019                tst.b   ($19,A3)
0314C2: 671E                     beq     $314e2
0314C4: 4A2B 0016                tst.b   ($16,A3)
0314C8: 6618                     bne     $314e2
0314CA: 302A 0024                move.w  ($24,A2), D0
0314CE: B06B 0024                cmp.w   ($24,A3), D0
0314D2: 6700 00D4                beq     $315a8
0314D6: B06B 0026                cmp.w   ($26,A3), D0
0314DA: 6700 00CC                beq     $315a8
0314DE: 6000 027C                bra     $3175c
0314E2: 302A 0024                move.w  ($24,A2), D0
0314E6: B06B 0024                cmp.w   ($24,A3), D0
0314EA: 6600 0270                bne     $3175c
0314EE: 4A2B 0016                tst.b   ($16,A3)
0314F2: 6648                     bne     $3153c
0314F4: 7000                     moveq   #$0, D0
0314F6: 102A 004B                move.b  ($4b,A2), D0
0314FA: D06B 001A                add.w   ($1a,A3), D0
0314FE: E948                     lsl.w   #4, D0
031500: 0640 04B0                addi.w  #$4b0, D0
031504: B06A 0076                cmp.w   ($76,A2), D0
031508: 6500 0252                bcs     $3175c
03150C: 302A 004C                move.w  ($4c,A2), D0
031510: 0640 00A4                addi.w  #$a4, D0
031514: 0C40 0148                cmpi.w  #$148, D0
031518: 6200 0242                bhi     $3175c
03151C: 7000                     moveq   #$0, D0
03151E: D02A 004B                add.b   ($4b,A2), D0
031522: D02A 0048                add.b   ($48,A2), D0
031526: E248                     lsr.w   #1, D0
031528: D06B 001A                add.w   ($1a,A3), D0
03152C: 4440                     neg.w   D0
03152E: 0640 0028                addi.w  #$28, D0
031532: B06B 0056                cmp.w   ($56,A3), D0
031536: 6EFF 0000 1CFE           bgt     $33236; (2+)
03153C: 357C 0130 00BC           move.w  #$130, ($bc,A2)
031542: 257C 0003 1568 00BE      move.l  #$31568, ($be,A2)
03154A: 7000                     moveq   #$0, D0
03154C: 102A 004B                move.b  ($4b,A2), D0
031550: D06B 001A                add.w   ($1a,A3), D0
031554: D040                     add.w   D0, D0
031556: 322D 0124                move.w  ($124,A5), D1
03155A: D241                     add.w   D1, D1
03155C: D041                     add.w   D1, D0
03155E: 4440                     neg.w   D0
031560: 0640 003E                addi.w  #$3e, D0
031564: 3540 00BA                move.w  D0, ($ba,A2)
031568: 4A2B 0016                tst.b   ($16,A3)
03156C: 6620                     bne     $3158e
03156E: 536A 00BA                subq.w  #1, ($ba,A2)
031572: 6B34                     bmi     $315a8
031574: 4A2B 0019                tst.b   ($19,A3)
031578: 6714                     beq     $3158e
03157A: 302A 0024                move.w  ($24,A2), D0
03157E: B06B 0024                cmp.w   ($24,A3), D0
031582: 6724                     beq     $315a8
031584: B06B 0026                cmp.w   ($26,A3), D0
031588: 671E                     beq     $315a8
03158A: 6000 0174                bra     $31700
03158E: 302A 0024                move.w  ($24,A2), D0
031592: B06B 0024                cmp.w   ($24,A3), D0
031596: 6600 0168                bne     $31700
03159A: 206D 1B8A                movea.l ($1b8a,A5), A0
03159E: 4CA8 000C 0006           movem.w ($6,A0), D2-D3
0315A4: 6000 01F8                bra     $3179e
0315A8: 357C 0130 00BC           move.w  #$130, ($bc,A2)
0315AE: 257C 0003 15BA 00BE      move.l  #$315ba, ($be,A2)
0315B6: 426A 00BA                clr.w   ($ba,A2)
0315BA: 302A 0024                move.w  ($24,A2), D0
0315BE: B06B 0024                cmp.w   ($24,A3), D0
0315C2: 6710                     beq     $315d4
0315C4: B06B 0026                cmp.w   ($26,A3), D0
0315C8: 6600 0136                bne     $31700
0315CC: 4A2B 0019                tst.b   ($19,A3)
0315D0: 6700 012E                beq     $31700
0315D4: 536A 00BA                subq.w  #1, ($ba,A2)
0315D8: 6A00 0210                bpl     $317ea
0315DC: 0C6A 0300 0076           cmpi.w  #$300, ($76,A2)
0315E2: 6264                     bhi     $31648
0315E4: 102D E861                move.b  (-$179f,A5), D0
0315E8: 0240 003F                andi.w  #$3f, D0
0315EC: 7200                     moveq   #$0, D1
0315EE: 122A 004B                move.b  ($4b,A2), D1
0315F2: E449                     lsr.w   #2, D1
0315F4: D26B 001A                add.w   ($1a,A3), D1
0315F8: B041                     cmp.w   D1, D0
0315FA: 6300 00AA                bls     $316a6
0315FE: 7200                     moveq   #$0, D1
031600: 7204                     moveq   #$4, D1
031602: 0642 1400                addi.w  #$1400, D2
031606: 0C42 2800                cmpi.w  #$2800, D2
03160A: 6502                     bcs     $3160e
03160C: 7201                     moveq   #$1, D1
03160E: 4441                     neg.w   D1
031610: 0641 0040                addi.w  #$40, D1
031614: B240                     cmp.w   D0, D1
031616: 6230                     bhi     $31648
031618: 4A6A 0030                tst.w   ($30,A2)
03161C: 6708                     beq     $31626
03161E: 082D 0000 E860           btst    #$0, (-$17a0,A5)
031624: 6722                     beq     $31648
031626: 4A6A 0078                tst.w   ($78,A2)
03162A: 6B1C                     bmi     $31648
03162C: 0832 0006 0162 007A 0001 btst    #$6, ([$7a,A2],$1)
031636: 6710                     beq     $31648
031638: 4CAA 0003 007E           movem.w ($7e,A2), D0-D1
03163E: 4EB9 0003 0336           jsr     $30336.l
031644: 6602                     bne     $31648
031646: 4E75                     rts
031648: 7000                     moveq   #$0, D0
03164A: D02A 004B                add.b   ($4b,A2), D0
03164E: D02A 0048                add.b   ($48,A2), D0
031652: E448                     lsr.w   #2, D0
031654: D06B 001A                add.w   ($1a,A3), D0
031658: 4440                     neg.w   D0
03165A: 0640 0018                addi.w  #$18, D0
03165E: 3540 00BA                move.w  D0, ($ba,A2)
031662: 0C6A 0030 0076           cmpi.w  #$30, ($76,A2)
031668: 63FF FFFF E4A0           bls     $2fb0a; (2+)
03166E: 302A 0074                move.w  ($74,A2), D0
031672: 0600 0010                addi.b  #$10, D0
031676: 0200 00E0                andi.b  #$e0, D0
03167A: 3540 00D8                move.w  D0, ($d8,A2)
03167E: 3200                     move.w  D0, D1
031680: 926A 005C                sub.w   ($5c,A2), D1
031684: 0601 0098                addi.b  #-$68, D1
031688: 0C01 0030                cmpi.b  #$30, D1
03168C: 6200 015C                bhi     $317ea
031690: 426A 00BA                clr.w   ($ba,A2)
031694: 3540 005C                move.w  D0, ($5c,A2)
031698: 0600 0080                addi.b  #-$80, D0
03169C: 3540 005E                move.w  D0, ($5e,A2)
0316A0: 4EF9 0001 5442           jmp     $15442.l
0316A6: 257C 0003 16D2 00BE      move.l  #$316d2, ($be,A2)
0316AE: 256A 0074 00D8           move.l  ($74,A2), ($d8,A2)
0316B4: 7000                     moveq   #$0, D0
0316B6: 102A 004B                move.b  ($4b,A2), D0
0316BA: D02A 0048                add.b   ($48,A2), D0
0316BE: E648                     lsr.w   #3, D0
0316C0: 322B 001A                move.w  ($1a,A3), D1
0316C4: E249                     lsr.w   #1, D1
0316C6: D041                     add.w   D1, D0
0316C8: 4440                     neg.w   D0
0316CA: 0640 000A                addi.w  #$a, D0
0316CE: 3540 00BA                move.w  D0, ($ba,A2)
0316D2: 536A 00BA                subq.w  #1, ($ba,A2)
0316D6: 6B16                     bmi     $316ee
0316D8: 4EB9 0003 02E0           jsr     $302e0.l
0316DE: 3540 005C                move.w  D0, ($5c,A2)
0316E2: 342A 0040                move.w  ($40,A2), D2
0316E6: 5742                     subq.w  #3, D2
0316E8: 4EF9 0002 F9F0           jmp     $2f9f0.l
0316EE: 356A 00D8 005C           move.w  ($d8,A2), ($5c,A2)
0316F4: 357C FFFF 00BC           move.w  #$ffff, ($bc,A2)
0316FA: 4EF9 0001 5B18           jmp     $15b18.l
031700: 257C 0003 170E 00BE      move.l  #$3170e, ($be,A2)
031708: 357C 0008 00BA           move.w  #$8, ($ba,A2)
03170E: 536A 00BA                subq.w  #1, ($ba,A2)
031712: 6B08                     bmi     $3171c
031714: 7400                     moveq   #$0, D2
031716: 4EF9 0002 FA30           jmp     $2fa30.l
03171C: 257C 0003 1742 00BE      move.l  #$31742, ($be,A2)
031724: 426A 0088                clr.w   ($88,A2)
031728: 7000                     moveq   #$0, D0
03172A: 102A 004B                move.b  ($4b,A2), D0
03172E: D02A 0048                add.b   ($48,A2), D0
031732: E248                     lsr.w   #1, D0
031734: D06B 001A                add.w   ($1a,A3), D0
031738: 4440                     neg.w   D0
03173A: 0640 0026                addi.w  #$26, D0
03173E: 3540 00BA                move.w  D0, ($ba,A2)
031742: 536A 00BA                subq.w  #1, ($ba,A2)
031746: 6A0E                     bpl     $31756
031748: 357C 0150 00BC           move.w  #$150, ($bc,A2)
03174E: 257C 0003 3236 00BE      move.l  #$33236, ($be,A2)
031756: 4EF9 0003 3236           jmp     $33236.l
03175C: 0C6A 0150 00BC           cmpi.w  #$150, ($bc,A2)
031762: 6606                     bne     $3176a
031764: 4EF2 0161 00BE           jmp     ([$be,A2])
03176A: 357C 0150 00BC           move.w  #$150, ($bc,A2)
031770: 357C 0008 00BA           move.w  #$8, ($ba,A2)
031776: 257C 0003 177E 00BE      move.l  #$3177e, ($be,A2)
03177E: 536A 00BA                subq.w  #1, ($ba,A2)
031782: 6B08                     bmi     $3178c
031784: 7400                     moveq   #$0, D2
031786: 4EF9 0002 FA30           jmp     $2fa30.l
03178C: 257C 0003 3236 00BE      move.l  #$33236, ($be,A2)
031794: 426A 0088                clr.w   ($88,A2)
031798: 4EF9 0003 3236           jmp     $33236.l
03179E: 302D 3BD0                move.w  ($3bd0,A5), D0
0317A2: 4A2B 0017                tst.b   ($17,A3)
0317A6: 6704                     beq     $317ac
0317A8: 302D 3BCC                move.w  ($3bcc,A5), D0
0317AC: 7200                     moveq   #$0, D1
0317AE: 122A 004B                move.b  ($4b,A2), D1
0317B2: D26B 001A                add.w   ($1a,A3), D1
0317B6: E549                     lsl.w   #2, D1
0317B8: 4441                     neg.w   D1
0317BA: 0641 0220                addi.w  #$220, D1
0317BE: 4EB8 2062                jsr     $2062.w
0317C2: D042                     add.w   D2, D0
0317C4: D243                     add.w   D3, D1
0317C6: 906A 0006                sub.w   ($6,A2), D0
0317CA: 926A 0008                sub.w   ($8,A2), D1
0317CE: 4EB9 0002 BC1C           jsr     $2bc1c.l
0317D4: 0C41 0048                cmpi.w  #$48, D1
0317D8: 63FF FFFF E330           bls     $2fb0a; (2+)
0317DE: 0600 0010                addi.b  #$10, D0
0317E2: 0240 00E0                andi.w  #$e0, D0
0317E6: 3540 00D8                move.w  D0, ($d8,A2)
0317EA: 4EB9 0003 02E0           jsr     $302e0.l
0317F0: 660E                     bne     $31800
0317F2: 342A 0040                move.w  ($40,A2), D2
0317F6: 4A2B 0019                tst.b   ($19,A3)
0317FA: 670A                     beq     $31806
0317FC: 5C42                     addq.w  #6, D2
0317FE: 6006                     bra     $31806
031800: 342A 0040                move.w  ($40,A2), D2
031804: 5742                     subq.w  #3, D2
031806: 3540 005C                move.w  D0, ($5c,A2)
03180A: 4EF9 0002 F9F0           jmp     $2f9f0.l
031810: 357C FFFF 008A           move.w  #$ffff, ($8a,A2)
031816: 6004                     bra     $3181c
031818: 426A 008A                clr.w   ($8a,A2)
03181C: 3B7C 0011 0836           move.w  #$11, ($836,A5)
031822: 08D2 0005                bset    #$5, (A2)
031826: 426A 0088                clr.w   ($88,A2)
03182A: 426A 0004                clr.w   ($4,A2)
03182E: 356A 0070 005E           move.w  ($70,A2), ($5e,A2)
031834: 357C 0010 0058           move.w  #$10, ($58,A2)
03183A: 357C 0000 005A           move.w  #$0, ($5a,A2)
031840: 4A2D 3B48                tst.b   ($3b48,A5)
031844: 6B1C                     bmi     $31862
031846: 536A 0058                subq.w  #1, ($58,A2)
03184A: 6B00 00F8                bmi     $31944
03184E: 4EBA 03CA                jsr     ($3ca,PC) ; ($31c1a)
031852: 4EBA 035C                jsr     ($35c,PC) ; ($31bb0)
031856: 3F3C 0001                move.w  #$1, -(A7)
03185A: 4EB8 0974                jsr     $974.w
03185E: 544F                     addq.w  #2, A7
031860: 60DE                     bra     $31840
031862: 357C 0003 0058           move.w  #$3, ($58,A2)
031868: 357C 0001 005A           move.w  #$1, ($5a,A2)
03186E: 082A 0006 0001           btst    #$6, ($1,A2)
031874: 6700 00CE                beq     $31944
031878: 536A 0058                subq.w  #1, ($58,A2)
03187C: 6B34                     bmi     $318b2
03187E: 4EBA 039A                jsr     ($39a,PC) ; ($31c1a)
031882: 302A 005E                move.w  ($5e,A2), D0
031886: 0600 0010                addi.b  #$10, D0
03188A: EA08                     lsr.b   #5, D0
03188C: 4CBB 0003 0520 00FE      movem.w ($fe,PC,D0.w*4), D0-D1
031894: D06A 0006                add.w   ($6,A2), D0
031898: D26A 0008                add.w   ($8,A2), D1
03189C: 343C 0200                move.w  #$200, D2
0318A0: 48AD 0007 3B4E           movem.w D0-D2, ($3b4e,A5)
0318A6: 3F3C 0001                move.w  #$1, -(A7)
0318AA: 4EB8 0974                jsr     $974.w
0318AE: 544F                     addq.w  #2, A7
0318B0: 60BC                     bra     $3186e
0318B2: 4A6A 008A                tst.w   ($8a,A2)
0318B6: 676C                     beq     $31924
0318B8: 357C 0002 005A           move.w  #$2, ($5a,A2)
0318BE: 4EBA 035A                jsr     ($35a,PC) ; ($31c1a)
0318C2: 302A 005E                move.w  ($5e,A2), D0
0318C6: 0600 0010                addi.b  #$10, D0
0318CA: EA08                     lsr.b   #5, D0
0318CC: 4CBB 0003 0520 00DE      movem.w ($de,PC,D0.w*4), D0-D1
0318D4: D06A 0006                add.w   ($6,A2), D0
0318D8: D26A 0008                add.w   ($8,A2), D1
0318DC: 343C 01A0                move.w  #$1a0, D2
0318E0: 48AD 0007 3B4E           movem.w D0-D2, ($3b4e,A5)
0318E6: 3F3C 0001                move.w  #$1, -(A7)
0318EA: 4EB8 0974                jsr     $974.w
0318EE: 544F                     addq.w  #2, A7
0318F0: 082A 0006 0001           btst    #$6, ($1,A2)
0318F6: 674C                     beq     $31944
0318F8: 302A 005C                move.w  ($5c,A2), D0
0318FC: 4EB9 0003 03BA           jsr     $303ba.l
031902: 082A 0004 0029           btst    #$4, ($29,A2)
031908: 670A                     beq     $31914
03190A: 723F                     moveq   #$3f, D1
03190C: 243C FFE0 0000           move.l  #$ffe00000, D2
031912: 6008                     bra     $3191c
031914: 7241                     moveq   #$41, D1
031916: 243C 000D 8000           move.l  #$d8000, D2
03191C: 4EB9 0002 AFA6           jsr     $2afa6.l
031922: 6020                     bra     $31944
031924: 302A 005C                move.w  ($5c,A2), D0
031928: 082A 0005 0029           btst    #$5, ($29,A2)
03192E: 6708                     beq     $31938
031930: 323C 0500                move.w  #$500, D1
031934: 7422                     moveq   #$22, D2
031936: 6006                     bra     $3193e
031938: 323C 0900                move.w  #$900, D1
03193C: 742A                     moveq   #$2a, D2
03193E: 4EB9 0002 B0E2           jsr     $2b0e2.l
031944: 357C 000C 0058           move.w  #$c, ($58,A2)
03194A: 357C 0002 005A           move.w  #$2, ($5a,A2)
031950: 536A 0058                subq.w  #1, ($58,A2)
031954: 6B10                     bmi     $31966
031956: 4EBA 02C2                jsr     ($2c2,PC) ; ($31c1a)
03195A: 3F3C 0001                move.w  #$1, -(A7)
03195E: 4EB8 0974                jsr     $974.w
031962: 544F                     addq.w  #2, A7
031964: 60EA                     bra     $31950
031966: 357C 0006 0058           move.w  #$6, ($58,A2)
03196C: 357C 0003 005A           move.w  #$3, ($5a,A2)
031972: 0892 0005                bclr    #$5, (A2)
031976: 536A 0058                subq.w  #1, ($58,A2)
03197A: 6B10                     bmi     $3198c
03197C: 4EBA 029C                jsr     ($29c,PC) ; ($31c1a)
031980: 3F3C 0001                move.w  #$1, -(A7)
031984: 4EB8 0974                jsr     $974.w
031988: 544F                     addq.w  #2, A7
03198A: 60EA                     bra     $31976
03198C: 4E75                     rts
