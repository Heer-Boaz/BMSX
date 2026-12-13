; Keeper ready jump1c7e6, genuine shared contact/catch and exact state returns
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: coroutine; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c714, 0x01c7ae, 0x01c7e6, 0x01c814, 0x01c82a, 0x01c89e, 0x01c8ba, 0x01c956, 0x01c964
; The46-byte1c7e6 prefix is new; shared original bodies were already translated and are rechecked only along these paths. Extra event11 is native draw-time world-state metadata, not an original queue request. The original228e2 cached projection is preserved. Original queue calls are patched to RTS only at declared allocation/sound/task boundaries; all projection, height, contact, movement and claim code executes unchanged.
; Validation: build/pwrgoal/keeper-ready-jump/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c714
01C714: 08D20007                 bset    #$7, (A2)
01C718: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C71E: 426A005A                 clr.w   ($5a,A2)
01C722: 0C2E00400003             cmpi.b  #$40, ($3,A6)
01C728: 6E00050C                 bgt     $1cc36
01C72C: 426E0026                 clr.w   ($26,A6)
01C730: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
01C736: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01C73A: 9240                     sub.w   D0, D1
01C73C: 6604                     bne     $1c742
01C73E: 426E0024                 clr.w   ($24,A6)
01C742: 4A6E0024                 tst.w   ($24,A6)
01C746: 6712                     beq     $1c75a
01C748: 4A2E0033                 tst.b   ($33,A6)
01C74C: 660C                     bne     $1c75a
01C74E: 102DE860                 move.b  (-$17a0,A5), D0
01C752: B02A0047                 cmp.b   ($47,A2), D0
01C756: 6200086E                 bhi     $1cfc6
01C75A: 4A6DFC48                 tst.w   (-$3b8,A5)
01C75E: 660A                     bne     $1c76a
01C760: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C768: 601A                     bra     $1c784
01C76A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C770: 660A                     bne     $1c77c
01C772: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C77A: 6008                     bra     $1c784
01C77C: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C784: 4A6DFC48                 tst.w   (-$3b8,A5)
01C788: 660A                     bne     $1c794
01C78A: 257C00021F3400E6         move.l  #$21f34, ($e6,A2)
01C792: 601A                     bra     $1c7ae
01C794: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C79A: 660A                     bne     $1c7a6
01C79C: 257C00021F4400E6         move.l  #$21f44, ($e6,A2)
01C7A4: 6008                     bra     $1c7ae
01C7A6: 257C00021F4400E6         move.l  #$21f44, ($e6,A2)
01C7AE: 4A6E0024                 tst.w   ($24,A6)
01C7B2: 6632                     bne     $1c7e6
01C7B4: 426A000A                 clr.w   ($a,A2)
01C7B8: 4A6DFC48                 tst.w   (-$3b8,A5)
01C7BC: 660A                     bne     $1c7c8
01C7BE: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C7C6: 601A                     bra     $1c7e2
01C7C8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C7CE: 660A                     bne     $1c7da
01C7D0: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C7D8: 6008                     bra     $1c7e2
01C7DA: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C7E2: 60000030                 bra     $1c814
01C7E6: 41FA5FF4                 lea     ($5ff4,PC) ; ($227dc), A0
01C7EA: 41E8000A                 lea     ($a,A0), A0
01C7EE: 302E0012                 move.w  ($12,A6), D0
01C7F2: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)
01C7F8: 4CAA000C0006             movem.w ($6,A2), D2-D3
01C7FE: 4EB84580                 jsr     $4580.w
01C802: 4EB84716                 jsr     $4716.w
01C806: 203C000003D5             move.l  #$3d5, D0
01C80C: 4EB900003220             jsr     $3220.l
01C812: 6016                     bra     $1c82a
01C814: 4A2E0035                 tst.b   ($35,A6)
01C818: 6710                     beq     $1c82a
01C81A: 357C000700E2             move.w  #$7, ($e2,A2)
01C820: 257C0001C82A00DE         move.l  #$1c82a, ($de,A2)
01C828: 4E75                     rts
01C82A: 082A00060001             btst    #$6, ($1,A2)
01C830: 6704                     beq     $1c836
01C832: 4EBA61FA                 jsr     ($61fa,PC) ; ($22a2e)
01C836: 4EBA60AA                 jsr     ($60aa,PC) ; ($228e2)
01C83A: 4EBA4B6E                 jsr     ($4b6e,PC) ; ($213aa)
01C83E: 6A2E                     bpl     $1c86e
01C840: 4A2E0037                 tst.b   ($37,A6)
01C844: 671C                     beq     $1c862
01C846: 3F3C006F                 move.w  #$6f, -(A7)
01C84A: 4EB81886                 jsr     $1886.w
01C84E: 548F                     addq.l  #2, A7
01C850: 422E0032                 clr.b   ($32,A6)
01C854: 4EBA4DD8                 jsr     ($4dd8,PC) ; ($2162e)
01C858: 257C0001CBD000DE         move.l  #$1cbd0, ($de,A2)
01C860: 4E75                     rts
01C862: 4EB90002B22A             jsr     $2b22a.l
01C868: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01C86E: 302A005E                 move.w  ($5e,A2), D0
01C872: 322E0026                 move.w  ($26,A6), D1
01C876: 4EBA6BD0                 jsr     ($6bd0,PC) ; ($23448)
01C87A: 4EB900016F6E             jsr     $16f6e.l
01C880: 0C6E00180012             cmpi.w  #$18, ($12,A6)
01C886: 6536                     bcs     $1c8be
01C888: 4A2E0035                 tst.b   ($35,A6)
01C88C: 6710                     beq     $1c89e
01C88E: 357C000700E2             move.w  #$7, ($e2,A2)
01C894: 257C0001C89E00DE         move.l  #$1c89e, ($de,A2)
01C89C: 4E75                     rts
01C89E: 082A00060001             btst    #$6, ($1,A2)
01C8A4: 6614                     bne     $1c8ba
01C8A6: 426A000A                 clr.w   ($a,A2)
01C8AA: 357C000C00E2             move.w  #$c, ($e2,A2)
01C8B0: 257C0001C8BA00DE         move.l  #$1c8ba, ($de,A2)
01C8B8: 4E75                     rts
01C8BA: 600000A8                 bra     $1c964
01C8BE: 082A00060001             btst    #$6, ($1,A2)
01C8C4: 67000090                 beq     $1c956
01C8C8: 0C6D00050090             cmpi.w  #$5, ($90,A5)
01C8CE: 6714                     beq     $1c8e4
01C8D0: 4A6D0090                 tst.w   ($90,A5)
01C8D4: 670E                     beq     $1c8e4
01C8D6: 08AA00060001             bclr    #$6, ($1,A2)
01C8DC: 08AD00073B48             bclr    #$7, ($3b48,A5)
01C8E2: 6072                     bra     $1c956
01C8E4: 4A2E0034                 tst.b   ($34,A6)
01C8E8: 6626                     bne     $1c910
01C8EA: 3F3C006E                 move.w  #$6e, -(A7)
01C8EE: 4EB81886                 jsr     $1886.w
01C8F2: 548F                     addq.l  #2, A7
01C8F4: 062E00010034             addi.b  #$1, ($34,A6)
01C8FA: 426D3B6A                 clr.w   ($3b6a,A5)
01C8FE: 3F3C001F                 move.w  #$1f, -(A7)
01C902: 4EB809E4                 jsr     $9e4.w
01C906: 544F                     addq.w  #2, A7
01C908: 303C0005                 move.w  #$5, D0
01C90C: 4EB85514                 jsr     $5514.w
01C910: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01C916: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01C91C: 302A000A                 move.w  ($a,A2), D0
01C920: 06400300                 addi.w  #$300, D0
01C924: 3B403B52                 move.w  D0, ($3b52,A5)
01C928: 3B6A005E3B68             move.w  ($5e,A2), ($3b68,A5)
01C92E: 302E000A                 move.w  ($a,A6), D0
01C932: 06000010                 addi.b  #$10, D0
01C936: EA48                     lsr.w   #5, D0
01C938: 354000EC                 move.w  D0, ($ec,A2)
01C93C: 41FA1DEE                 lea     ($1dee,PC) ; ($1e72c), A0
01C940: 4EBA3398                 jsr     ($3398,PC) ; ($1fcda)
01C944: 4A6E0024                 tst.w   ($24,A6)
01C948: 660C                     bne     $1c956
01C94A: 3F3C006E                 move.w  #$6e, -(A7)
01C94E: 4EB81886                 jsr     $1886.w
01C952: 548F                     addq.l  #2, A7
01C954: 600E                     bra     $1c964
01C956: 526E0012                 addq.w  #1, ($12,A6)
01C95A: 257C0001C7AE00DE         move.l  #$1c7ae, ($de,A2)
01C962: 4E75                     rts
01C964: 4A2E0037                 tst.b   ($37,A6)
01C968: 6716                     beq     $1c980
01C96A: 3F3C006F                 move.w  #$6f, -(A7)
01C96E: 4EB81886                 jsr     $1886.w
01C972: 548F                     addq.l  #2, A7
01C974: 422E0032                 clr.b   ($32,A6)
01C978: 4EBA4CB4                 jsr     ($4cb4,PC) ; ($2162e)
01C97C: 60000252                 bra     $1cbd0
01C980: 08920007                 bclr    #$7, (A2)
01C984: 4A2E0033                 tst.b   ($33,A6)
01C988: 66000144                 bne     $1cace
01C98C: 302A0006                 move.w  ($6,A2), D0
01C990: 6A02                     bpl     $1c994
01C992: 4440                     neg.w   D0
01C994: 06400100                 addi.w  #$100, D0
01C998: 4EBA626C                 jsr     ($626c,PC) ; ($22c06)
01C99C: 6B000130                 bmi     $1cace
01C9A0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C9A6: 426A005A                 clr.w   ($5a,A2)
01C9AA: 4A6DFC48                 tst.w   (-$3b8,A5)
01C9AE: 660A                     bne     $1c9ba
01C9B0: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9B8: 601A                     bra     $1c9d4
01C9BA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C9C0: 660A                     bne     $1c9cc
01C9C2: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9CA: 6008                     bra     $1c9d4
01C9CC: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9D4: 4A6DFC48                 tst.w   (-$3b8,A5)
01C9D8: 660A                     bne     $1c9e4
01C9DA: 257C00021F2400E6         move.l  #$21f24, ($e6,A2)
01C9E2: 601A                     bra     $1c9fe
01C9E4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C9EA: 660A                     bne     $1c9f6
01C9EC: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01C9F4: 6008                     bra     $1c9fe
01C9F6: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01C9FE: 4A6E0024                 tst.w   ($24,A6)
01CA02: 6608                     bne     $1ca0c
01CA04: 3D7C00140012             move.w  #$14, ($12,A6)
01CA0A: 600E                     bra     $1ca1a
01CA0C: 426E0012                 clr.w   ($12,A6)
01CA10: 3F3C0074                 move.w  #$74, -(A7)
01CA14: 4EB81886                 jsr     $1886.w
01CA18: 548F                     addq.l  #2, A7
01CA1A: 302A00F0                 move.w  ($f0,A2), D0
01CA1E: 06000080                 addi.b  #-$80, D0
01CA22: 3540005E                 move.w  D0, ($5e,A2)
01CA26: 3D40000A                 move.w  D0, ($a,A6)
01CA2A: 06000010                 addi.b  #$10, D0
01CA2E: EA48                     lsr.w   #5, D0
01CA30: 354000EC                 move.w  D0, ($ec,A2)
01CA34: 426D3B6A                 clr.w   ($3b6a,A5)
01CA38: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01CA3E: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01CA44: 302A000A                 move.w  ($a,A2), D0
01CA48: 06400100                 addi.w  #$100, D0
01CA4C: 3B403B52                 move.w  D0, ($3b52,A5)
01CA50: 302A00EC                 move.w  ($ec,A2), D0
01CA54: 41FA1CD6                 lea     ($1cd6,PC) ; ($1e72c), A0
01CA58: 4EBA3280                 jsr     ($3280,PC) ; ($1fcda)
01CA5C: 4EBA5FD0                 jsr     ($5fd0,PC) ; ($22a2e)
01CA60: 4EBA5E80                 jsr     ($5e80,PC) ; ($228e2)
01CA64: 302A0006                 move.w  ($6,A2), D0
01CA68: 6A02                     bpl     $1ca6c
01CA6A: 4440                     neg.w   D0
01CA6C: 06400100                 addi.w  #$100, D0
01CA70: 4EBA6194                 jsr     ($6194,PC) ; ($22c06)
01CA74: 6B0C                     bmi     $1ca82
01CA76: 302A00F0                 move.w  ($f0,A2), D0
01CA7A: 323C0004                 move.w  #$4, D1
01CA7E: 4EBA69C8                 jsr     ($69c8,PC) ; ($23448)
01CA82: 4A6E0012                 tst.w   ($12,A6)
01CA86: 6708                     beq     $1ca90
01CA88: 046E00010012             subi.w  #$1, ($12,A6)
01CA8E: 6002                     bra     $1ca92
01CA90: 6018                     bra     $1caaa
01CA92: 303C0000                 move.w  #$0, D0
01CA96: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CA9C: 4EB852BE                 jsr     $52be.w
01CAA0: 257C0001CA3400DE         move.l  #$1ca34, ($de,A2)
01CAA8: 4E75                     rts
01CAAA: 4A2E0037                 tst.b   ($37,A6)
01CAAE: 670A                     beq     $1caba
01CAB0: 257C0001CACE00DE         move.l  #$1cace, ($de,A2)
01CAB8: 4E75                     rts
01CABA: 426A000A                 clr.w   ($a,A2)
01CABE: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01CAC6: 157C000D00DE             move.b  #$d, ($de,A2)
01CACC: 4E75                     rts

; ROM DATA 0x0227dc..0x0227e6 exclusive: Height-program header; negative counters read preceding words
; SHA256 80bc89cfcc00d285a5297d447bd7b0128b9705153e4fa717493cfcc3eaf771f7
0227DC: 000B00480000FFFA0000             dc.w $000B, $0048, $0000, $FFFA, $0000

; ROM DATA 0x0227e6..0x022816 exclusive: 24 original height WORDs; maximum432
; SHA256 b6a2d8c56ba5c49fe4d5f01990387b8e837b744d5b4132ba79029e572d2cc9c5
0227E6: 0045008400BD00F0011D014401650180 dc.w $0045, $0084, $00BD, $00F0, $011D, $0144, $0165, $0180
0227F6: 019501A401AD01B001B001AD01A40195 dc.w $0195, $01A4, $01AD, $01B0, $01B0, $01AD, $01A4, $0195
022806: 018001650144011D00F000BD00840045 dc.w $0180, $0165, $0144, $011D, $00F0, $00BD, $0084, $0045

; ROM DATA 0x022816..0x022818 exclusive: Next header WORD000e genuinely read at counter24
; SHA256 9f4917386c45e2c0da0d9b475f1a19cf2db1e929195c6a9f4966ca0d2105b196
022816: 000E                             dc.w $000E

; ROM DATA 0x021f34..0x021f54 exclusive: Ready transition LOD body sequences
; SHA256 2299d371bd393b77d5e05c999f6404c4589c8a3e358ea11c7abc23b89fcc3e7e
021F34: 00011CF700011CFF00281D07FFFFFFFF dc.w $0001, $1CF7, $0001, $1CFF, $0028, $1D07, $FFFF, $FFFF
021F44: 000120060001200E00282016FFFFFFFF dc.w $0001, $2006, $0001, $200E, $0028, $2016, $FFFF, $FFFF

; ROM DATA 0x0226f2..0x0226fa exclusive: Ready owned-ball overlay sequence
; SHA256 da00133ebedc37d2b899fee359c14daa47278bfb819388b6cb36eebe60b6d45b
0226F2: 2329233123392341                 dc.w $2329, $2331, $2339, $2341

; ROM DATA 0x01e72c..0x01e74c exclusive: Eight direction-dependent held-ball XY offsets
; SHA256 daa95e47adb384c4270b77a7641440d62d3883c11cd46cf6287292f706d69f1b
01E72C: 004000000040004000000040FFC00040 dc.w $0040, $0000, $0040, $0040, $0000, $0040, $FFC0, $0040
01E73C: FFC00000FFC0FFC00000FFC00040FFC0 dc.w $FFC0, $0000, $FFC0, $FFC0, $0000, $FFC0, $0040, $FFC0
