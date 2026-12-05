; powergoal_ai_launch_pass
; C: logic/recovered_ai_actions.c :: powergoal_ai_launch_pass
; Contract: reconstructed; source SHA256: 336493a703ace525cebf418d1e03fef4f8cf66ce2a812106230509f8dba14e26
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015886
; 
; Validation: build/pwrgoal/ai-actions/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x015886
015886: 6100F48C                 bsr     $14d14
01588A: 302A005E                 move.w  ($5e,A2), D0
01588E: 323C0040                 move.w  #$40, D1
015892: 4EB82062                 jsr     $2062.w
015896: D06A0006                 add.w   ($6,A2), D0
01589A: D26A0008                 add.w   ($8,A2), D1
01589E: 48AD00033B4E             movem.w D0-D1, ($3b4e,A5)
0158A4: 426D3B52                 clr.w   ($3b52,A5)
0158A8: 302A005E                 move.w  ($5e,A2), D0
0158AC: 322A008C                 move.w  ($8c,A2), D1
0158B0: 342A008A                 move.w  ($8a,A2), D2
0158B4: 0CAA001E0400008A         cmpi.l  #$1e0400, ($8a,A2)
0158BC: 660C                     bne     $158ca
0158BE: 3F3C0051                 move.w  #$51, -(A7)
0158C2: 4EB81886                 jsr     $1886.w
0158C6: 548F                     addq.l  #2, A7
0158C8: 6020                     bra     $158ea
0158CA: 0CAA00230900008A         cmpi.l  #$230900, ($8a,A2)
0158D2: 660C                     bne     $158e0
0158D4: 3F3C0052                 move.w  #$52, -(A7)
0158D8: 4EB81886                 jsr     $1886.w
0158DC: 548F                     addq.l  #2, A7
0158DE: 600A                     bra     $158ea
0158E0: 3F3C0060                 move.w  #$60, -(A7)
0158E4: 4EB81886                 jsr     $1886.w
0158E8: 548F                     addq.l  #2, A7
0158EA: 162A005F                 move.b  ($5f,A2), D3
0158EE: 962A005D                 sub.b   ($5d,A2), D3
0158F2: 06030060                 addi.b  #$60, D3
0158F6: 0C030040                 cmpi.b  #$40, D3
0158FA: 6212                     bhi     $1590e
0158FC: 4EB90002B00C             jsr     $2b00c.l
015902: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
015908: 50EA00A3                 st      ($a3,A2)
01590C: 4E75                     rts
01590E: 162A005F                 move.b  ($5f,A2), D3
015912: 962A005D                 sub.b   ($5d,A2), D3
015916: 060300E0                 addi.b  #-$20, D3
01591A: 0C030040                 cmpi.b  #$40, D3
01591E: 6212                     bhi     $15932
015920: 4EB90002B004             jsr     $2b004.l
015926: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
01592C: 50EA00A3                 st      ($a3,A2)
015930: 4E75                     rts
015932: 4EB90002B01E             jsr     $2b01e.l
015938: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
01593E: 51EA00A3                 sf      ($a3,A2)
015942: 4E75                     rts

; ROM DATA 0x014cf4..0x014d14 exclusive: Existing original input-angle lookup
; SHA256 efe200207db137ea25895fc4f517018dedce6122a3ac44eb29713a6e89699c01
014CF4: 0000000000000000000000A000600080 dc.b $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $00, $A0, $00, $60, $00, $80
014D04: 000000E000200000000000C000400000 dc.b $00, $00, $00, $E0, $00, $20, $00, $00, $00, $00, $00, $C0, $00, $40, $00, $00

; ROM DATA 0x00228a..0x00248a exclusive: Q14 cosine words used by2062
; SHA256 9daea6b5a39be854642473ddebb5f32f795d9ae9b8b9e254ee042734d1085a1a
00228A: 40003FFB3FEC3FD33FB13F843F4E3F0E dc.b $40, $00, $3F, $FB, $3F, $EC, $3F, $D3, $3F, $B1, $3F, $84, $3F, $4E, $3F, $0E
00229A: 3EC53E713E143DAE3D3E3CC53C423BB6 dc.b $3E, $C5, $3E, $71, $3E, $14, $3D, $AE, $3D, $3E, $3C, $C5, $3C, $42, $3B, $B6
0022AA: 3B203A8239DA392A387137AF36E53612 dc.b $3B, $20, $3A, $82, $39, $DA, $39, $2A, $38, $71, $37, $AF, $36, $E5, $36, $12
0022BA: 3536345333673274317930762F6B2E5A dc.b $35, $36, $34, $53, $33, $67, $32, $74, $31, $79, $30, $76, $2F, $6B, $2E, $5A
0022CA: 2D412C212AFA29CD2899275F261F24DA dc.b $2D, $41, $2C, $21, $2A, $FA, $29, $CD, $28, $99, $27, $5F, $26, $1F, $24, $DA
0022DA: 238E223D20E71F8B1E2B1CC61B5D19EF dc.b $23, $8E, $22, $3D, $20, $E7, $1F, $8B, $1E, $2B, $1C, $C6, $1B, $5D, $19, $EF
0022EA: 187D1708158F1413129411110F8C0E05 dc.b $18, $7D, $17, $08, $15, $8F, $14, $13, $12, $94, $11, $11, $0F, $8C, $0E, $05
0022FA: 0C7C0AF1096407D5064504B503230192 dc.b $0C, $7C, $0A, $F1, $09, $64, $07, $D5, $06, $45, $04, $B5, $03, $23, $01, $92
00230A: 0000FE6EFCDDFB4BF9BBF82BF69CF50F dc.b $00, $00, $FE, $6E, $FC, $DD, $FB, $4B, $F9, $BB, $F8, $2B, $F6, $9C, $F5, $0F
00231A: F384F1FBF074EEEFED6CEBEDEA71E8F8 dc.b $F3, $84, $F1, $FB, $F0, $74, $EE, $EF, $ED, $6C, $EB, $ED, $EA, $71, $E8, $F8
00232A: E783E611E4A3E33AE1D5E075DF19DDC3 dc.b $E7, $83, $E6, $11, $E4, $A3, $E3, $3A, $E1, $D5, $E0, $75, $DF, $19, $DD, $C3
00233A: DC72DB26D9E1D8A1D767D633D506D3DF dc.b $DC, $72, $DB, $26, $D9, $E1, $D8, $A1, $D7, $67, $D6, $33, $D5, $06, $D3, $DF
00234A: D2BFD1A6D095CF8ACE87CD8CCC99CBAD dc.b $D2, $BF, $D1, $A6, $D0, $95, $CF, $8A, $CE, $87, $CD, $8C, $CC, $99, $CB, $AD
00235A: CACAC9EEC91BC851C78FC6D6C626C57E dc.b $CA, $CA, $C9, $EE, $C9, $1B, $C8, $51, $C7, $8F, $C6, $D6, $C6, $26, $C5, $7E
00236A: C4E0C44AC3BEC33BC2C2C252C1ECC18F dc.b $C4, $E0, $C4, $4A, $C3, $BE, $C3, $3B, $C2, $C2, $C2, $52, $C1, $EC, $C1, $8F
00237A: C13BC0F2C0B2C07CC04FC02DC014C005 dc.b $C1, $3B, $C0, $F2, $C0, $B2, $C0, $7C, $C0, $4F, $C0, $2D, $C0, $14, $C0, $05
00238A: C000C005C014C02DC04FC07CC0B2C0F2 dc.b $C0, $00, $C0, $05, $C0, $14, $C0, $2D, $C0, $4F, $C0, $7C, $C0, $B2, $C0, $F2
00239A: C13BC18FC1ECC252C2C2C33BC3BEC44A dc.b $C1, $3B, $C1, $8F, $C1, $EC, $C2, $52, $C2, $C2, $C3, $3B, $C3, $BE, $C4, $4A
0023AA: C4E0C57EC626C6D6C78FC851C91BC9EE dc.b $C4, $E0, $C5, $7E, $C6, $26, $C6, $D6, $C7, $8F, $C8, $51, $C9, $1B, $C9, $EE
0023BA: CACACBADCC99CD8CCE87CF8AD095D1A6 dc.b $CA, $CA, $CB, $AD, $CC, $99, $CD, $8C, $CE, $87, $CF, $8A, $D0, $95, $D1, $A6
0023CA: D2BFD3DFD506D633D767D8A1D9E1DB26 dc.b $D2, $BF, $D3, $DF, $D5, $06, $D6, $33, $D7, $67, $D8, $A1, $D9, $E1, $DB, $26
0023DA: DC72DDC3DF19E075E1D5E33AE4A3E611 dc.b $DC, $72, $DD, $C3, $DF, $19, $E0, $75, $E1, $D5, $E3, $3A, $E4, $A3, $E6, $11
0023EA: E783E8F8EA71EBEDED6CEEEFF074F1FB dc.b $E7, $83, $E8, $F8, $EA, $71, $EB, $ED, $ED, $6C, $EE, $EF, $F0, $74, $F1, $FB
0023FA: F384F50FF69CF82BF9BBFB4BFCDDFE6E dc.b $F3, $84, $F5, $0F, $F6, $9C, $F8, $2B, $F9, $BB, $FB, $4B, $FC, $DD, $FE, $6E
00240A: 00000192032304B5064507D509640AF1 dc.b $00, $00, $01, $92, $03, $23, $04, $B5, $06, $45, $07, $D5, $09, $64, $0A, $F1
00241A: 0C7C0E050F8C111112941413158F1708 dc.b $0C, $7C, $0E, $05, $0F, $8C, $11, $11, $12, $94, $14, $13, $15, $8F, $17, $08
00242A: 187D19EF1B5D1CC61E2B1F8B20E7223D dc.b $18, $7D, $19, $EF, $1B, $5D, $1C, $C6, $1E, $2B, $1F, $8B, $20, $E7, $22, $3D
00243A: 238E24DA261F275F289929CD2AFA2C21 dc.b $23, $8E, $24, $DA, $26, $1F, $27, $5F, $28, $99, $29, $CD, $2A, $FA, $2C, $21
00244A: 2D412E5A2F6B30763179327433673453 dc.b $2D, $41, $2E, $5A, $2F, $6B, $30, $76, $31, $79, $32, $74, $33, $67, $34, $53
00245A: 3536361236E537AF3871392A39DA3A82 dc.b $35, $36, $36, $12, $36, $E5, $37, $AF, $38, $71, $39, $2A, $39, $DA, $3A, $82
00246A: 3B203BB63C423CC53D3E3DAE3E143E71 dc.b $3B, $20, $3B, $B6, $3C, $42, $3C, $C5, $3D, $3E, $3D, $AE, $3E, $14, $3E, $71
00247A: 3EC53F0E3F4E3F843FB13FD33FEC3FFB dc.b $3E, $C5, $3F, $0E, $3F, $4E, $3F, $84, $3F, $B1, $3F, $D3, $3F, $EC, $3F, $FB
