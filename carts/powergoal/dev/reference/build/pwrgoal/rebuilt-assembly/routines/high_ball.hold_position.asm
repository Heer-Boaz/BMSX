; Original held-ball offsets before each family release
; C: logic/recovered_high_ball.c :: hold_position
; Contract: factored-helper; source SHA256: 569a589854bca3ff059c59c713270952a9b4b805887d10e0abc690be6a500215
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031d00, 0x031ff2, 0x03206c
; First family ADDI.B90 then LSR.B5 retains the high byte; indexed D0.w is sign-extended before scaling by4, and ballheight is actorheight+180. Second family uses its eight XYZ triples; hold rounds low facingbyte by16 before LSR.W5, whereas release uses facing>>5 directly and its distinct320f8 table. Every position addition wraps as a word. Post-draw hold placement and pre-release second-family placement retain their original ordering.
; Validation: build/pwrgoal/high-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031d00
031D00: 302A005E                 move.w  ($5e,A2), D0
031D04: 06000090                 addi.b  #-$70, D0
031D08: EA08                     lsr.b   #5, D0
031D0A: 4CBB000305200114         movem.w ($114,PC,D0.w*4), D0-D1
031D12: D06A0006                 add.w   ($6,A2), D0
031D16: D26A0008                 add.w   ($8,A2), D1
031D1A: 342A000A                 move.w  ($a,A2), D2
031D1E: 06420180                 addi.w  #$180, D2
031D22: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; Code interval begins at 0x031ff2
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

; Code interval begins at 0x03206c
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

; ROM DATA 0x031e22..0x031e42 exclusive: Eight first-family XY pairs; height offset180 is in code
; SHA256 b675063efa60a040bc05817441329498d56767ac73e778d1471955061c43e310
031E22: 002000000016001600000020FFEA0016 dc.w $0020, $0000, $0016, $0016, $0000, $0020, $FFEA, $0016
031E32: FFE00000FFEAFFEA0000FFE00016FFEA dc.w $FFE0, $0000, $FFEA, $FFEA, $0000, $FFE0, $0016, $FFEA

; ROM DATA 0x032026..0x032056 exclusive: Eight second-family held-ball XYZ triples
; SHA256 f333343c86f84085a81680e66361193afa1209d353eccd035a66b95124987392
032026: FFE000B00120FF5000200120FF500020 dc.w $FFE0, $00B0, $0120, $FF50, $0020, $0120, $FF50, $0020
032036: 012000B000200120002000B00120FFC0 dc.w $0120, $00B0, $0020, $0120, $0020, $00B0, $0120, $FFC0
032046: 00A00120004000A00120004000A00120 dc.w $00A0, $0120, $0040, $00A0, $0120, $0040, $00A0, $0120

; ROM DATA 0x0320f8..0x032128 exclusive: Eight distinct second-family release XYZ triples
; SHA256 136500237775a09565018bb0c7aff2f734b66bd9f2d6f8a7e9dc01dc28b6e7a8
0320F8: 0018001801B0FFE8001801B0FFE80018 dc.w $0018, $0018, $01B0, $FFE8, $0018, $01B0, $FFE8, $0018
032108: 01B00018001801B0FFE8001801B0FFE8 dc.w $01B0, $0018, $0018, $01B0, $FFE8, $0018, $01B0, $FFE8
032118: 001801B00018001801B00018001801B0 dc.w $0018, $01B0, $0018, $0018, $01B0, $0018, $0018, $01B0
