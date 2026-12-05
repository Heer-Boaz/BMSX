; powergoal_ai_defend
; C: logic/recovered_ai_support.c :: powergoal_ai_defend
; Contract: reconstructed; source SHA256: be70f8f33c2571cf7db773dff6c90743726a7abbe90efed5b8c591509d3eb22b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x03127e
; 
; Validation: build/pwrgoal/ai-support/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x03127e
03127E: 4A6D1B88                 tst.w   ($1b88,A5)
031282: 6A0C                     bpl     $31290
031284: 4A2D3B48                 tst.b   ($3b48,A5)
031288: 6A000146                 bpl     $313d0
03128C: 60000222                 bra     $314b0
031290: 0C6A011000BC             cmpi.w  #$110, ($bc,A2)
031296: 6606                     bne     $3129e
031298: 4EF2016100BE             jmp     ([$be,A2])
03129E: 4A2B0019                 tst.b   ($19,A3)
0312A2: 671E                     beq     $312c2
0312A4: 4A2B0016                 tst.b   ($16,A3)
0312A8: 6618                     bne     $312c2
0312AA: 302A0024                 move.w  ($24,A2), D0
0312AE: B06B0024                 cmp.w   ($24,A3), D0
0312B2: 670000AC                 beq     $31360
0312B6: B06B0026                 cmp.w   ($26,A3), D0
0312BA: 67000060                 beq     $3131c
0312BE: 6000049C                 bra     $3175c
0312C2: 302A0024                 move.w  ($24,A2), D0
0312C6: B06B0024                 cmp.w   ($24,A3), D0
0312CA: 66000490                 bne     $3175c
0312CE: 4A2B0016                 tst.b   ($16,A3)
0312D2: 6648                     bne     $3131c
0312D4: 7000                     moveq   #$0, D0
0312D6: 102A004B                 move.b  ($4b,A2), D0
0312DA: D06B001A                 add.w   ($1a,A3), D0
0312DE: E948                     lsl.w   #4, D0
0312E0: 064004E0                 addi.w  #$4e0, D0
0312E4: B06A0076                 cmp.w   ($76,A2), D0
0312E8: 65000472                 bcs     $3175c
0312EC: 302A004C                 move.w  ($4c,A2), D0
0312F0: 064000A4                 addi.w  #$a4, D0
0312F4: 0C400148                 cmpi.w  #$148, D0
0312F8: 62000462                 bhi     $3175c
0312FC: 7000                     moveq   #$0, D0
0312FE: D02A004B                 add.b   ($4b,A2), D0
031302: D02A0048                 add.b   ($48,A2), D0
031306: E248                     lsr.w   #1, D0
031308: D06B001A                 add.w   ($1a,A3), D0
03130C: 4440                     neg.w   D0
03130E: 06400028                 addi.w  #$28, D0
031312: B06B0056                 cmp.w   ($56,A3), D0
031316: 6EFF00001F1E             bgt     $33236; (2+)
03131C: 357C011000BC             move.w  #$110, ($bc,A2)
031322: 257C0003132A00BE         move.l  #$3132a, ($be,A2)
03132A: 4A2B0019                 tst.b   ($19,A3)
03132E: 671A                     beq     $3134a
031330: 4A2B0016                 tst.b   ($16,A3)
031334: 6614                     bne     $3134a
031336: 302A0024                 move.w  ($24,A2), D0
03133A: B06B0024                 cmp.w   ($24,A3), D0
03133E: 6720                     beq     $31360
031340: B06B0026                 cmp.w   ($26,A3), D0
031344: 6710                     beq     $31356
031346: 600003B8                 bra     $31700
03134A: 302A0024                 move.w  ($24,A2), D0
03134E: B06B0024                 cmp.w   ($24,A3), D0
031352: 660003AC                 bne     $31700
031356: 4CAD000C1B84             movem.w ($1b84,A5), D2-D3
03135C: 60000440                 bra     $3179e
031360: 357C011000BC             move.w  #$110, ($bc,A2)
031366: 257C0003137200BE         move.l  #$31372, ($be,A2)
03136E: 426A00BA                 clr.w   ($ba,A2)
031372: 302A0024                 move.w  ($24,A2), D0
031376: B06B0024                 cmp.w   ($24,A3), D0
03137A: 6708                     beq     $31384
03137C: B06B0026                 cmp.w   ($26,A3), D0
031380: 6600037E                 bne     $31700
031384: 0C6A00480076             cmpi.w  #$48, ($76,A2)
03138A: 630A                     bls     $31396
03138C: 356A007400D8             move.w  ($74,A2), ($d8,A2)
031392: 60000456                 bra     $317ea
031396: 4A6A0078                 tst.w   ($78,A2)
03139A: 6BFFFFFFE76E             bmi     $2fb0a; (2+)
0313A0: 302A0006                 move.w  ($6,A2), D0
0313A4: 06401400                 addi.w  #$1400, D0
0313A8: 0C402800                 cmpi.w  #$2800, D0
0313AC: 650E                     bcs     $313bc
0313AE: 102DE860                 move.b  (-$17a0,A5), D0
0313B2: 0240007F                 andi.w  #$7f, D0
0313B6: 66FFFFFFE752             bne     $2fb0a; (2+)
0313BC: 4CAA0003007E             movem.w ($7e,A2), D0-D1
0313C2: 4EB900030336             jsr     $30336.l
0313C8: 66FFFFFFE740             bne     $2fb0a; (2+)
0313CE: 4E75                     rts
0313D0: 4A2B006C                 tst.b   ($6c,A3)
0313D4: 6A000386                 bpl     $3175c
0313D8: 0C6A012000BC             cmpi.w  #$120, ($bc,A2)
0313DE: 6606                     bne     $313e6
0313E0: 4EF2016100BE             jmp     ([$be,A2])
0313E6: 302A0024                 move.w  ($24,A2), D0
0313EA: B06B0024                 cmp.w   ($24,A3), D0
0313EE: 6600036C                 bne     $3175c
0313F2: 4A2B0019                 tst.b   ($19,A3)
0313F6: 664E                     bne     $31446
0313F8: 4A2B0016                 tst.b   ($16,A3)
0313FC: 6648                     bne     $31446
0313FE: 7000                     moveq   #$0, D0
031400: 102A004B                 move.b  ($4b,A2), D0
031404: D06B001A                 add.w   ($1a,A3), D0
031408: E948                     lsl.w   #4, D0
03140A: 064001C0                 addi.w  #$1c0, D0
03140E: B06A0076                 cmp.w   ($76,A2), D0
031412: 65000348                 bcs     $3175c
031416: 302A004C                 move.w  ($4c,A2), D0
03141A: 064000A4                 addi.w  #$a4, D0
03141E: 0C400148                 cmpi.w  #$148, D0
031422: 62000338                 bhi     $3175c
031426: 7000                     moveq   #$0, D0
031428: D02A004B                 add.b   ($4b,A2), D0
03142C: D02A0048                 add.b   ($48,A2), D0
031430: E248                     lsr.w   #1, D0
031432: D06B001A                 add.w   ($1a,A3), D0
031436: 4440                     neg.w   D0
031438: 0640002B                 addi.w  #$2b, D0
03143C: B06B0056                 cmp.w   ($56,A3), D0
031440: 6EFF00001DF4             bgt     $33236; (2+)
031446: 357C012000BC             move.w  #$120, ($bc,A2)
03144C: 257C0003145400BE         move.l  #$31454, ($be,A2)
031454: 302A0024                 move.w  ($24,A2), D0
031458: B06B0024                 cmp.w   ($24,A3), D0
03145C: 660002A2                 bne     $31700
031460: 4A2B0019                 tst.b   ($19,A3)
031464: 6734                     beq     $3149a
031466: 4A2B0016                 tst.b   ($16,A3)
03146A: 662E                     bne     $3149a
03146C: 4A6A0078                 tst.w   ($78,A2)
031470: 6B28                     bmi     $3149a
031472: 302A0006                 move.w  ($6,A2), D0
031476: 06401400                 addi.w  #$1400, D0
03147A: 0C402800                 cmpi.w  #$2800, D0
03147E: 650A                     bcs     $3148a
031480: 102DE860                 move.b  (-$17a0,A5), D0
031484: 0240007F                 andi.w  #$7f, D0
031488: 6610                     bne     $3149a
03148A: 4CAA0003007E             movem.w ($7e,A2), D0-D1
031490: 4EB900030336             jsr     $30336.l
031496: 6602                     bne     $3149a
031498: 4E75                     rts
03149A: 0C6A00480076             cmpi.w  #$48, ($76,A2)
0314A0: 63FFFFFFE668             bls     $2fb0a; (2+)
0314A6: 356A007400D8             move.w  ($74,A2), ($d8,A2)
0314AC: 6000033C                 bra     $317ea
0314B0: 0C6A013000BC             cmpi.w  #$130, ($bc,A2)
0314B6: 6606                     bne     $314be
0314B8: 4EF2016100BE             jmp     ([$be,A2])
0314BE: 4A2B0019                 tst.b   ($19,A3)
0314C2: 671E                     beq     $314e2
0314C4: 4A2B0016                 tst.b   ($16,A3)
0314C8: 6618                     bne     $314e2
0314CA: 302A0024                 move.w  ($24,A2), D0
0314CE: B06B0024                 cmp.w   ($24,A3), D0
0314D2: 670000D4                 beq     $315a8
0314D6: B06B0026                 cmp.w   ($26,A3), D0
0314DA: 670000CC                 beq     $315a8
0314DE: 6000027C                 bra     $3175c
0314E2: 302A0024                 move.w  ($24,A2), D0
0314E6: B06B0024                 cmp.w   ($24,A3), D0
0314EA: 66000270                 bne     $3175c
0314EE: 4A2B0016                 tst.b   ($16,A3)
0314F2: 6648                     bne     $3153c
0314F4: 7000                     moveq   #$0, D0
0314F6: 102A004B                 move.b  ($4b,A2), D0
0314FA: D06B001A                 add.w   ($1a,A3), D0
0314FE: E948                     lsl.w   #4, D0
031500: 064004B0                 addi.w  #$4b0, D0
031504: B06A0076                 cmp.w   ($76,A2), D0
031508: 65000252                 bcs     $3175c
03150C: 302A004C                 move.w  ($4c,A2), D0
031510: 064000A4                 addi.w  #$a4, D0
031514: 0C400148                 cmpi.w  #$148, D0
031518: 62000242                 bhi     $3175c
03151C: 7000                     moveq   #$0, D0
03151E: D02A004B                 add.b   ($4b,A2), D0
031522: D02A0048                 add.b   ($48,A2), D0
031526: E248                     lsr.w   #1, D0
031528: D06B001A                 add.w   ($1a,A3), D0
03152C: 4440                     neg.w   D0
03152E: 06400028                 addi.w  #$28, D0
031532: B06B0056                 cmp.w   ($56,A3), D0
031536: 6EFF00001CFE             bgt     $33236; (2+)
03153C: 357C013000BC             move.w  #$130, ($bc,A2)
031542: 257C0003156800BE         move.l  #$31568, ($be,A2)
03154A: 7000                     moveq   #$0, D0
03154C: 102A004B                 move.b  ($4b,A2), D0
031550: D06B001A                 add.w   ($1a,A3), D0
031554: D040                     add.w   D0, D0
031556: 322D0124                 move.w  ($124,A5), D1
03155A: D241                     add.w   D1, D1
03155C: D041                     add.w   D1, D0
03155E: 4440                     neg.w   D0
031560: 0640003E                 addi.w  #$3e, D0
031564: 354000BA                 move.w  D0, ($ba,A2)
031568: 4A2B0016                 tst.b   ($16,A3)
03156C: 6620                     bne     $3158e
03156E: 536A00BA                 subq.w  #1, ($ba,A2)
031572: 6B34                     bmi     $315a8
031574: 4A2B0019                 tst.b   ($19,A3)
031578: 6714                     beq     $3158e
03157A: 302A0024                 move.w  ($24,A2), D0
03157E: B06B0024                 cmp.w   ($24,A3), D0
031582: 6724                     beq     $315a8
031584: B06B0026                 cmp.w   ($26,A3), D0
031588: 671E                     beq     $315a8
03158A: 60000174                 bra     $31700
03158E: 302A0024                 move.w  ($24,A2), D0
031592: B06B0024                 cmp.w   ($24,A3), D0
031596: 66000168                 bne     $31700
03159A: 206D1B8A                 movea.l ($1b8a,A5), A0
03159E: 4CA8000C0006             movem.w ($6,A0), D2-D3
0315A4: 600001F8                 bra     $3179e
0315A8: 357C013000BC             move.w  #$130, ($bc,A2)
0315AE: 257C000315BA00BE         move.l  #$315ba, ($be,A2)
0315B6: 426A00BA                 clr.w   ($ba,A2)
0315BA: 302A0024                 move.w  ($24,A2), D0
0315BE: B06B0024                 cmp.w   ($24,A3), D0
0315C2: 6710                     beq     $315d4
0315C4: B06B0026                 cmp.w   ($26,A3), D0
0315C8: 66000136                 bne     $31700
0315CC: 4A2B0019                 tst.b   ($19,A3)
0315D0: 6700012E                 beq     $31700
0315D4: 536A00BA                 subq.w  #1, ($ba,A2)
0315D8: 6A000210                 bpl     $317ea
0315DC: 0C6A03000076             cmpi.w  #$300, ($76,A2)
0315E2: 6264                     bhi     $31648
0315E4: 102DE861                 move.b  (-$179f,A5), D0
0315E8: 0240003F                 andi.w  #$3f, D0
0315EC: 7200                     moveq   #$0, D1
0315EE: 122A004B                 move.b  ($4b,A2), D1
0315F2: E449                     lsr.w   #2, D1
0315F4: D26B001A                 add.w   ($1a,A3), D1
0315F8: B041                     cmp.w   D1, D0
0315FA: 630000AA                 bls     $316a6
0315FE: 7200                     moveq   #$0, D1
031600: 7204                     moveq   #$4, D1
031602: 06421400                 addi.w  #$1400, D2
031606: 0C422800                 cmpi.w  #$2800, D2
03160A: 6502                     bcs     $3160e
03160C: 7201                     moveq   #$1, D1
03160E: 4441                     neg.w   D1
031610: 06410040                 addi.w  #$40, D1
031614: B240                     cmp.w   D0, D1
031616: 6230                     bhi     $31648
031618: 4A6A0030                 tst.w   ($30,A2)
03161C: 6708                     beq     $31626
03161E: 082D0000E860             btst    #$0, (-$17a0,A5)
031624: 6722                     beq     $31648
031626: 4A6A0078                 tst.w   ($78,A2)
03162A: 6B1C                     bmi     $31648
03162C: 083200060162007A0001     btst    #$6, ([$7a,A2],$1)
031636: 6710                     beq     $31648
031638: 4CAA0003007E             movem.w ($7e,A2), D0-D1
03163E: 4EB900030336             jsr     $30336.l
031644: 6602                     bne     $31648
031646: 4E75                     rts
031648: 7000                     moveq   #$0, D0
03164A: D02A004B                 add.b   ($4b,A2), D0
03164E: D02A0048                 add.b   ($48,A2), D0
031652: E448                     lsr.w   #2, D0
031654: D06B001A                 add.w   ($1a,A3), D0
031658: 4440                     neg.w   D0
03165A: 06400018                 addi.w  #$18, D0
03165E: 354000BA                 move.w  D0, ($ba,A2)
031662: 0C6A00300076             cmpi.w  #$30, ($76,A2)
031668: 63FFFFFFE4A0             bls     $2fb0a; (2+)
03166E: 302A0074                 move.w  ($74,A2), D0
031672: 06000010                 addi.b  #$10, D0
031676: 020000E0                 andi.b  #$e0, D0
03167A: 354000D8                 move.w  D0, ($d8,A2)
03167E: 3200                     move.w  D0, D1
031680: 926A005C                 sub.w   ($5c,A2), D1
031684: 06010098                 addi.b  #-$68, D1
031688: 0C010030                 cmpi.b  #$30, D1
03168C: 6200015C                 bhi     $317ea
031690: 426A00BA                 clr.w   ($ba,A2)
031694: 3540005C                 move.w  D0, ($5c,A2)
031698: 06000080                 addi.b  #-$80, D0
03169C: 3540005E                 move.w  D0, ($5e,A2)
0316A0: 4EF900015442             jmp     $15442.l
0316A6: 257C000316D200BE         move.l  #$316d2, ($be,A2)
0316AE: 256A007400D8             move.l  ($74,A2), ($d8,A2)
0316B4: 7000                     moveq   #$0, D0
0316B6: 102A004B                 move.b  ($4b,A2), D0
0316BA: D02A0048                 add.b   ($48,A2), D0
0316BE: E648                     lsr.w   #3, D0
0316C0: 322B001A                 move.w  ($1a,A3), D1
0316C4: E249                     lsr.w   #1, D1
0316C6: D041                     add.w   D1, D0
0316C8: 4440                     neg.w   D0
0316CA: 0640000A                 addi.w  #$a, D0
0316CE: 354000BA                 move.w  D0, ($ba,A2)
0316D2: 536A00BA                 subq.w  #1, ($ba,A2)
0316D6: 6B16                     bmi     $316ee
0316D8: 4EB9000302E0             jsr     $302e0.l
0316DE: 3540005C                 move.w  D0, ($5c,A2)
0316E2: 342A0040                 move.w  ($40,A2), D2
0316E6: 5742                     subq.w  #3, D2
0316E8: 4EF90002F9F0             jmp     $2f9f0.l
0316EE: 356A00D8005C             move.w  ($d8,A2), ($5c,A2)
0316F4: 357CFFFF00BC             move.w  #$ffff, ($bc,A2)
0316FA: 4EF900015B18             jmp     $15b18.l
031700: 257C0003170E00BE         move.l  #$3170e, ($be,A2)
031708: 357C000800BA             move.w  #$8, ($ba,A2)
03170E: 536A00BA                 subq.w  #1, ($ba,A2)
031712: 6B08                     bmi     $3171c
031714: 7400                     moveq   #$0, D2
031716: 4EF90002FA30             jmp     $2fa30.l
03171C: 257C0003174200BE         move.l  #$31742, ($be,A2)
031724: 426A0088                 clr.w   ($88,A2)
031728: 7000                     moveq   #$0, D0
03172A: 102A004B                 move.b  ($4b,A2), D0
03172E: D02A0048                 add.b   ($48,A2), D0
031732: E248                     lsr.w   #1, D0
031734: D06B001A                 add.w   ($1a,A3), D0
031738: 4440                     neg.w   D0
03173A: 06400026                 addi.w  #$26, D0
03173E: 354000BA                 move.w  D0, ($ba,A2)
031742: 536A00BA                 subq.w  #1, ($ba,A2)
031746: 6A0E                     bpl     $31756
031748: 357C015000BC             move.w  #$150, ($bc,A2)
03174E: 257C0003323600BE         move.l  #$33236, ($be,A2)
031756: 4EF900033236             jmp     $33236.l
03175C: 0C6A015000BC             cmpi.w  #$150, ($bc,A2)
031762: 6606                     bne     $3176a
031764: 4EF2016100BE             jmp     ([$be,A2])
03176A: 357C015000BC             move.w  #$150, ($bc,A2)
031770: 357C000800BA             move.w  #$8, ($ba,A2)
031776: 257C0003177E00BE         move.l  #$3177e, ($be,A2)
03177E: 536A00BA                 subq.w  #1, ($ba,A2)
031782: 6B08                     bmi     $3178c
031784: 7400                     moveq   #$0, D2
031786: 4EF90002FA30             jmp     $2fa30.l
03178C: 257C0003323600BE         move.l  #$33236, ($be,A2)
031794: 426A0088                 clr.w   ($88,A2)
031798: 4EF900033236             jmp     $33236.l
03179E: 302D3BD0                 move.w  ($3bd0,A5), D0
0317A2: 4A2B0017                 tst.b   ($17,A3)
0317A6: 6704                     beq     $317ac
0317A8: 302D3BCC                 move.w  ($3bcc,A5), D0
0317AC: 7200                     moveq   #$0, D1
0317AE: 122A004B                 move.b  ($4b,A2), D1
0317B2: D26B001A                 add.w   ($1a,A3), D1
0317B6: E549                     lsl.w   #2, D1
0317B8: 4441                     neg.w   D1
0317BA: 06410220                 addi.w  #$220, D1
0317BE: 4EB82062                 jsr     $2062.w
0317C2: D042                     add.w   D2, D0
0317C4: D243                     add.w   D3, D1
0317C6: 906A0006                 sub.w   ($6,A2), D0
0317CA: 926A0008                 sub.w   ($8,A2), D1
0317CE: 4EB90002BC1C             jsr     $2bc1c.l
0317D4: 0C410048                 cmpi.w  #$48, D1
0317D8: 63FFFFFFE330             bls     $2fb0a; (2+)
0317DE: 06000010                 addi.b  #$10, D0
0317E2: 024000E0                 andi.w  #$e0, D0
0317E6: 354000D8                 move.w  D0, ($d8,A2)
0317EA: 4EB9000302E0             jsr     $302e0.l
0317F0: 660E                     bne     $31800
0317F2: 342A0040                 move.w  ($40,A2), D2
0317F6: 4A2B0019                 tst.b   ($19,A3)
0317FA: 670A                     beq     $31806
0317FC: 5C42                     addq.w  #6, D2
0317FE: 6006                     bra     $31806
031800: 342A0040                 move.w  ($40,A2), D2
031804: 5742                     subq.w  #3, D2
031806: 3540005C                 move.w  D0, ($5c,A2)
03180A: 4EF90002F9F0             jmp     $2f9f0.l
