; State5 losse bal benaderen/contact; state7 oorspronkelijke clearance-animatie
; C: logic/recovered_keeper_route.c :: powergoal_keeper_route_continue
; Contract: coroutine; source SHA256: 2659b1ecfd6f11f98d0923a99993dfcc7018e79559d48a27cf57e40250eb8452
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01d85e, 0x01d870, 0x01d894, 0x01d8be, 0x01d8d8, 0x01d8ea, 0x01d900, 0x01da62, 0x01da7e, 0x01da96, 0x01dd96, 0x01dda0, 0x01de06, 0x01de14, 0x01de24
; A2 = actor, A5 = 0x410000, A6 = context. No incoming D or other A register required. Reset only at 0x1d85e; face the ball with 0x4dce and the byte-add/word-shift direction index. The original LOD body runs before 0x213aa contact. Pending clearance selects state7. Ownership stores 0x1d914 then returns at 0x1d912; the existing shared recovery in keeper_state6 starts on the next dispatch. Otherwise 0x22b32 requests state9 outside its area; another owner requests state6; movement 0x23448 saves 0x1d870. State7 resets at 0x1dd96 and selects its actual side/LOD program on each interval. The interpreter N result controls the state1 request. Contact launch calls 0x2b0f0/0x2b01e remain explicit with their original arguments. Natural MAME frames 9052..9110 verify 59 successive state5 intervals, one claim and the genuine packed held-state13 request; this is a different full-game input history than the native M14 fixture.
; Validation: build/pwrgoal/keeper-route/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01d85e
01D85E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01D864: 426A005A                 clr.w   ($5a,A2)
01D868: 08920005                 bclr    #$5, (A2)
01D86C: 08920007                 bclr    #$7, (A2)
01D870: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01D876: 906A0006                 sub.w   ($6,A2), D0
01D87A: 926A0008                 sub.w   ($8,A2), D1
01D87E: 4EB84DCE                 jsr     $4dce.w
01D882: 3D40000A                 move.w  D0, ($a,A6)
01D886: 3540005E                 move.w  D0, ($5e,A2)
01D88A: 06000010                 addi.b  #$10, D0
01D88E: EA48                     lsr.w   #5, D0
01D890: 354000EC                 move.w  D0, ($ec,A2)
01D894: 4A6DFC48                 tst.w   (-$3b8,A5)
01D898: 660A                     bne     $1d8a4
01D89A: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01D8A2: 601A                     bra     $1d8be
01D8A4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01D8AA: 660A                     bne     $1d8b6
01D8AC: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01D8B4: 6008                     bra     $1d8be
01D8B6: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01D8BE: 4EBA5022                 jsr     ($5022,PC) ; ($228e2)
01D8C2: 4A6D0090                 tst.w   ($90,A5)
01D8C6: 6710                     beq     $1d8d8
01D8C8: 357C000100E2             move.w  #$1, ($e2,A2)
01D8CE: 257C0001D8D800DE         move.l  #$1d8d8, ($de,A2)
01D8D6: 4E75                     rts
01D8D8: 4EBA3AD0                 jsr     ($3ad0,PC) ; ($213aa)
01D8DC: 6A0C                     bpl     $1d8ea
01D8DE: 4EB90002B22A             jsr     $2b22a.l
01D8E4: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01D8EA: 4A2E0035                 tst.b   ($35,A6)
01D8EE: 6710                     beq     $1d900
01D8F0: 357C000700E2             move.w  #$7, ($e2,A2)
01D8F6: 257C0001D90000DE         move.l  #$1d900, ($de,A2)
01D8FE: 4E75                     rts
01D900: 082A00060001             btst    #$6, ($1,A2)
01D906: 6700015A                 beq     $1da62
01D90A: 257C0001D91400DE         move.l  #$1d914, ($de,A2)
01D912: 4E75                     rts

; Code interval begins at 0x01da62
01DA62: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DA68: 4EBA50C8                 jsr     ($50c8,PC) ; ($22b32)
01DA6C: 6A10                     bpl     $1da7e
01DA6E: 357C000900E2             move.w  #$9, ($e2,A2)
01DA74: 257C0001DA7E00DE         move.l  #$1da7e, ($de,A2)
01DA7C: 4E75                     rts
01DA7E: 082D00073B48             btst    #$7, ($3b48,A5)
01DA84: 6710                     beq     $1da96
01DA86: 357C000600E2             move.w  #$6, ($e2,A2)
01DA8C: 257C0001DA9600DE         move.l  #$1da96, ($de,A2)
01DA94: 4E75                     rts
01DA96: 302A005E                 move.w  ($5e,A2), D0
01DA9A: 322A0040                 move.w  ($40,A2), D1
01DA9E: 4EBA59A8                 jsr     ($59a8,PC) ; ($23448)
01DAA2: 257C0001D87000DE         move.l  #$1d870, ($de,A2)
01DAAA: 4E75                     rts

; Code interval begins at 0x01dd96
01DD96: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01DD9C: 426A005A                 clr.w   ($5a,A2)
01DDA0: 08120000                 btst    #$0, (A2)
01DDA4: 6730                     beq     $1ddd6
01DDA6: 426A005E                 clr.w   ($5e,A2)
01DDAA: 4A6DFC48                 tst.w   (-$3b8,A5)
01DDAE: 660A                     bne     $1ddba
01DDB0: 257C00021E9400E6         move.l  #$21e94, ($e6,A2)
01DDB8: 601A                     bra     $1ddd4
01DDBA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01DDC0: 660A                     bne     $1ddcc
01DDC2: 257C00021E9400E6         move.l  #$21e94, ($e6,A2)
01DDCA: 6008                     bra     $1ddd4
01DDCC: 257C00021ED400E6         move.l  #$21ed4, ($e6,A2)
01DDD4: 6030                     bra     $1de06
01DDD6: 357C0080005E             move.w  #$80, ($5e,A2)
01DDDC: 4A6DFC48                 tst.w   (-$3b8,A5)
01DDE0: 660A                     bne     $1ddec
01DDE2: 257C00021EB400E6         move.l  #$21eb4, ($e6,A2)
01DDEA: 601A                     bra     $1de06
01DDEC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01DDF2: 660A                     bne     $1ddfe
01DDF4: 257C00021EB400E6         move.l  #$21eb4, ($e6,A2)
01DDFC: 6008                     bra     $1de06
01DDFE: 257C00021EF400E6         move.l  #$21ef4, ($e6,A2)
01DE06: 302A005E                 move.w  ($5e,A2), D0
01DE0A: 06000010                 addi.b  #$10, D0
01DE0E: EA48                     lsr.w   #5, D0
01DE10: 354000EC                 move.w  D0, ($ec,A2)
01DE14: 4EBA4ACC                 jsr     ($4acc,PC) ; ($228e2)
01DE18: 6B0A                     bmi     $1de24
01DE1A: 257C0001DDA000DE         move.l  #$1dda0, ($de,A2)
01DE22: 4E75                     rts
01DE24: 357C000100E2             move.w  #$1, ($e2,A2)
01DE2A: 257C0001DE3400DE         move.l  #$1de34, ($de,A2)
01DE32: 4E75                     rts

; ROM DATA 0x021930..0x0219b4 exclusive: Original three LOD body sequences for state5 loose-ball approach.
; SHA256 238e285a546a5d7de734ad0145834ff2bc36cf019cc43bee35091bd1cd78e0df
021930: 00011DAD00011DB500011DBD00011DC5 dc.w $0001, $1DAD, $0001, $1DB5, $0001, $1DBD, $0001, $1DC5
021940: 00011DCD00011DD500011DDD00011DE5 dc.w $0001, $1DCD, $0001, $1DD5, $0001, $1DDD, $0001, $1DE5
021950: 00011DED00011DF5FFFFFFFF00011EA9 dc.w $0001, $1DED, $0001, $1DF5, $FFFF, $FFFF, $0001, $1EA9
021960: 00011EB100011EB900011EC100011EC9 dc.w $0001, $1EB1, $0001, $1EB9, $0001, $1EC1, $0001, $1EC9
021970: 00011ED100011ED900011EE100011EE9 dc.w $0001, $1ED1, $0001, $1ED9, $0001, $1EE1, $0001, $1EE9
021980: 00011EF1FFFFFFFF000121240001212C dc.w $0001, $1EF1, $FFFF, $FFFF, $0001, $2124, $0001, $212C
021990: 000121340001213C000121440001214C dc.w $0001, $2134, $0001, $213C, $0001, $2144, $0001, $214C
0219A0: 000121540001215C000121640001216C dc.w $0001, $2154, $0001, $215C, $0001, $2164, $0001, $216C
0219B0: FFFFFFFF                         dc.w $FFFF, $FFFF

; ROM DATA 0x021e94..0x021f14 exclusive: Four original side/LOD clearance animation programs, seven duration/graphic pairs plus terminator.
; SHA256 a1d2b403ab31c72cf45968142533e40b4aa1247acbc4dd486ffa146ff723ed84
021E94: 00041D33000E1D3400061D3500061D36 dc.w $0004, $1D33, $000E, $1D34, $0006, $1D35, $0006, $1D36
021EA4: 00061D3700041D38000A1D3900000000 dc.w $0006, $1D37, $0004, $1D38, $000A, $1D39, $0000, $0000
021EB4: 00041D54000E1D5500061D5600061D57 dc.w $0004, $1D54, $000E, $1D55, $0006, $1D56, $0006, $1D57
021EC4: 00061D5800041D59000A1D5A00000000 dc.w $0006, $1D58, $0004, $1D59, $000A, $1D5A, $0000, $0000
021ED4: 000420A4000E20A5000620A6000620A7 dc.w $0004, $20A4, $000E, $20A5, $0006, $20A6, $0006, $20A7
021EE4: 000620A8000420A9000A20AA00000000 dc.w $0006, $20A8, $0004, $20A9, $000A, $20AA, $0000, $0000
021EF4: 000420C5000E20C6000620C7000620C8 dc.w $0004, $20C5, $000E, $20C6, $0006, $20C7, $0006, $20C8
021F04: 000620C9000420CA000A20CB00000000 dc.w $0006, $20C9, $0004, $20CA, $000A, $20CB, $0000, $0000
