; powergoal_ai_formation_target
; C: logic/recovered_ai_support.c :: powergoal_ai_formation_target
; Contract: reconstructed; source SHA256: be70f8f33c2571cf7db773dff6c90743726a7abbe90efed5b8c591509d3eb22b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x033002
; 
; Validation: build/pwrgoal/ai-support/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x033002
033002: 082A00010001             btst    #$1, ($1,A2)
033008: 6600017C                 bne     $33186
03300C: 382D0090                 move.w  ($90,A5), D4
033010: 6716                     beq     $33028
033012: 0C440003                 cmpi.w  #$3, D4
033016: 6760                     beq     $33078
033018: 0C440004                 cmpi.w  #$4, D4
03301C: 67000194                 beq     $331b2
033020: 0C440005                 cmpi.w  #$5, D4
033024: 670001FA                 beq     $33220
033028: 4A6D1B88                 tst.w   ($1b88,A5)
03302C: 6A0E                     bpl     $3303c
03302E: 4A2D3B48                 tst.b   ($3b48,A5)
033032: 6B10                     bmi     $33044
033034: 4CAD000C3B4E             movem.w ($3b4e,A5), D2-D3
03303A: 6012                     bra     $3304e
03303C: 4CAD000C1B84             movem.w ($1b84,A5), D2-D3
033042: 600A                     bra     $3304e
033044: 206D1B8A                 movea.l ($1b8a,A5), A0
033048: 4CA8000C0006             movem.w ($6,A0), D2-D3
03304E: 4A6B0018                 tst.w   ($18,A3)
033052: 6610                     bne     $33064
033054: 4A2B0017                 tst.b   ($17,A3)
033058: 6606                     bne     $33060
03305A: 04420300                 subi.w  #$300, D2
03305E: 6004                     bra     $33064
033060: 06420300                 addi.w  #$300, D2
033064: 4EBA030E                 jsr     ($30e,PC) ; ($33374)
033068: 4EBA0330                 jsr     ($330,PC) ; ($3339a)
03306C: D042                     add.w   D2, D0
03306E: D243                     add.w   D3, D1
033070: 48AA000300CC             movem.w D0-D1, ($cc,A2)
033076: 4E75                     rts
033078: 4CAD000C014C             movem.w ($14c,A5), D2-D3
03307E: 4A6D06D6                 tst.w   ($6d6,A5)
033082: 666E                     bne     $330f2
033084: 4A2B0018                 tst.b   ($18,A3)
033088: 6700008E                 beq     $33118
03308C: 4A2B0017                 tst.b   ($17,A3)
033090: 6708                     beq     $3309a
033092: 4CAD00033BCC             movem.w ($3bcc,A5), D0-D1
033098: 6006                     bra     $330a0
03309A: 4CAD00033BD0             movem.w ($3bd0,A5), D0-D1
0330A0: 04410800                 subi.w  #$800, D1
0330A4: 6A04                     bpl     $330aa
0330A6: 7200                     moveq   #$0, D1
0330A8: 6008                     bra     $330b2
0330AA: 0C410500                 cmpi.w  #$500, D1
0330AE: 6468                     bcc     $33118
0330B0: E049                     lsr.w   #8, D1
0330B2: 4441                     neg.w   D1
0330B4: 5A41                     addq.w  #5, D1
0330B6: 41FA06DC                 lea     ($6dc,PC) ; ($33794), A0
0330BA: 3818                     move.w  (A0)+, D4
0330BC: B86A0024                 cmp.w   ($24,A2), D4
0330C0: 670A                     beq     $330cc
0330C2: D0FC0004                 adda.w  #$4, A0
0330C6: 51C9FFF2                 dbra    D1, $330ba
0330CA: 604C                     bra     $33118
0330CC: 08EA00010001             bset    #$1, ($1,A2)
0330D2: D058                     add.w   (A0)+, D0
0330D4: 3218                     move.w  (A0)+, D1
0330D6: 4EB82062                 jsr     $2062.w
0330DA: D042                     add.w   D2, D0
0330DC: D243                     add.w   D3, D1
0330DE: 0C401C00                 cmpi.w  #$1c00, D0
0330E2: 6E34                     bgt     $33118
0330E4: 0C40E400                 cmpi.w  #-$1c00, D0
0330E8: 6D2E                     blt     $33118
0330EA: 48AA000300CC             movem.w D0-D1, ($cc,A2)
0330F0: 4E75                     rts
0330F2: 4EBA0280                 jsr     ($280,PC) ; ($33374)
0330F6: 3802                     move.w  D2, D4
0330F8: E444                     asr.w   #2, D4
0330FA: 9444                     sub.w   D4, D2
0330FC: E244                     asr.w   #1, D4
0330FE: 9444                     sub.w   D4, D2
033100: 4A2B0018                 tst.b   ($18,A3)
033104: 6702                     beq     $33108
033106: 9444                     sub.w   D4, D2
033108: 4EBA0290                 jsr     ($290,PC) ; ($3339a)
03310C: D042                     add.w   D2, D0
03310E: D243                     add.w   D3, D1
033110: 48AA000300CC             movem.w D0-D1, ($cc,A2)
033116: 4E75                     rts
033118: 4EBA025A                 jsr     ($25a,PC) ; ($33374)
03311C: 4EBA027C                 jsr     ($27c,PC) ; ($3339a)
033120: D042                     add.w   D2, D0
033122: D243                     add.w   D3, D1
033124: 342D014C                 move.w  ($14c,A5), D2
033128: 9440                     sub.w   D0, D2
03312A: 06420300                 addi.w  #$300, D2
03312E: 0C420600                 cmpi.w  #$600, D2
033132: 624A                     bhi     $3317e
033134: 362D014E                 move.w  ($14e,A5), D3
033138: 9641                     sub.w   D1, D3
03313A: 06430300                 addi.w  #$300, D3
03313E: 0C430600                 cmpi.w  #$600, D3
033142: 623A                     bhi     $3317e
033144: 3400                     move.w  D0, D2
033146: 06421000                 addi.w  #$1000, D2
03314A: 0C422000                 cmpi.w  #$2000, D2
03314E: 6218                     bhi     $33168
033150: 4A40                     tst.w   D0
033152: 6B0A                     bmi     $3315e
033154: 302D014C                 move.w  ($14c,A5), D0
033158: 06400300                 addi.w  #$300, D0
03315C: 6020                     bra     $3317e
03315E: 302D014C                 move.w  ($14c,A5), D0
033162: 04400300                 subi.w  #$300, D0
033166: 6016                     bra     $3317e
033168: 4A41                     tst.w   D1
03316A: 6B0A                     bmi     $33176
03316C: 322D014E                 move.w  ($14e,A5), D1
033170: 06410300                 addi.w  #$300, D1
033174: 6008                     bra     $3317e
033176: 322D014E                 move.w  ($14e,A5), D1
03317A: 04410300                 subi.w  #$300, D1
03317E: 48AA000300CC             movem.w D0-D1, ($cc,A2)
033184: 4E75                     rts
033186: 0C6D00030090             cmpi.w  #$3, ($90,A5)
03318C: 6608                     bne     $33196
03318E: 4A6D06D6                 tst.w   ($6d6,A5)
033192: 6616                     bne     $331aa
033194: 601A                     bra     $331b0
033196: 4A6D0090                 tst.w   ($90,A5)
03319A: 660E                     bne     $331aa
03319C: 102D3B48                 move.b  ($3b48,A5), D0
0331A0: 6B08                     bmi     $331aa
0331A2: 0C6D00203B84             cmpi.w  #$20, ($3b84,A5)
0331A8: 6306                     bls     $331b0
0331AA: 08AA00010001             bclr    #$1, ($1,A2)
0331B0: 4E75                     rts
0331B2: 0C6D000206D6             cmpi.w  #$2, ($6d6,A5)
0331B8: 6766                     beq     $33220
0331BA: 4CAD000C06E6             movem.w ($6e6,A5), D2-D3
0331C0: 0C6D000106D6             cmpi.w  #$1, ($6d6,A5)
0331C6: 672A                     beq     $331f2
0331C8: 3002                     move.w  D2, D0
0331CA: 06401200                 addi.w  #$1200, D0
0331CE: 0C402400                 cmpi.w  #$2400, D0
0331D2: 621E                     bhi     $331f2
0331D4: 4EBA019E                 jsr     ($19e,PC) ; ($33374)
0331D8: 4EBA01D0                 jsr     ($1d0,PC) ; ($333aa)
0331DC: 04431000                 subi.w  #$1000, D3
0331E0: E443                     asr.w   #2, D3
0331E2: 06431000                 addi.w  #$1000, D3
0331E6: D042                     add.w   D2, D0
0331E8: D243                     add.w   D3, D1
0331EA: 48AA000300CC             movem.w D0-D1, ($cc,A2)
0331F0: 4E75                     rts
0331F2: 4EBA0180                 jsr     ($180,PC) ; ($33374)
0331F6: 3800                     move.w  D0, D4
0331F8: E644                     asr.w   #3, D4
0331FA: 9044                     sub.w   D4, D0
0331FC: E244                     asr.w   #1, D4
0331FE: 9044                     sub.w   D4, D0
033200: 4EBA01A8                 jsr     ($1a8,PC) ; ($333aa)
033204: 04431000                 subi.w  #$1000, D3
033208: E643                     asr.w   #3, D3
03320A: 06431000                 addi.w  #$1000, D3
03320E: 3802                     move.w  D2, D4
033210: E644                     asr.w   #3, D4
033212: D444                     add.w   D4, D2
033214: D042                     add.w   D2, D0
033216: D243                     add.w   D3, D1
033218: 48AA000300CC             movem.w D0-D1, ($cc,A2)
03321E: 4E75                     rts
033220: 4CAD000C06E6             movem.w ($6e6,A5), D2-D3
033226: 4EBA014C                 jsr     ($14c,PC) ; ($33374)
03322A: 06411000                 addi.w  #$1000, D1
03322E: 48AA000300CC             movem.w D0-D1, ($cc,A2)
033234: 4E75                     rts

; Code interval begins at 0x033374
033374: 3013                     move.w  (A3), D0
033376: 207B05200050             movea.l ($50,PC,D0.w*4), A0
03337C: 302A0024                 move.w  ($24,A2), D0
033380: 4CB000030400             movem.w (A0,D0.w*4), D0-D1
033386: 4A2B0017                 tst.b   ($17,A3)
03338A: 6704                     beq     $33390
03338C: 4440                     neg.w   D0
03338E: 4441                     neg.w   D1
033390: D06A00D0                 add.w   ($d0,A2), D0
033394: D26A00D2                 add.w   ($d2,A2), D1
033398: 4E75                     rts
03339A: 04431000                 subi.w  #$1000, D3
03339E: E243                     asr.w   #1, D3
0333A0: 3803                     move.w  D3, D4
0333A2: E444                     asr.w   #2, D4
0333A4: 9644                     sub.w   D4, D3
0333A6: 06431000                 addi.w  #$1000, D3
0333AA: 3802                     move.w  D2, D4
0333AC: E444                     asr.w   #2, D4
0333AE: 9444                     sub.w   D4, D2
0333B0: 0C421000                 cmpi.w  #$1000, D2
0333B4: 6F06                     ble     $333bc
0333B6: 343C1000                 move.w  #$1000, D2
0333BA: 600A                     bra     $333c6
0333BC: 0C42F000                 cmpi.w  #-$1000, D2
0333C0: 6C04                     bge     $333c6
0333C2: 343CF000                 move.w  #$f000, D2
0333C6: 4E75                     rts

; ROM DATA 0x0333c8..0x033474 exclusive: 43 original team-formation pointers
; SHA256 8b788a0ea04ab82c7cf320493389dddff237de9e8b7acabc6fad29594166dad0
0333C8: 000334740003349C000334C4000334EC dc.l $00033474, $0003349C, $000334C4, $000334EC
0333D8: 000335140003353C000335B40003349C dc.l $00033514, $0003353C, $000335B4, $0003349C
0333E8: 000335640003349C0003358C0003349C dc.l $00033564, $0003349C, $0003358C, $0003349C
0333F8: 000335B4000335DC000336040003362C dc.l $000335B4, $000335DC, $00033604, $0003362C
033408: 000336CC000335B400033654000334EC dc.l $000336CC, $000335B4, $00033654, $000334EC
033418: 000335B4000335DC000335DC000335DC dc.l $000335B4, $000335DC, $000335DC, $000335DC
033428: 0003356400033514000335B40003376C dc.l $00033564, $00033514, $000335B4, $0003376C
033438: 000334740003362C0003367C000336A4 dc.l $00033474, $0003362C, $0003367C, $000336A4
033448: 0003362C000336CC00033654000336F4 dc.l $0003362C, $000336CC, $00033654, $000336F4
033458: 0003371C000337440003349C000335DC dc.l $0003371C, $00033744, $0003349C, $000335DC
033468: 0003376C0003349C000336CC         dc.l $0003376C, $0003349C, $000336CC

; ROM DATA 0x033474..0x033794 exclusive: shared formation coordinate records
; SHA256 82872286d8dfae66f35bd264cb0b9c05059ca9e1973a2cbea171b76ac0de7178
033474: F7C40194F8F1FC0EFBE20650FDA6FA36 dc.w $F7C4, $0194, $F8F1, $FC0E, $FBE2, $0650, $FDA6, $FA36
033484: 012D021A041E06D7041EF92907A503F2 dc.w $012D, $021A, $041E, $06D7, $041E, $F929, $07A5, $03F2
033494: 07A5FC0E098F0000F7C40543F8F1FB44 dc.w $07A5, $FC0E, $098F, $0000, $F7C4, $0543, $F8F1, $FB44
0334A4: FC790194012D06D7FF6AFA36041E0000 dc.w $FC79, $0194, $012D, $06D7, $FF6A, $FA36, $041E, $0000
0334B4: 07A505CA07A5FA360969021A0969FDE6 dc.w $07A5, $05CA, $07A5, $FA36, $0969, $021A, $0969, $FDE6
0334C4: F8F10543F7C4FCD800960194FC79075E dc.w $F8F1, $0543, $F7C4, $FCD8, $0096, $0194, $FC79, $075E
0334D4: FDA6FA36041EFE6C088705CA0887FA36 dc.w $FDA6, $FA36, $041E, $FE6C, $0887, $05CA, $0887, $FA36
0334E4: 0969021A0969FDE6F7C405CAF7C4FABD dc.w $0969, $021A, $0969, $FDE6, $F7C4, $05CA, $F7C4, $FABD
0334F4: FD100328FD10FBCB038704350387FCD8 dc.w $FD10, $0328, $FD10, $FBCB, $0387, $0435, $0387, $FCD8
033504: 07A505CA08D2FA360969021A0969FDE6 dc.w $07A5, $05CA, $08D2, $FA36, $0969, $021A, $0969, $FDE6
033514: F7C40000FC790000F8F10650F8F1F9B0 dc.w $F7C4, $0000, $FC79, $0000, $F8F1, $0650, $F8F1, $F9B0
033524: 009606D70096F92903870000083C03F2 dc.w $0096, $06D7, $0096, $F929, $0387, $0000, $083C, $03F2
033534: 083CFC0E09690000F7C40000FD100000 dc.w $083C, $FC0E, $0969, $0000, $F7C4, $0000, $FD10, $0000
033544: FA1F05CAFA1FFA3602F0000005E106D7 dc.w $FA1F, $05CA, $FA1F, $FA36, $02F0, $0000, $05E1, $06D7
033554: 05E1F929083C03F2083CFC0E09690000 dc.w $05E1, $F929, $083C, $03F2, $083C, $FC0E, $0969, $0000
033564: F7C4FF7AFB4C0086FBE205CAFBE2FA36 dc.w $F7C4, $FF7A, $FB4C, $0086, $FBE2, $05CA, $FBE2, $FA36
033574: 02F0032802F0FCD8070F05CA070FFA36 dc.w $02F0, $0328, $02F0, $FCD8, $070F, $05CA, $070F, $FA36
033584: 096902A10969FD5FF7C40435F7C4FB44 dc.w $0969, $02A1, $0969, $FD5F, $F7C4, $0435, $F7C4, $FB44
033594: FB4C0650FD10FB44041E0000012D06D7 dc.w $FB4C, $0650, $FD10, $FB44, $041E, $0000, $012D, $06D7
0335A4: 012DF929070F03F2070FFC0E09690000 dc.w $012D, $F929, $070F, $03F2, $070F, $FC0E, $0969, $0000
0335B4: F8F10650F7C4FABDFB4C010D012D0650 dc.w $F8F1, $0650, $F7C4, $FABD, $FB4C, $010D, $012D, $0650
0335C4: FED3FA36025A0000083C05CA070FFABD dc.w $FED3, $FA36, $025A, $0000, $083C, $05CA, $070F, $FABD
0335D4: 05E1FF7A0969FDE6F7C40435F8F1FC51 dc.w $05E1, $FF7A, $0969, $FDE6, $F7C4, $0435, $F8F1, $FC51
0335E4: FDA60650FC79F929038702A102F0FCD8 dc.w $FDA6, $0650, $FC79, $F929, $0387, $02A1, $02F0, $FCD8
0335F4: 067805CA0678FA360969021A0969FDE6 dc.w $0678, $05CA, $0678, $FA36, $0969, $021A, $0969, $FDE6
033604: F7C40650F7C4FDE6FB4C0435FB4CF9B0 dc.w $F7C4, $0650, $F7C4, $FDE6, $FB4C, $0435, $FB4C, $F9B0
033614: 0387021A012DFCD807A505CA07A5FA36 dc.w $0387, $021A, $012D, $FCD8, $07A5, $05CA, $07A5, $FA36
033624: 0969021A0969FDE6F7C40435F7C4FBCB dc.w $0969, $021A, $0969, $FDE6, $F7C4, $0435, $F7C4, $FBCB
033634: FD100000FED306D7FED3F929041E0000 dc.w $FD10, $0000, $FED3, $06D7, $FED3, $F929, $041E, $0000
033644: 083C05CA07A5FA360969021A0969FDE6 dc.w $083C, $05CA, $07A5, $FA36, $0969, $021A, $0969, $FDE6
033654: F7C403AFFA1FFD5FFED3FF7AFB4C0650 dc.w $F7C4, $03AF, $FA1F, $FD5F, $FED3, $FF7A, $FB4C, $0650
033664: FB4CF9B0041E010D067805CA07A5FA36 dc.w $FB4C, $F9B0, $041E, $010D, $0678, $05CA, $07A5, $FA36
033674: 0969021A0969FDE6F9880650F988F9B0 dc.w $0969, $021A, $0969, $FDE6, $F988, $0650, $F988, $F9B0
033684: F7C40000FED30328FED3FCD8041E0000 dc.w $F7C4, $0000, $FED3, $0328, $FED3, $FCD8, $041E, $0000
033694: 07A505CA07A5FA360969021A0969FDE6 dc.w $07A5, $05CA, $07A5, $FA36, $0969, $021A, $0969, $FDE6
0336A4: F7C4FD5FFA1F0543FB4CFF7AFED30650 dc.w $F7C4, $FD5F, $FA1F, $0543, $FB4C, $FF7A, $FED3, $0650
0336B4: FD10F9B0025AFF7A067805CA05E1010D dc.w $FD10, $F9B0, $025A, $FF7A, $0678, $05CA, $05E1, $010D
0336C4: 0678FA3609690000FAB505CAFAB5FA36 dc.w $0678, $FA36, $0969, $0000, $FAB5, $05CA, $FAB5, $FA36
0336D4: F7C40000012D0543012DFABD03870000 dc.w $F7C4, $0000, $012D, $0543, $012D, $FABD, $0387, $0000
0336E4: 067805CA0678FA36096902A10969FD5F dc.w $0678, $05CA, $0678, $FA36, $0969, $02A1, $0969, $FD5F
0336F4: F7C4010DFA1FFEF300000000FBE205CA dc.w $F7C4, $010D, $FA1F, $FEF3, $0000, $0000, $FBE2, $05CA
033704: FBE2FA36041E000005E105CA05E1FA36 dc.w $FBE2, $FA36, $041E, $0000, $05E1, $05CA, $05E1, $FA36
033714: 096902A10969FD5FF85B0650F7C4FE6C dc.w $0969, $02A1, $0969, $FD5F, $F85B, $0650, $F7C4, $FE6C
033724: FD100435FB4CF9B004B40086FF6AFCD8 dc.w $FD10, $0435, $FB4C, $F9B0, $04B4, $0086, $FF6A, $FCD8
033734: 07A505CA07A5FA360969021A0969FDE6 dc.w $07A5, $05CA, $07A5, $FA36, $0969, $021A, $0969, $FDE6
033744: F7C405CAF7C4FA36FB4C0000FE3D03AF dc.w $F7C4, $05CA, $F7C4, $FA36, $FB4C, $0000, $FE3D, $03AF
033754: FE3DFC5103870000096905CA0969FA36 dc.w $FE3D, $FC51, $0387, $0000, $0969, $05CA, $0969, $FA36
033764: 083C021A083CFDE6F8F105CAF7C4FD5F dc.w $083C, $021A, $083C, $FDE6, $F8F1, $05CA, $F7C4, $FD5F
033774: 00000000FDA604BCFBE2FA3604B4FF7A dc.w $0000, $0000, $FDA6, $04BC, $FBE2, $FA36, $04B4, $FF7A
033784: 070F05CA0678FA360969021A083CFCD8 dc.w $070F, $05CA, $0678, $FA36, $0969, $021A, $083C, $FCD8

; ROM DATA 0x033794..0x0337b8 exclusive: six restart-position rows: actor ordinal, angle offset, distance
; SHA256 9888dd6ad0ef2f461c6031331c46b899af4a514eb99fabd851db2ea9510a9a11
033794: 0006000004000005000804140004FFF8 dc.w $0006, $0000, $0400, $0005, $0008, $0414, $0004, $FFF8
0337A4: 04140003000F04490002FFF104490001 dc.w $0414, $0003, $000F, $0449, $0002, $FFF1, $0449, $0001
0337B4: 0015049F                         dc.w $0015, $049F
