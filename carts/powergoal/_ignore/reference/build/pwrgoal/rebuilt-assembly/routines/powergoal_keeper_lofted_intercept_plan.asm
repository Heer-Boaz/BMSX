; Keeper: aankomst en reactie op hoge bal
; C: logic/recovered_keeper.c :: powergoal_keeper_lofted_intercept_plan
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x023056, 0x0231ce
; De gedeelde23056-staart ontvangt hier het signed tijdstekort uit D0; de grondschotplanner levert juist voorspelde hoogte. C bewaart dit verschil expliciet.
; Validation: build/pwrgoal/keeper/lofted-caller-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x023056
023056: 41F900022816             lea     $22816.l, A0
02305C: 41E8000A                 lea     ($a,A0), A0
023060: 7201                     moveq   #$1, D1
023062: 04400180                 subi.w  #$180, D0
023066: 6E04                     bgt     $2306c
023068: 7200                     moveq   #$0, D1
02306A: 6016                     bra     $23082
02306C: 0C4000EF                 cmpi.w  #$ef, D0
023070: 6F04                     ble     $23076
023072: 7200                     moveq   #$0, D1
023074: 600C                     bra     $23082
023076: B050                     cmp.w   (A0), D0
023078: 6D08                     blt     $23082
02307A: 5241                     addq.w  #1, D1
02307C: 41E80002                 lea     ($2,A0), A0
023080: 60F4                     bra     $23076
023082: 3D410024                 move.w  D1, ($24,A6)
023086: C2EA00FA                 mulu.w  ($fa,A2), D1
02308A: 302E001C                 move.w  ($1c,A6), D0
02308E: 9041                     sub.w   D1, D0
023090: 6B2C                     bmi     $230be
023092: 4A6A0040                 tst.w   ($40,A2)
023096: 670A                     beq     $230a2
023098: 02800000FFFF             andi.l  #$ffff, D0
02309E: 80EA0040                 divu.w  ($40,A2), D0
0230A2: 3D400020                 move.w  D0, ($20,A6)
0230A6: D06E0024                 add.w   ($24,A6), D0
0230AA: 322E001E                 move.w  ($1e,A6), D1
0230AE: 9240                     sub.w   D0, D1
0230B0: 6B3A                     bmi     $230ec
0230B2: 3D410022                 move.w  D1, ($22,A6)
0230B6: 1D7C00410003             move.b  #$41, ($3,A6)
0230BC: 4E75                     rts
0230BE: 426E0020                 clr.w   ($20,A6)
0230C2: 302E001E                 move.w  ($1e,A6), D0
0230C6: 906E0024                 sub.w   ($24,A6), D0
0230CA: 6B20                     bmi     $230ec
0230CC: 3D400022                 move.w  D0, ($22,A6)
0230D0: 7000                     moveq   #$0, D0
0230D2: 302E001C                 move.w  ($1c,A6), D0
0230D6: 4A6E0024                 tst.w   ($24,A6)
0230DA: 6704                     beq     $230e0
0230DC: 80EE0024                 divu.w  ($24,A6), D0
0230E0: 3D400026                 move.w  D0, ($26,A6)
0230E4: 1D7C00420003             move.b  #$42, ($3,A6)
0230EA: 4E75                     rts
0230EC: 7000                     moveq   #$0, D0
0230EE: 302E001C                 move.w  ($1c,A6), D0
0230F2: 4A6A00FA                 tst.w   ($fa,A2)
0230F6: 6704                     beq     $230fc
0230F8: 80EA00FA                 divu.w  ($fa,A2), D0
0230FC: 906E0024                 sub.w   ($24,A6), D0
023100: 6B1C                     bmi     $2311e
023102: 3D400020                 move.w  D0, ($20,A6)
023106: D06E0024                 add.w   ($24,A6), D0
02310A: 322E001E                 move.w  ($1e,A6), D1
02310E: 9240                     sub.w   D0, D1
023110: 6B0C                     bmi     $2311e
023112: 3D410022                 move.w  D1, ($22,A6)
023116: 1D7C00430003             move.b  #$43, ($3,A6)
02311C: 4E75                     rts
02311E: 426E0022                 clr.w   ($22,A6)
023122: 302E001E                 move.w  ($1e,A6), D0
023126: 0440001E                 subi.w  #$1e, D0
02312A: 6C02                     bge     $2312e
02312C: 7000                     moveq   #$0, D0
02312E: 3D400020                 move.w  D0, ($20,A6)
023132: 1D7C00440003             move.b  #$44, ($3,A6)
023138: 4E75                     rts

; Code interval begins at 0x0231ce
0231CE: 422E0037                 clr.b   ($37,A6)
0231D2: 1D7C00010033             move.b  #$1, ($33,A6)
0231D8: 4CAE00030016             movem.w ($16,A6), D0-D1
0231DE: 906A0006                 sub.w   ($6,A2), D0
0231E2: 926A0008                 sub.w   ($8,A2), D1
0231E6: 4EB84EA8                 jsr     $4ea8.w
0231EA: 3540005E                 move.w  D0, ($5e,A2)
0231EE: 3D41001C                 move.w  D1, ($1c,A6)
0231F2: 4CAE00030016             movem.w ($16,A6), D0-D1
0231F8: 906D3B4E                 sub.w   ($3b4e,A5), D0
0231FC: 926D3B50                 sub.w   ($3b50,A5), D1
023200: 4EB84EA8                 jsr     $4ea8.w
023204: 7000                     moveq   #$0, D0
023206: 3001                     move.w  D1, D0
023208: 4A6D3B6A                 tst.w   ($3b6a,A5)
02320C: 6704                     beq     $23212
02320E: 80ED3B6A                 divu.w  ($3b6a,A5), D0
023212: 3D40001E                 move.w  D0, ($1e,A6)
023216: 7200                     moveq   #$0, D1
023218: 322E001C                 move.w  ($1c,A6), D1
02321C: 4A6A0040                 tst.w   ($40,A2)
023220: 6704                     beq     $23226
023222: 82EA0040                 divu.w  ($40,A2), D1
023226: 3D410020                 move.w  D1, ($20,A6)
02322A: 302E001A                 move.w  ($1a,A6), D0
02322E: 0C400180                 cmpi.w  #$180, D0
023232: 6E04                     bgt     $23238
023234: 7200                     moveq   #$0, D1
023236: 6026                     bra     $2325e
023238: 04400180                 subi.w  #$180, D0
02323C: 0C400220                 cmpi.w  #$220, D0
023240: 6F04                     ble     $23246
023242: 7200                     moveq   #$0, D1
023244: 6018                     bra     $2325e
023246: 41F9000227DC             lea     $227dc.l, A0
02324C: 41E8000A                 lea     ($a,A0), A0
023250: 7201                     moveq   #$1, D1
023252: B050                     cmp.w   (A0), D0
023254: 6D08                     blt     $2325e
023256: 5241                     addq.w  #1, D1
023258: 41E80002                 lea     ($2,A0), A0
02325C: 60F4                     bra     $23252
02325E: 3D410024                 move.w  D1, ($24,A6)
023262: D26E0020                 add.w   ($20,A6), D1
023266: 302E001E                 move.w  ($1e,A6), D0
02326A: 9041                     sub.w   D1, D0
02326C: 6D00FDE8                 blt     $23056
023270: 3D400022                 move.w  D0, ($22,A6)
023274: 1D7C00400003             move.b  #$40, ($3,A6)
02327A: 4E75                     rts

; ROM DATA 0x0227dc..0x0227e6 exclusive: Eerste sprongrecordheader
; SHA256 80bc89cfcc00d285a5297d447bd7b0128b9705153e4fa717493cfcc3eaf771f7
0227DC: 000B00480000FFFA0000             dc.w $000B, $0048, $0000, $FFFA, $0000

; ROM DATA 0x0227e6..0x022816 exclusive: Eerste reeks van24 oorspronkelijke hoogtewoorden
; SHA256 b6a2d8c56ba5c49fe4d5f01990387b8e837b744d5b4132ba79029e572d2cc9c5
0227E6: 0045008400BD00F0011D014401650180 dc.w $0045, $0084, $00BD, $00F0, $011D, $0144, $0165, $0180
0227F6: 019501A401AD01B001B001AD01A40195 dc.w $0195, $01A4, $01AD, $01B0, $01B0, $01AD, $01A4, $0195
022806: 018001650144011D00F000BD00840045 dc.w $0180, $0165, $0144, $011D, $00F0, $00BD, $0084, $0045

; ROM DATA 0x022816..0x022820 exclusive: Tweede sprongrecordheader
; SHA256 388764e87b3f39e64d3005a4d4d2fa8c6208595cfe013f0c9aa395c780a3eec0
022816: 000E001FE000FFFDE000             dc.w $000E, $001F, $E000, $FFFD, $E000

; ROM DATA 0x022820..0x02285c exclusive: Tweede reeks van30 oorspronkelijke hoogtewoorden
; SHA256 43b2650a4e97836414ad7dab066dbdc3dd92a4b3a4fa0d5a2e84e46745bbc7be
022820: 001E003B0056006E0084009900AB00BB dc.w $001E, $003B, $0056, $006E, $0084, $0099, $00AB, $00BB
022830: 00C800D400DE00E500EA00EE00EF00EF dc.w $00C8, $00D4, $00DE, $00E5, $00EA, $00EE, $00EF, $00EF
022840: 00EE00EA00EA00DE00D400C800BB00AB dc.w $00EE, $00EA, $00EA, $00DE, $00D4, $00C8, $00BB, $00AB
022850: 00990084006E0056003B001E         dc.w $0099, $0084, $006E, $0056, $003B, $001E
