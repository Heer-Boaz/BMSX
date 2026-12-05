; 51ce uses521a rectangle without51b6 height/owner gates
; C: logic/recovered_near_action.c :: powergoal_near_action_contact
; Contract: helper; source SHA256: 4429698a9f04785ce64fb2b304fb19b409409a54e07643fe90d8ed020d71b4c6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0051ce
; 51ce uses521a rectangle without51b6 height/owner gates. Target bit5 rejects; facing, pending reaction, attacker pointer and callback preserve original widths.
; Validation: build/pwrgoal/near-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x002062
002062: 2F02                     move.l  D2, -(A7)
002064: 024000FF                 andi.w  #$ff, D0
002068: 3400                     move.w  D0, D2
00206A: 060200C0                 addi.b  #-$40, D2
00206E: 343B2320021A             move.w  ($21a,PC,D2.w*2), D2
002074: 303B03200214             move.w  ($214,PC,D0.w*2), D0
00207A: C1C1                     muls.w  D1, D0
00207C: E580                     asl.l   #2, D0
00207E: 4840                     swap    D0
002080: C3C2                     muls.w  D2, D1
002082: E581                     asl.l   #2, D1
002084: 4841                     swap    D1
002086: 241F                     move.l  (A7)+, D2
002088: 4E75                     rts

; Code interval begins at 0x0051ce
0051CE: 3240                     movea.w D0, A1
0051D0: 4EBA0048                 jsr     ($48,PC) ; ($521a)
0051D4: 6740                     beq     $5216
0051D6: 082800050001             btst    #$5, ($1,A0)
0051DC: 6638                     bne     $5216
0051DE: 3009                     move.w  A1, D0
0051E0: 6B10                     bmi     $51f2
0051E2: 322A005E                 move.w  ($5e,A2), D1
0051E6: 3141005C                 move.w  D1, ($5c,A0)
0051EA: 06010080                 addi.b  #-$80, D1
0051EE: 3141005E                 move.w  D1, ($5e,A0)
0051F2: 0050C000                 ori.w   #$c000, (A0)
0051F6: 3228003C                 move.w  ($3c,A0), D1
0051FA: 02407FFF                 andi.w  #$7fff, D0
0051FE: 01C1                     bset    D0, D1
005200: 3141003C                 move.w  D1, ($3c,A0)
005204: 214A0082                 move.l  A2, ($82,A0)
005208: 3F280022                 move.w  ($22,A0), -(A7)
00520C: 4EB80B8A                 jsr     $b8a.w
005210: 544F                     addq.w  #2, A7
005212: 70FF                     moveq   #-$1, D0
005214: 4E75                     rts
005216: 7000                     moveq   #$0, D0
005218: 4E75                     rts
00521A: 4A6A0078                 tst.w   ($78,A2)
00521E: 6B2C                     bmi     $524c
005220: 3041                     movea.w D1, A0
005222: 302A007E                 move.w  ($7e,A2), D0
005226: 906A005E                 sub.w   ($5e,A2), D0
00522A: 322A0080                 move.w  ($80,A2), D1
00522E: 4EB82062                 jsr     $2062.w
005232: 9048                     sub.w   A0, D0
005234: D042                     add.w   D2, D0
005236: D442                     add.w   D2, D2
005238: B042                     cmp.w   D2, D0
00523A: 6210                     bhi     $524c
00523C: D243                     add.w   D3, D1
00523E: D643                     add.w   D3, D3
005240: B243                     cmp.w   D3, D1
005242: 6208                     bhi     $524c
005244: 206A007A                 movea.l ($7a,A2), A0
005248: 70FF                     moveq   #-$1, D0
00524A: 4E75                     rts
00524C: 7000                     moveq   #$0, D0
00524E: 4E75                     rts

; ROM DATA 0x00228a..0x00248a exclusive: 256 signed Q14 cosine words used by2062
; SHA256 9daea6b5a39be854642473ddebb5f32f795d9ae9b8b9e254ee042734d1085a1a
00228A: 40003FFB3FEC3FD33FB13F843F4E3F0E dc.w $4000, $3FFB, $3FEC, $3FD3, $3FB1, $3F84, $3F4E, $3F0E
00229A: 3EC53E713E143DAE3D3E3CC53C423BB6 dc.w $3EC5, $3E71, $3E14, $3DAE, $3D3E, $3CC5, $3C42, $3BB6
0022AA: 3B203A8239DA392A387137AF36E53612 dc.w $3B20, $3A82, $39DA, $392A, $3871, $37AF, $36E5, $3612
0022BA: 3536345333673274317930762F6B2E5A dc.w $3536, $3453, $3367, $3274, $3179, $3076, $2F6B, $2E5A
0022CA: 2D412C212AFA29CD2899275F261F24DA dc.w $2D41, $2C21, $2AFA, $29CD, $2899, $275F, $261F, $24DA
0022DA: 238E223D20E71F8B1E2B1CC61B5D19EF dc.w $238E, $223D, $20E7, $1F8B, $1E2B, $1CC6, $1B5D, $19EF
0022EA: 187D1708158F1413129411110F8C0E05 dc.w $187D, $1708, $158F, $1413, $1294, $1111, $0F8C, $0E05
0022FA: 0C7C0AF1096407D5064504B503230192 dc.w $0C7C, $0AF1, $0964, $07D5, $0645, $04B5, $0323, $0192
00230A: 0000FE6EFCDDFB4BF9BBF82BF69CF50F dc.w $0000, $FE6E, $FCDD, $FB4B, $F9BB, $F82B, $F69C, $F50F
00231A: F384F1FBF074EEEFED6CEBEDEA71E8F8 dc.w $F384, $F1FB, $F074, $EEEF, $ED6C, $EBED, $EA71, $E8F8
00232A: E783E611E4A3E33AE1D5E075DF19DDC3 dc.w $E783, $E611, $E4A3, $E33A, $E1D5, $E075, $DF19, $DDC3
00233A: DC72DB26D9E1D8A1D767D633D506D3DF dc.w $DC72, $DB26, $D9E1, $D8A1, $D767, $D633, $D506, $D3DF
00234A: D2BFD1A6D095CF8ACE87CD8CCC99CBAD dc.w $D2BF, $D1A6, $D095, $CF8A, $CE87, $CD8C, $CC99, $CBAD
00235A: CACAC9EEC91BC851C78FC6D6C626C57E dc.w $CACA, $C9EE, $C91B, $C851, $C78F, $C6D6, $C626, $C57E
00236A: C4E0C44AC3BEC33BC2C2C252C1ECC18F dc.w $C4E0, $C44A, $C3BE, $C33B, $C2C2, $C252, $C1EC, $C18F
00237A: C13BC0F2C0B2C07CC04FC02DC014C005 dc.w $C13B, $C0F2, $C0B2, $C07C, $C04F, $C02D, $C014, $C005
00238A: C000C005C014C02DC04FC07CC0B2C0F2 dc.w $C000, $C005, $C014, $C02D, $C04F, $C07C, $C0B2, $C0F2
00239A: C13BC18FC1ECC252C2C2C33BC3BEC44A dc.w $C13B, $C18F, $C1EC, $C252, $C2C2, $C33B, $C3BE, $C44A
0023AA: C4E0C57EC626C6D6C78FC851C91BC9EE dc.w $C4E0, $C57E, $C626, $C6D6, $C78F, $C851, $C91B, $C9EE
0023BA: CACACBADCC99CD8CCE87CF8AD095D1A6 dc.w $CACA, $CBAD, $CC99, $CD8C, $CE87, $CF8A, $D095, $D1A6
0023CA: D2BFD3DFD506D633D767D8A1D9E1DB26 dc.w $D2BF, $D3DF, $D506, $D633, $D767, $D8A1, $D9E1, $DB26
0023DA: DC72DDC3DF19E075E1D5E33AE4A3E611 dc.w $DC72, $DDC3, $DF19, $E075, $E1D5, $E33A, $E4A3, $E611
0023EA: E783E8F8EA71EBEDED6CEEEFF074F1FB dc.w $E783, $E8F8, $EA71, $EBED, $ED6C, $EEEF, $F074, $F1FB
0023FA: F384F50FF69CF82BF9BBFB4BFCDDFE6E dc.w $F384, $F50F, $F69C, $F82B, $F9BB, $FB4B, $FCDD, $FE6E
00240A: 00000192032304B5064507D509640AF1 dc.w $0000, $0192, $0323, $04B5, $0645, $07D5, $0964, $0AF1
00241A: 0C7C0E050F8C111112941413158F1708 dc.w $0C7C, $0E05, $0F8C, $1111, $1294, $1413, $158F, $1708
00242A: 187D19EF1B5D1CC61E2B1F8B20E7223D dc.w $187D, $19EF, $1B5D, $1CC6, $1E2B, $1F8B, $20E7, $223D
00243A: 238E24DA261F275F289929CD2AFA2C21 dc.w $238E, $24DA, $261F, $275F, $2899, $29CD, $2AFA, $2C21
00244A: 2D412E5A2F6B30763179327433673453 dc.w $2D41, $2E5A, $2F6B, $3076, $3179, $3274, $3367, $3453
00245A: 3536361236E537AF3871392A39DA3A82 dc.w $3536, $3612, $36E5, $37AF, $3871, $392A, $39DA, $3A82
00246A: 3B203BB63C423CC53D3E3DAE3E143E71 dc.w $3B20, $3BB6, $3C42, $3CC5, $3D3E, $3DAE, $3E14, $3E71
00247A: 3EC53F0E3F4E3F843FB13FD33FEC3FFB dc.w $3EC5, $3F0E, $3F4E, $3F84, $3FB1, $3FD3, $3FEC, $3FFB
