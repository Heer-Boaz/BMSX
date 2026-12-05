; Two independently timed signed-relative panel sequences
; C: logic/recovered_goal_result.c :: sequence
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x009f74
; SUBQ.W/BGT uses original signed overflow; negative sequence words add signed offsets to A3/A4. Low and high halves of D7 belong to the two panels and are exchanged by the originalSWAP instructions.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x009f74
009F74: 5347                     subq.w  #1, D7
009F76: 6E1E                     bgt     $9f96
009F78: 3E1B                     move.w  (A3)+, D7
009F7A: 6A06                     bpl     $9f82
009F7C: D6C7                     adda.w  D7, A3
009F7E: 4247                     clr.w   D7
009F80: 60F2                     bra     $9f74
009F82: 2056                     movea.l (A6), A0
009F84: 43ED39C8                 lea     ($39c8,A5), A1
009F88: 301B                     move.w  (A3)+, D0
009F8A: 122D06C0                 move.b  ($6c0,A5), D1
009F8E: 4881                     ext.w   D1
009F90: 4EB90000A4AE             jsr     $a4ae.l
009F96: 4847                     swap    D7
009F98: 5347                     subq.w  #1, D7
009F9A: 6E20                     bgt     $9fbc
009F9C: 3E1C                     move.w  (A4)+, D7
009F9E: 6A06                     bpl     $9fa6
009FA0: D8C7                     adda.w  D7, A4
009FA2: 4247                     clr.w   D7
009FA4: 60F2                     bra     $9f98
009FA6: 206E0004                 movea.l ($4,A6), A0
009FAA: 43ED3A48                 lea     ($3a48,A5), A1
009FAE: 301C                     move.w  (A4)+, D0
009FB0: 122D06C1                 move.b  ($6c1,A5), D1
009FB4: 4881                     ext.w   D1
009FB6: 4EB90000A4AE             jsr     $a4ae.l
009FBC: 4847                     swap    D7
009FBE: 4E75                     rts

; ROM DATA 0x009d66..0x009dc2 exclusive: Six count/pose programs with negative relative loops
; SHA256 ff3a8e495bdc88392c305bdcc3e3519af0690ff5300edfca96fe17f0d0a8b009
009D66: 7FFF0000FFFA00160001000200020010 dc.w $7FFF, $0000, $FFFA, $0016, $0001, $0002, $0002, $0010
009D76: 000300080002FFEE0012000400080005 dc.w $0003, $0008, $0002, $FFEE, $0012, $0004, $0008, $0005
009D86: 0012000600080005FFEE000E00070002 dc.w $0012, $0006, $0008, $0005, $FFEE, $000E, $0007, $0002
009D96: 00080012000900060008FFEE0016000A dc.w $0008, $0012, $0009, $0006, $0008, $FFEE, $0016, $000A
009DA6: 0008000B0014000C0006000BFFEE003C dc.w $0008, $000B, $0014, $000C, $0006, $000B, $FFEE, $003C
009DB6: 000D0008000E7FFF000FFFF2         dc.w $000D, $0008, $000E, $7FFF, $000F, $FFF2
