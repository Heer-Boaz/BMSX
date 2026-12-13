; Both complete high-ball action families, shared recovery and real RTS
; C: logic/recovered_high_ball.c :: powergoal_high_ball_tick
; Contract: coroutine; source SHA256: 569a589854bca3ff059c59c713270952a9b4b805887d10e0abc690be6a500215
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031c52, 0x031c5a, 0x031f16, 0x031f1e
; A2 actor and A5=410000; entry consumes no incoming D-register. Each entry writes variant WORD+8a, initializes D7=42 and preserves the exact ADD.B-facing rounding. Original actor+58/+5a counters and poses remain in RAM. Body/shadow precede contact. D7.w survives974 yields; original A3 andD5.w survive shared recovery yields. The first family has86 draws and then RTS32ed4, the second85 draws and RTS32f2e. Claim timing can shorten contact pose phases while the fall phase completes the same29 nonnegative height draws. No14ba8 reset or XY movement is invented. Actual caller resumes in the same actor update.
; Validation: build/pwrgoal/high-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031c52
031C52: 357CFFFF008A             move.w  #$ffff, ($8a,A2)
031C58: 6004                     bra     $31c5e
031C5A: 426A008A                 clr.w   ($8a,A2)
031C5E: 3B7C00110836             move.w  #$11, ($836,A5)
031C64: 08D20005                 bset    #$5, (A2)
031C68: 426A0088                 clr.w   ($88,A2)
031C6C: 426A0004                 clr.w   ($4,A2)
031C70: 302A005C                 move.w  ($5c,A2), D0
031C74: 06000010                 addi.b  #$10, D0
031C78: EA48                     lsr.w   #5, D0
031C7A: 357B03200196005E         move.w  ($196,PC,D0.w*2), ($5e,A2)
031C82: 426A000A                 clr.w   ($a,A2)
031C86: 426A009A                 clr.w   ($9a,A2)
031C8A: 7E2A                     moveq   #$2a, D7
031C8C: 357C00040058             move.w  #$4, ($58,A2)
031C92: 357C0000005A             move.w  #$0, ($5a,A2)
031C98: 536A0058                 subq.w  #1, ($58,A2)
031C9C: 6B10                     bmi     $31cae
031C9E: 4EBA01E2                 jsr     ($1e2,PC) ; ($31e82)
031CA2: 3F3C0001                 move.w  #$1, -(A7)
031CA6: 4EB80974                 jsr     $974.w
031CAA: 544F                     addq.w  #2, A7
031CAC: 60EA                     bra     $31c98
031CAE: 357C000E0058             move.w  #$e, ($58,A2)
031CB4: 357C0001005A             move.w  #$1, ($5a,A2)
031CBA: 4A2D3B48                 tst.b   ($3b48,A5)
031CBE: 6B1E                     bmi     $31cde
031CC0: 536A0058                 subq.w  #1, ($58,A2)
031CC4: 6B18                     bmi     $31cde
031CC6: 4EBA01A8                 jsr     ($1a8,PC) ; ($31e70)
031CCA: 4EBA01B6                 jsr     ($1b6,PC) ; ($31e82)
031CCE: 4EBA0172                 jsr     ($172,PC) ; ($31e42)
031CD2: 3F3C0001                 move.w  #$1, -(A7)
031CD6: 4EB80974                 jsr     $974.w
031CDA: 544F                     addq.w  #2, A7
031CDC: 60DC                     bra     $31cba
031CDE: 357C00030058             move.w  #$3, ($58,A2)
031CE4: 357C0002005A             move.w  #$2, ($5a,A2)
031CEA: 536A0058                 subq.w  #1, ($58,A2)
031CEE: 6B44                     bmi     $31d34
031CF0: 4EBA017E                 jsr     ($17e,PC) ; ($31e70)
031CF4: 4EBA018C                 jsr     ($18c,PC) ; ($31e82)
031CF8: 082A00060001             btst    #$6, ($1,A2)
031CFE: 6728                     beq     $31d28
031D00: 302A005E                 move.w  ($5e,A2), D0
031D04: 06000090                 addi.b  #-$70, D0
031D08: EA08                     lsr.b   #5, D0
031D0A: 4CBB000305200114         movem.w ($114,PC,D0.w*4), D0-D1
031D12: D06A0006                 add.w   ($6,A2), D0
031D16: D26A0008                 add.w   ($8,A2), D1
031D1A: 342A000A                 move.w  ($a,A2), D2
031D1E: 06420180                 addi.w  #$180, D2
031D22: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
031D28: 3F3C0001                 move.w  #$1, -(A7)
031D2C: 4EB80974                 jsr     $974.w
031D30: 544F                     addq.w  #2, A7
031D32: 60B6                     bra     $31cea
031D34: 357C000A0058             move.w  #$a, ($58,A2)
031D3A: 082A00060001             btst    #$6, ($1,A2)
031D40: 67000050                 beq     $31d92
031D44: 4A6A008A                 tst.w   ($8a,A2)
031D48: 672A                     beq     $31d74
031D4A: 302A005C                 move.w  ($5c,A2), D0
031D4E: 4EB9000303BA             jsr     $303ba.l
031D54: 082A00040029             btst    #$4, ($29,A2)
031D5A: 670A                     beq     $31d66
031D5C: 7240                     moveq   #$40, D1
031D5E: 243CFFE60000             move.l  #$ffe60000, D2
031D64: 6008                     bra     $31d6e
031D66: 7242                     moveq   #$42, D1
031D68: 243C000C0000             move.l  #$c0000, D2
031D6E: 4EBA1222                 jsr     ($1222,PC) ; ($32f92)
031D72: 601E                     bra     $31d92
031D74: 302A005C                 move.w  ($5c,A2), D0
031D78: 082A00050029             btst    #$5, ($29,A2)
031D7E: 6708                     beq     $31d88
031D80: 323C0500                 move.w  #$500, D1
031D84: 7422                     moveq   #$22, D2
031D86: 6006                     bra     $31d8e
031D88: 323C0900                 move.w  #$900, D1
031D8C: 742A                     moveq   #$2a, D2
031D8E: 4EBA11B2                 jsr     ($11b2,PC) ; ($32f42)
031D92: 536A0058                 subq.w  #1, ($58,A2)
031D96: 6B14                     bmi     $31dac
031D98: 4EBA00D6                 jsr     ($d6,PC) ; ($31e70)
031D9C: 4EBA00E4                 jsr     ($e4,PC) ; ($31e82)
031DA0: 3F3C0001                 move.w  #$1, -(A7)
031DA4: 4EB80974                 jsr     $974.w
031DA8: 544F                     addq.w  #2, A7
031DAA: 60E6                     bra     $31d92
031DAC: 357C0003005A             move.w  #$3, ($5a,A2)
031DB2: 4EBA00BC                 jsr     ($bc,PC) ; ($31e70)
031DB6: 4A6A000A                 tst.w   ($a,A2)
031DBA: 6B10                     bmi     $31dcc
031DBC: 4EBA00C4                 jsr     ($c4,PC) ; ($31e82)
031DC0: 3F3C0001                 move.w  #$1, -(A7)
031DC4: 4EB80974                 jsr     $974.w
031DC8: 544F                     addq.w  #2, A7
031DCA: 60E6                     bra     $31db2
031DCC: 3F3C0074                 move.w  #$74, -(A7)
031DD0: 4EB81886                 jsr     $1886.w
031DD4: 548F                     addq.l  #2, A7
031DD6: 426A0058                 clr.w   ($58,A2)
031DDA: 47FA002C                 lea     ($2c,PC) ; ($31e08), A3
031DDE: 426A000A                 clr.w   ($a,A2)
031DE2: 08D20007                 bset    #$7, (A2)
031DE6: 536A0058                 subq.w  #1, ($58,A2)
031DEA: 6A0C                     bpl     $31df8
031DEC: 355B0058                 move.w  (A3)+, ($58,A2)
031DF0: 6B0010A8                 bmi     $32e9a
031DF4: 355B005A                 move.w  (A3)+, ($5a,A2)
031DF8: 4EBA0088                 jsr     ($88,PC) ; ($31e82)
031DFC: 3F3C0001                 move.w  #$1, -(A7)
031E00: 4EB80974                 jsr     $974.w
031E04: 544F                     addq.w  #2, A7
031E06: 60DE                     bra     $31de6

; Code interval begins at 0x031f16
031F16: 357CFFFF008A             move.w  #$ffff, ($8a,A2)
031F1C: 6004                     bra     $31f22
031F1E: 426A008A                 clr.w   ($8a,A2)
031F22: 3B7C00110836             move.w  #$11, ($836,A5)
031F28: 08D20005                 bset    #$5, (A2)
031F2C: 426A0088                 clr.w   ($88,A2)
031F30: 426A0004                 clr.w   ($4,A2)
031F34: 302A005C                 move.w  ($5c,A2), D0
031F38: 06000010                 addi.b  #$10, D0
031F3C: 024000C0                 andi.w  #$c0, D0
031F40: 3540005E                 move.w  D0, ($5e,A2)
031F44: 426A000A                 clr.w   ($a,A2)
031F48: 426A009A                 clr.w   ($9a,A2)
031F4C: 7E2A                     moveq   #$2a, D7
031F4E: 357C00040058             move.w  #$4, ($58,A2)
031F54: 357C0000005A             move.w  #$0, ($5a,A2)
031F5A: 536A0058                 subq.w  #1, ($58,A2)
031F5E: 6B10                     bmi     $31f70
031F60: 4EBA026E                 jsr     ($26e,PC) ; ($321d0)
031F64: 3F3C0001                 move.w  #$1, -(A7)
031F68: 4EB80974                 jsr     $974.w
031F6C: 544F                     addq.w  #2, A7
031F6E: 60EA                     bra     $31f5a
031F70: 357C00080058             move.w  #$8, ($58,A2)
031F76: 357C0001005A             move.w  #$1, ($5a,A2)
031F7C: 4A2D3B48                 tst.b   ($3b48,A5)
031F80: 6B4E                     bmi     $31fd0
031F82: 536A0058                 subq.w  #1, ($58,A2)
031F86: 6B18                     bmi     $31fa0
031F88: 4EBAFEE6                 jsr     (-$11a,PC) ; ($31e70)
031F8C: 4EBA0242                 jsr     ($242,PC) ; ($321d0)
031F90: 4EBA020C                 jsr     ($20c,PC) ; ($3219e)
031F94: 3F3C0001                 move.w  #$1, -(A7)
031F98: 4EB80974                 jsr     $974.w
031F9C: 544F                     addq.w  #2, A7
031F9E: 60DC                     bra     $31f7c
031FA0: 357C00080058             move.w  #$8, ($58,A2)
031FA6: 357C0002005A             move.w  #$2, ($5a,A2)
031FAC: 4A2D3B48                 tst.b   ($3b48,A5)
031FB0: 6B1E                     bmi     $31fd0
031FB2: 536A0058                 subq.w  #1, ($58,A2)
031FB6: 6B18                     bmi     $31fd0
031FB8: 4EBAFEB6                 jsr     (-$14a,PC) ; ($31e70)
031FBC: 4EBA0212                 jsr     ($212,PC) ; ($321d0)
031FC0: 4EBA01DC                 jsr     ($1dc,PC) ; ($3219e)
031FC4: 3F3C0001                 move.w  #$1, -(A7)
031FC8: 4EB80974                 jsr     $974.w
031FCC: 544F                     addq.w  #2, A7
031FCE: 60DC                     bra     $31fac
031FD0: 357C00030058             move.w  #$3, ($58,A2)
031FD6: 357C0002005A             move.w  #$2, ($5a,A2)
031FDC: 536A0058                 subq.w  #1, ($58,A2)
031FE0: 6B74                     bmi     $32056
031FE2: 4EBAFE8C                 jsr     (-$174,PC) ; ($31e70)
031FE6: 4EBA01E8                 jsr     ($1e8,PC) ; ($321d0)
031FEA: 082A00060001             btst    #$6, ($1,A2)
031FF0: 6728                     beq     $3201a
031FF2: 302A005E                 move.w  ($5e,A2), D0
031FF6: 06000010                 addi.b  #$10, D0
031FFA: EA48                     lsr.w   #5, D0
031FFC: 3200                     move.w  D0, D1
031FFE: D040                     add.w   D0, D0
032000: D041                     add.w   D1, D0
032002: 41FB03200022             lea     ($22,PC,D0.w*2), A0
032008: 4CAA00070006             movem.w ($6,A2), D0-D2
03200E: D058                     add.w   (A0)+, D0
032010: D258                     add.w   (A0)+, D1
032012: D450                     add.w   (A0), D2
032014: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
03201A: 3F3C0001                 move.w  #$1, -(A7)
03201E: 4EB80974                 jsr     $974.w
032022: 544F                     addq.w  #2, A7
032024: 60B6                     bra     $31fdc

; Code interval begins at 0x032056
032056: 357C00060058             move.w  #$6, ($58,A2)
03205C: 357C0003005A             move.w  #$3, ($5a,A2)
032062: 082A00060001             btst    #$6, ($1,A2)
032068: 67000074                 beq     $320de
03206C: 302A005E                 move.w  ($5e,A2), D0
032070: EA48                     lsr.w   #5, D0
032072: 3200                     move.w  D0, D1
032074: D040                     add.w   D0, D0
032076: D041                     add.w   D1, D0
032078: 41FB0320007E             lea     ($7e,PC,D0.w*2), A0
03207E: 4CAA00070006             movem.w ($6,A2), D0-D2
032084: D058                     add.w   (A0)+, D0
032086: D258                     add.w   (A0)+, D1
032088: D450                     add.w   (A0), D2
03208A: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
032090: 4A6A008A                 tst.w   ($8a,A2)
032094: 672A                     beq     $320c0
032096: 302A005C                 move.w  ($5c,A2), D0
03209A: 4EB9000303BA             jsr     $303ba.l
0320A0: 082A00040029             btst    #$4, ($29,A2)
0320A6: 670A                     beq     $320b2
0320A8: 7240                     moveq   #$40, D1
0320AA: 243CFFE60000             move.l  #$ffe60000, D2
0320B0: 6008                     bra     $320ba
0320B2: 7242                     moveq   #$42, D1
0320B4: 243C000C0000             move.l  #$c0000, D2
0320BA: 4EBA0ED6                 jsr     ($ed6,PC) ; ($32f92)
0320BE: 601E                     bra     $320de
0320C0: 302A005C                 move.w  ($5c,A2), D0
0320C4: 082A00050029             btst    #$5, ($29,A2)
0320CA: 6708                     beq     $320d4
0320CC: 323C0500                 move.w  #$500, D1
0320D0: 7422                     moveq   #$22, D2
0320D2: 6006                     bra     $320da
0320D4: 323C0900                 move.w  #$900, D1
0320D8: 742A                     moveq   #$2a, D2
0320DA: 4EBA0E66                 jsr     ($e66,PC) ; ($32f42)
0320DE: 536A0058                 subq.w  #1, ($58,A2)
0320E2: 6B44                     bmi     $32128
0320E4: 4EBAFD8A                 jsr     (-$276,PC) ; ($31e70)
0320E8: 4EBA00E6                 jsr     ($e6,PC) ; ($321d0)
0320EC: 3F3C0001                 move.w  #$1, -(A7)
0320F0: 4EB80974                 jsr     $974.w
0320F4: 544F                     addq.w  #2, A7
0320F6: 60E6                     bra     $320de

; Code interval begins at 0x032128
032128: 357C0004005A             move.w  #$4, ($5a,A2)
03212E: 4EBAFD40                 jsr     (-$2c0,PC) ; ($31e70)
032132: 4A6A000A                 tst.w   ($a,A2)
032136: 6B10                     bmi     $32148
032138: 4EBA0096                 jsr     ($96,PC) ; ($321d0)
03213C: 3F3C0001                 move.w  #$1, -(A7)
032140: 4EB80974                 jsr     $974.w
032144: 544F                     addq.w  #2, A7
032146: 60E6                     bra     $3212e
032148: 3F3C0074                 move.w  #$74, -(A7)
03214C: 4EB81886                 jsr     $1886.w
032150: 548F                     addq.l  #2, A7
032152: 357C00060058             move.w  #$6, ($58,A2)
032158: 357C0005005A             move.w  #$5, ($5a,A2)
03215E: 426A000A                 clr.w   ($a,A2)
032162: 08D20007                 bset    #$7, (A2)
032166: 536A0058                 subq.w  #1, ($58,A2)
03216A: 6B10                     bmi     $3217c
03216C: 4EBA0062                 jsr     ($62,PC) ; ($321d0)
032170: 3F3C0001                 move.w  #$1, -(A7)
032174: 4EB80974                 jsr     $974.w
032178: 544F                     addq.w  #2, A7
03217A: 60EA                     bra     $32166
03217C: 302A005E                 move.w  ($5e,A2), D0
032180: EA48                     lsr.w   #5, D0
032182: 357B0320000A005E         move.w  ($a,PC,D0.w*2), ($5e,A2)
03218A: 60000D5C                 bra     $32ee8

; Code interval begins at 0x032e9a
032E9A: 426A0058                 clr.w   ($58,A2)
032E9E: 47FA0036                 lea     ($36,PC) ; ($32ed6), A3
032EA2: 7A00                     moveq   #$0, D5
032EA4: 536A0058                 subq.w  #1, ($58,A2)
032EA8: 6A08                     bpl     $32eb2
032EAA: 355B0058                 move.w  (A3)+, ($58,A2)
032EAE: 6B1C                     bmi     $32ecc
032EB0: 3A1B                     move.w  (A3)+, D5
032EB2: 3005                     move.w  D5, D0
032EB4: E748                     lsl.w   #3, D0
032EB6: 06400F7C                 addi.w  #$f7c, D0
032EBA: 4EB90001796E             jsr     $1796e.l
032EC0: 3F3C0001                 move.w  #$1, -(A7)
032EC4: 4EB80974                 jsr     $974.w
032EC8: 544F                     addq.w  #2, A7
032ECA: 60D8                     bra     $32ea4
032ECC: 08920007                 bclr    #$7, (A2)
032ED0: 08920005                 bclr    #$5, (A2)
032ED4: 4E75                     rts

; Code interval begins at 0x032ee8
032EE8: 426A0058                 clr.w   ($58,A2)
032EEC: 47FA0042                 lea     ($42,PC) ; ($32f30), A3
032EF0: 7A00                     moveq   #$0, D5
032EF2: 536A0058                 subq.w  #1, ($58,A2)
032EF6: 6A08                     bpl     $32f00
032EF8: 355B0058                 move.w  (A3)+, ($58,A2)
032EFC: 6B28                     bmi     $32f26
032EFE: 3A1B                     move.w  (A3)+, D5
032F00: 3005                     move.w  D5, D0
032F02: E748                     lsl.w   #3, D0
032F04: 0C450002                 cmpi.w  #$2, D5
032F08: 6406                     bcc     $32f10
032F0A: 06401044                 addi.w  #$1044, D0
032F0E: 6004                     bra     $32f14
032F10: 06400F7C                 addi.w  #$f7c, D0
032F14: 4EB90001796E             jsr     $1796e.l
032F1A: 3F3C0001                 move.w  #$1, -(A7)
032F1E: 4EB80974                 jsr     $974.w
032F22: 544F                     addq.w  #2, A7
032F24: 60CC                     bra     $32ef2
032F26: 08920007                 bclr    #$7, (A2)
032F2A: 08920005                 bclr    #$5, (A2)
032F2E: 4E75                     rts

; ROM DATA 0x031e08..0x031e12 exclusive: First-family landing counters/poses1,3;6,2;ffff:2+7 draws
; SHA256 cdcb951c1bfc3e4942847e93e82994901d893a1033133d6145eb6bcc99a339cc
031E08: 0001000300060002FFFF             dc.w $0001, $0003, $0006, $0002, $FFFF

; ROM DATA 0x031e12..0x031e22 exclusive: Original eight initial facing words80,80,c0,0,0,0,40,80
; SHA256 5a498e36f3069cf99a1b68db16ddde1872a44657bd082bfc5d862f0509fd7954
031E12: 0080008000C000000000000000400080 dc.w $0080, $0080, $00C0, $0000, $0000, $0000, $0040, $0080

; ROM DATA 0x03218e..0x03219e exclusive: Second-family recovery-facing words c0/e0/e0/a0/c0/e0/a0/a0
; SHA256 b525744c4b6518eb60d24a4188c6d5bddbf3cb1c435f925b54a2981f3e449460
03218E: 00C000E000E000A000C000E000A000A0 dc.w $00C0, $00E0, $00E0, $00A0, $00C0, $00E0, $00A0, $00A0

; ROM DATA 0x032ed6..0x032ee8 exclusive: First get-up duration/pose pairs19/0,7/1,5/2,9/3,ffff:20/8/6/10 draws
; SHA256 f52273da7c97e49df5190707156a00e91ba2d1962b714de50ad60e8445ab9daf
032ED6: 00130000000700010005000200090003 dc.w $0013, $0000, $0007, $0001, $0005, $0002, $0009, $0003
032EE6: FFFF                             dc.w $FFFF

; ROM DATA 0x032f30..0x032f42 exclusive: Second get-up duration/pose pairs19/0,9/1,5/2,9/3,ffff:20/10/6/10 draws
; SHA256 d40b50fa6d81d293bc38dade5e8db52671c978f64d8a9656b3d41fc36f8be99a
032F30: 00130000000900010005000200090003 dc.w $0013, $0000, $0009, $0001, $0005, $0002, $0009, $0003
032F40: FFFF                             dc.w $FFFF

; ROM DATA 0x031ef2..0x031efe exclusive: Six custombody bases09c6/1261/1261/18da/18da/18da supplied to the image subsystem
; SHA256 918e5a97a51df355ef012ef2120646cd113a99daa8882a7f30a3b632dd8c5fb5
031EF2: 09C61261126118DA18DA18DA         dc.w $09C6, $1261, $1261, $18DA, $18DA, $18DA

; ROM DATA 0x032252..0x03225e exclusive: Six custombody bases08ee/1136/1136/17e8/17e8/17e8 supplied to the image subsystem
; SHA256 387efd5ab0f54f3979cfbce0c25ca07234b43429c99f9e870806640cd5c0f2c1
032252: 08EE1136113617E817E817E8         dc.w $08EE, $1136, $1136, $17E8, $17E8, $17E8
