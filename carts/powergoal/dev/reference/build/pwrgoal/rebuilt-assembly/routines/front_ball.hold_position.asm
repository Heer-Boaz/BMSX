; Four original hold sites and exact table/index/height behavior
; C: logic/recovered_front_ball.c :: hold_position
; Contract: factored-helper; source SHA256: 98eefbe9729637dcde177d8673632e162d7c64f8e9f550a732ecabbb645ba6d6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031882, 0x0318c2, 0x031a76, 0x031abe
; ADD.B16 then LSR.B5 retains the facing high byte; signed word*4 index selects original MOVEM.W XY pairs. Standing writes absolute height200(first)/1a0(second). Jump adds actor height with word wrap. Outlying signed indices from nonzero high bytes are compared against original ROM.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031882
031882: 302A005E                 move.w  ($5e,A2), D0
031886: 06000010                 addi.b  #$10, D0
03188A: EA08                     lsr.b   #5, D0
03188C: 4CBB0003052000FE         movem.w ($fe,PC,D0.w*4), D0-D1
031894: D06A0006                 add.w   ($6,A2), D0
031898: D26A0008                 add.w   ($8,A2), D1
03189C: 343C0200                 move.w  #$200, D2
0318A0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; Code interval begins at 0x0318c2
0318C2: 302A005E                 move.w  ($5e,A2), D0
0318C6: 06000010                 addi.b  #$10, D0
0318CA: EA08                     lsr.b   #5, D0
0318CC: 4CBB0003052000DE         movem.w ($de,PC,D0.w*4), D0-D1
0318D4: D06A0006                 add.w   ($6,A2), D0
0318D8: D26A0008                 add.w   ($8,A2), D1
0318DC: 343C01A0                 move.w  #$1a0, D2
0318E0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; Code interval begins at 0x031a76
031A76: 302A005E                 move.w  ($5e,A2), D0
031A7A: 06000010                 addi.b  #$10, D0
031A7E: EA08                     lsr.b   #5, D0
031A80: 4CBB00030520FF0A         movem.w (-$f6,PC,D0.w*4), D0-D1
031A88: D06A0006                 add.w   ($6,A2), D0
031A8C: D26A0008                 add.w   ($8,A2), D1
031A90: 342A000A                 move.w  ($a,A2), D2
031A94: 06420200                 addi.w  #$200, D2
031A98: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; Code interval begins at 0x031abe
031ABE: 302A005E                 move.w  ($5e,A2), D0
031AC2: 06000010                 addi.b  #$10, D0
031AC6: EA08                     lsr.b   #5, D0
031AC8: 4CBB00030520FEE2         movem.w (-$11e,PC,D0.w*4), D0-D1
031AD0: D06A0006                 add.w   ($6,A2), D0
031AD4: D26A0008                 add.w   ($8,A2), D1
031AD8: 342A000A                 move.w  ($a,A2), D2
031ADC: 064201A0                 addi.w  #$1a0, D2
031AE0: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; ROM DATA 0x03198e..0x0319ae exclusive: Eight signed-word XY pairs for first hold; radius112 encoded as exact direction words
; SHA256 b93ab7a4e1cf25359f755149e25e0aee98c8541fe17ecf8877d644a0a4a46b25
03198E: 00700000004F004F00000070FFB1004F dc.w $0070, $0000, $004F, $004F, $0000, $0070, $FFB1, $004F
03199E: FF900000FFB1FFB10000FF90004FFFB1 dc.w $FF90, $0000, $FFB1, $FFB1, $0000, $FF90, $004F, $FFB1

; ROM DATA 0x0319ae..0x0319ce exclusive: Eight signed-word XY pairs for second/shot hold; radius176 encoded as exact direction words
; SHA256 f70f4d6ad936e1402b742cfa4a889d8f854f1c9a192db1e8a4b86f35a37b2079
0319AE: 00B00000007C007C000000B0FF84007C dc.w $00B0, $0000, $007C, $007C, $0000, $00B0, $FF84, $007C
0319BE: FF500000FF84FF840000FF50007CFF84 dc.w $FF50, $0000, $FF84, $FF84, $0000, $FF50, $007C, $FF84
