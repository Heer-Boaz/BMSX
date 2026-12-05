; Standing and jumping front-facing contact/hold/release/recovery to real RTS
; C: logic/recovered_front_ball.c :: powergoal_front_ball_tick
; Contract: coroutine; source SHA256: 98eefbe9729637dcde177d8673632e162d7c64f8e9f550a732ecabbb645ba6d6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031810, 0x031818, 0x0319ce, 0x0319d6
; 31810/319ce set variant word +8a=ffff (shot);31818/319d6 clear it (pass). Both copy facing from +70. Standing: count16/pose0 contact, count3/pose1 held, extra pose2 shot-only yield with renewed ownership test, then12 pose2 +6 pose3 and RTS3198c. Jump:4 pose3 ground yields; movement/contact while D7.w>=0;3 held pose1, extra shot pose2; reduce D6.w by its unsigned quarter; integrate until height negative; sound74, clear height/speed/actor bit5,16 ground pose3 yields; RTS31bae. Real974 yields only. The caller owns reset, inputs and next dispatch.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031810
031810: 357CFFFF008A             move.w  #$ffff, ($8a,A2)
031816: 6004                     bra     $3181c
031818: 426A008A                 clr.w   ($8a,A2)
03181C: 3B7C00110836             move.w  #$11, ($836,A5)
031822: 08D20005                 bset    #$5, (A2)
031826: 426A0088                 clr.w   ($88,A2)
03182A: 426A0004                 clr.w   ($4,A2)
03182E: 356A0070005E             move.w  ($70,A2), ($5e,A2)
031834: 357C00100058             move.w  #$10, ($58,A2)
03183A: 357C0000005A             move.w  #$0, ($5a,A2)
031840: 4A2D3B48                 tst.b   ($3b48,A5)
031844: 6B1C                     bmi     $31862
031846: 536A0058                 subq.w  #1, ($58,A2)
03184A: 6B0000F8                 bmi     $31944
03184E: 4EBA03CA                 jsr     ($3ca,PC) ; ($31c1a)
031852: 4EBA035C                 jsr     ($35c,PC) ; ($31bb0)
031856: 3F3C0001                 move.w  #$1, -(A7)
03185A: 4EB80974                 jsr     $974.w
03185E: 544F                     addq.w  #2, A7
031860: 60DE                     bra     $31840
031862: 357C00030058             move.w  #$3, ($58,A2)
031868: 357C0001005A             move.w  #$1, ($5a,A2)
03186E: 082A00060001             btst    #$6, ($1,A2)
031874: 670000CE                 beq     $31944
031878: 536A0058                 subq.w  #1, ($58,A2)
03187C: 6B34                     bmi     $318b2
03187E: 4EBA039A                 jsr     ($39a,PC) ; ($31c1a)
031882: 302A005E                 move.w  ($5e,A2), D0
031886: 06000010                 addi.b  #$10, D0
03188A: EA08                     lsr.b   #5, D0
03188C: 4CBB0003052000FE         movem.w ($fe,PC,D0.w*4), D0-D1
031894: D06A0006                 add.w   ($6,A2), D0
031898: D26A0008                 add.w   ($8,A2), D1
03189C: 343C0200                 move.w  #$200, D2
0318A0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
0318A6: 3F3C0001                 move.w  #$1, -(A7)
0318AA: 4EB80974                 jsr     $974.w
0318AE: 544F                     addq.w  #2, A7
0318B0: 60BC                     bra     $3186e
0318B2: 4A6A008A                 tst.w   ($8a,A2)
0318B6: 676C                     beq     $31924
0318B8: 357C0002005A             move.w  #$2, ($5a,A2)
0318BE: 4EBA035A                 jsr     ($35a,PC) ; ($31c1a)
0318C2: 302A005E                 move.w  ($5e,A2), D0
0318C6: 06000010                 addi.b  #$10, D0
0318CA: EA08                     lsr.b   #5, D0
0318CC: 4CBB0003052000DE         movem.w ($de,PC,D0.w*4), D0-D1
0318D4: D06A0006                 add.w   ($6,A2), D0
0318D8: D26A0008                 add.w   ($8,A2), D1
0318DC: 343C01A0                 move.w  #$1a0, D2
0318E0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
0318E6: 3F3C0001                 move.w  #$1, -(A7)
0318EA: 4EB80974                 jsr     $974.w
0318EE: 544F                     addq.w  #2, A7
0318F0: 082A00060001             btst    #$6, ($1,A2)
0318F6: 674C                     beq     $31944
0318F8: 302A005C                 move.w  ($5c,A2), D0
0318FC: 4EB9000303BA             jsr     $303ba.l
031902: 082A00040029             btst    #$4, ($29,A2)
031908: 670A                     beq     $31914
03190A: 723F                     moveq   #$3f, D1
03190C: 243CFFE00000             move.l  #$ffe00000, D2
031912: 6008                     bra     $3191c
031914: 7241                     moveq   #$41, D1
031916: 243C000D8000             move.l  #$d8000, D2
03191C: 4EB90002AFA6             jsr     $2afa6.l
031922: 6020                     bra     $31944
031924: 302A005C                 move.w  ($5c,A2), D0
031928: 082A00050029             btst    #$5, ($29,A2)
03192E: 6708                     beq     $31938
031930: 323C0500                 move.w  #$500, D1
031934: 7422                     moveq   #$22, D2
031936: 6006                     bra     $3193e
031938: 323C0900                 move.w  #$900, D1
03193C: 742A                     moveq   #$2a, D2
03193E: 4EB90002B0E2             jsr     $2b0e2.l
031944: 357C000C0058             move.w  #$c, ($58,A2)
03194A: 357C0002005A             move.w  #$2, ($5a,A2)
031950: 536A0058                 subq.w  #1, ($58,A2)
031954: 6B10                     bmi     $31966
031956: 4EBA02C2                 jsr     ($2c2,PC) ; ($31c1a)
03195A: 3F3C0001                 move.w  #$1, -(A7)
03195E: 4EB80974                 jsr     $974.w
031962: 544F                     addq.w  #2, A7
031964: 60EA                     bra     $31950
031966: 357C00060058             move.w  #$6, ($58,A2)
03196C: 357C0003005A             move.w  #$3, ($5a,A2)
031972: 08920005                 bclr    #$5, (A2)
031976: 536A0058                 subq.w  #1, ($58,A2)
03197A: 6B10                     bmi     $3198c
03197C: 4EBA029C                 jsr     ($29c,PC) ; ($31c1a)
031980: 3F3C0001                 move.w  #$1, -(A7)
031984: 4EB80974                 jsr     $974.w
031988: 544F                     addq.w  #2, A7
03198A: 60EA                     bra     $31976
03198C: 4E75                     rts

; Code interval begins at 0x0319ce
0319CE: 357CFFFF008A             move.w  #$ffff, ($8a,A2)
0319D4: 6004                     bra     $319da
0319D6: 426A008A                 clr.w   ($8a,A2)
0319DA: 3B7C00110836             move.w  #$11, ($836,A5)
0319E0: 08D20005                 bset    #$5, (A2)
0319E4: 426A0088                 clr.w   ($88,A2)
0319E8: 356A0070005E             move.w  ($70,A2), ($5e,A2)
0319EE: 3C2A0072                 move.w  ($72,A2), D6
0319F2: EA4E                     lsr.w   #5, D6
0319F4: 0C460014                 cmpi.w  #$14, D6
0319F8: 6302                     bls     $319fc
0319FA: 7C14                     moveq   #$14, D6
0319FC: 426A000A                 clr.w   ($a,A2)
031A00: 426A009A                 clr.w   ($9a,A2)
031A04: 7E38                     moveq   #$38, D7
031A06: 357C00040058             move.w  #$4, ($58,A2)
031A0C: 357C0003005A             move.w  #$3, ($5a,A2)
031A12: 536A0058                 subq.w  #1, ($58,A2)
031A16: 6B10                     bmi     $31a28
031A18: 4EBA0200                 jsr     ($200,PC) ; ($31c1a)
031A1C: 3F3C0001                 move.w  #$1, -(A7)
031A20: 4EB80974                 jsr     $974.w
031A24: 544F                     addq.w  #2, A7
031A26: 60EA                     bra     $31a12
031A28: 357C0000005A             move.w  #$0, ($5a,A2)
031A2E: 4A2D3B48                 tst.b   ($3b48,A5)
031A32: 6B1E                     bmi     $31a52
031A34: 4A47                     tst.w   D7
031A36: 6B00010C                 bmi     $31b44
031A3A: 4EBA01B6                 jsr     ($1b6,PC) ; ($31bf2)
031A3E: 4EBA01F2                 jsr     ($1f2,PC) ; ($31c32)
031A42: 4EBA016C                 jsr     ($16c,PC) ; ($31bb0)
031A46: 3F3C0001                 move.w  #$1, -(A7)
031A4A: 4EB80974                 jsr     $974.w
031A4E: 544F                     addq.w  #2, A7
031A50: 60DC                     bra     $31a2e
031A52: 357C00030058             move.w  #$3, ($58,A2)
031A58: 357C0001005A             move.w  #$1, ($5a,A2)
031A5E: 082A00060001             btst    #$6, ($1,A2)
031A64: 670000DE                 beq     $31b44
031A68: 536A0058                 subq.w  #1, ($58,A2)
031A6C: 6B3C                     bmi     $31aaa
031A6E: 4EBA0182                 jsr     ($182,PC) ; ($31bf2)
031A72: 4EBA01BE                 jsr     ($1be,PC) ; ($31c32)
031A76: 302A005E                 move.w  ($5e,A2), D0
031A7A: 06000010                 addi.b  #$10, D0
031A7E: EA08                     lsr.b   #5, D0
031A80: 4CBB00030520FF0A         movem.w (-$f6,PC,D0.w*4), D0-D1
031A88: D06A0006                 add.w   ($6,A2), D0
031A8C: D26A0008                 add.w   ($8,A2), D1
031A90: 342A000A                 move.w  ($a,A2), D2
031A94: 06420200                 addi.w  #$200, D2
031A98: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
031A9E: 3F3C0001                 move.w  #$1, -(A7)
031AA2: 4EB80974                 jsr     $974.w
031AA6: 544F                     addq.w  #2, A7
031AA8: 60B4                     bra     $31a5e
031AAA: 4A6A008A                 tst.w   ($8a,A2)
031AAE: 6774                     beq     $31b24
031AB0: 357C0002005A             move.w  #$2, ($5a,A2)
031AB6: 4EBA013A                 jsr     ($13a,PC) ; ($31bf2)
031ABA: 4EBA0176                 jsr     ($176,PC) ; ($31c32)
031ABE: 302A005E                 move.w  ($5e,A2), D0
031AC2: 06000010                 addi.b  #$10, D0
031AC6: EA08                     lsr.b   #5, D0
031AC8: 4CBB00030520FEE2         movem.w (-$11e,PC,D0.w*4), D0-D1
031AD0: D06A0006                 add.w   ($6,A2), D0
031AD4: D26A0008                 add.w   ($8,A2), D1
031AD8: 342A000A                 move.w  ($a,A2), D2
031ADC: 064201A0                 addi.w  #$1a0, D2
031AE0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
031AE6: 3F3C0001                 move.w  #$1, -(A7)
031AEA: 4EB80974                 jsr     $974.w
031AEE: 544F                     addq.w  #2, A7
031AF0: 082A00060001             btst    #$6, ($1,A2)
031AF6: 674C                     beq     $31b44
031AF8: 302A005C                 move.w  ($5c,A2), D0
031AFC: 4EB9000303BA             jsr     $303ba.l
031B02: 082A00040029             btst    #$4, ($29,A2)
031B08: 670A                     beq     $31b14
031B0A: 723F                     moveq   #$3f, D1
031B0C: 243CFFDF0000             move.l  #$ffdf0000, D2
031B12: 6008                     bra     $31b1c
031B14: 7241                     moveq   #$41, D1
031B16: 243C000B8000             move.l  #$b8000, D2
031B1C: 4EB90002AFA6             jsr     $2afa6.l
031B22: 6020                     bra     $31b44
031B24: 302A005C                 move.w  ($5c,A2), D0
031B28: 082A00050029             btst    #$5, ($29,A2)
031B2E: 6708                     beq     $31b38
031B30: 323C0500                 move.w  #$500, D1
031B34: 7422                     moveq   #$22, D2
031B36: 6006                     bra     $31b3e
031B38: 323C0900                 move.w  #$900, D1
031B3C: 742A                     moveq   #$2a, D2
031B3E: 4EB90002B0E2             jsr     $2b0e2.l
031B44: 3006                     move.w  D6, D0
031B46: E448                     lsr.w   #2, D0
031B48: 9C40                     sub.w   D0, D6
031B4A: 357C0001005A             move.w  #$1, ($5a,A2)
031B50: 4A6A008A                 tst.w   ($8a,A2)
031B54: 6706                     beq     $31b5c
031B56: 357C0002005A             move.w  #$2, ($5a,A2)
031B5C: 4EBA0094                 jsr     ($94,PC) ; ($31bf2)
031B60: 4A6A000A                 tst.w   ($a,A2)
031B64: 6B10                     bmi     $31b76
031B66: 4EBA00CA                 jsr     ($ca,PC) ; ($31c32)
031B6A: 3F3C0001                 move.w  #$1, -(A7)
031B6E: 4EB80974                 jsr     $974.w
031B72: 544F                     addq.w  #2, A7
031B74: 60E6                     bra     $31b5c
031B76: 357C00100058             move.w  #$10, ($58,A2)
031B7C: 357C0003005A             move.w  #$3, ($5a,A2)
031B82: 08920005                 bclr    #$5, (A2)
031B86: 426A000A                 clr.w   ($a,A2)
031B8A: 426A0004                 clr.w   ($4,A2)
031B8E: 3F3C0074                 move.w  #$74, -(A7)
031B92: 4EB81886                 jsr     $1886.w
031B96: 548F                     addq.l  #2, A7
031B98: 536A0058                 subq.w  #1, ($58,A2)
031B9C: 6B10                     bmi     $31bae
031B9E: 4EBA007A                 jsr     ($7a,PC) ; ($31c1a)
031BA2: 3F3C0001                 move.w  #$1, -(A7)
031BA6: 4EB80974                 jsr     $974.w
031BAA: 544F                     addq.w  #2, A7
031BAC: 60EA                     bra     $31b98
031BAE: 4E75                     rts

; ROM DATA 0x03198e..0x0319ae exclusive: Eight signed-word XY pairs for first hold; radius112 encoded as exact direction words
; SHA256 b93ab7a4e1cf25359f755149e25e0aee98c8541fe17ecf8877d644a0a4a46b25
03198E: 00700000004F004F00000070FFB1004F dc.w $0070, $0000, $004F, $004F, $0000, $0070, $FFB1, $004F
03199E: FF900000FFB1FFB10000FF90004FFFB1 dc.w $FF90, $0000, $FFB1, $FFB1, $0000, $FF90, $004F, $FFB1

; ROM DATA 0x0319ae..0x0319ce exclusive: Eight signed-word XY pairs for second/shot hold; radius176 encoded as exact direction words
; SHA256 f70f4d6ad936e1402b742cfa4a889d8f854f1c9a192db1e8a4b86f35a37b2079
0319AE: 00B00000007C007C000000B0FF84007C dc.w $00B0, $0000, $007C, $007C, $0000, $00B0, $FF84, $007C
0319BE: FF500000FF84FF840000FF50007CFF84 dc.w $FF50, $0000, $FF84, $FF84, $0000, $FF50, $007C, $FF84
