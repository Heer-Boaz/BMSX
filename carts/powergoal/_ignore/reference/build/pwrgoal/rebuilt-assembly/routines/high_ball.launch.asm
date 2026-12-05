; Actual variant-word and button-controlled pass/shot launch profiles
; C: logic/recovered_high_ball.c :: launch
; Contract: factored-helper; source SHA256: 569a589854bca3ff059c59c713270952a9b4b805887d10e0abc690be6a500215
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031d44, 0x032090
; Nonzero actor+8a uses303ba goal-angle correction then32f92 shot. Buttonbit4 selects speed64/verticalffe60000; otherwise66/000c0000. Zero+8a uses32f42 pass; bit5 selects distance500/speed34, otherwise900/42. Existing aerial_pass/shot implement original curve table32fe2 and one/two identical68/69 sound calls. The ordered release event denotes possession-clear instruction2b0f0 or2afb4 after those sounds. Launch arithmetic stays in the already mapped ball-launch subsystem; no duplicate game implementation.
; Validation: build/pwrgoal/high-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031d44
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

; Code interval begins at 0x032090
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

; ROM DATA 0x032fe2..0x033002 exclusive: Original sixteen directional curve-selection words
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
032FE2: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $00A0, $0060, $0080
032FF2: FFFF00E000200000FFFF00C00040FFFF dc.w $FFFF, $00E0, $0020, $0000, $FFFF, $00C0, $0040, $FFFF

; ROM DATA 0x02bcc2..0x02bec3 exclusive: Original513-byte atan table supplied to303ba goal-angle correction
; SHA256 3965d745dbf9407548d6de361b1bd1ff90df7d34584f16d42f214e023648bf5c
02BCC2: 00000000000000010101010101010101 dc.b $00, $00, $00, $00, $00, $00, $00, $01, $01, $01, $01, $01, $01, $01, $01, $01
02BCD2: 01010102020202020202020202020202 dc.b $01, $01, $01, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02
02BCE2: 03030303030303030303030303040404 dc.b $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $04, $04, $04
02BCF2: 04040404040404040405050505050505 dc.b $04, $04, $04, $04, $04, $04, $04, $04, $04, $05, $05, $05, $05, $05, $05, $05
02BD02: 05050505050506060606060606060606 dc.b $05, $05, $05, $05, $05, $05, $06, $06, $06, $06, $06, $06, $06, $06, $06, $06
02BD12: 06060607070707070707070707070707 dc.b $06, $06, $06, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07
02BD22: 08080808080808080808080808090909 dc.b $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $09, $09, $09
02BD32: 090909090909090909090A0A0A0A0A0A dc.b $09, $09, $09, $09, $09, $09, $09, $09, $09, $09, $0A, $0A, $0A, $0A, $0A, $0A
02BD42: 0A0A0A0A0A0A0A0B0B0B0B0B0B0B0B0B dc.b $0A, $0A, $0A, $0A, $0A, $0A, $0A, $0B, $0B, $0B, $0B, $0B, $0B, $0B, $0B, $0B
02BD52: 0B0B0B0B0B0C0C0C0C0C0C0C0C0C0C0C dc.b $0B, $0B, $0B, $0B, $0B, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C
02BD62: 0C0C0C0D0D0D0D0D0D0D0D0D0D0D0D0D dc.b $0C, $0C, $0C, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D
02BD72: 0D0E0E0E0E0E0E0E0E0E0E0E0E0E0E0F dc.b $0D, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0F
02BD82: 0F0F0F0F0F0F0F0F0F0F0F0F0F101010 dc.b $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $10, $10, $10
02BD92: 10101010101010101010101011111111 dc.b $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $11, $11, $11, $11
02BDA2: 11111111111111111111111212121212 dc.b $11, $11, $11, $11, $11, $11, $11, $11, $11, $11, $11, $12, $12, $12, $12, $12
02BDB2: 12121212121212121212131313131313 dc.b $12, $12, $12, $12, $12, $12, $12, $12, $12, $12, $13, $13, $13, $13, $13, $13
02BDC2: 13131313131313131313141414141414 dc.b $13, $13, $13, $13, $13, $13, $13, $13, $13, $13, $14, $14, $14, $14, $14, $14
02BDD2: 14141414141414141414151515151515 dc.b $14, $14, $14, $14, $14, $14, $14, $14, $14, $14, $15, $15, $15, $15, $15, $15
02BDE2: 15151515151515151515151616161616 dc.b $15, $15, $15, $15, $15, $15, $15, $15, $15, $15, $15, $16, $16, $16, $16, $16
02BDF2: 16161616161616161616161617171717 dc.b $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $17, $17, $17, $17
02BE02: 17171717171717171717171717171818 dc.b $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $18, $18
02BE12: 18181818181818181818181818181818 dc.b $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18
02BE22: 19191919191919191919191919191919 dc.b $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19
02BE32: 1919191A1A1A1A1A1A1A1A1A1A1A1A1A dc.b $19, $19, $19, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A
02BE42: 1A1A1A1A1A1A1B1B1B1B1B1B1B1B1B1B dc.b $1A, $1A, $1A, $1A, $1A, $1A, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B
02BE52: 1B1B1B1B1B1B1B1B1B1B1C1C1C1C1C1C dc.b $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1C, $1C, $1C, $1C, $1C, $1C
02BE62: 1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1D dc.b $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1D
02BE72: 1D1D1D1D1D1D1D1D1D1D1D1D1D1D1D1D dc.b $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D
02BE82: 1D1D1D1D1D1E1E1E1E1E1E1E1E1E1E1E dc.b $1D, $1D, $1D, $1D, $1D, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E
02BE92: 1E1E1E1E1E1E1E1E1E1E1E1E1F1F1F1F dc.b $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1F, $1F, $1F, $1F
02BEA2: 1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F dc.b $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F
02BEB2: 1F1F1F1F202020202020202020202020 dc.b $1F, $1F, $1F, $1F, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20
02BEC2: 20                               dc.b $20
