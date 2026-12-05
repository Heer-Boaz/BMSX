; Bal aan eigenaar laten volgen
; C: logic/recovered_ball_control.c :: powergoal_dribble_follow
; Contract: reconstructed; source SHA256: f81182cc7e62442b352a138064c1beb8fe39c61b0b2d22f0a573c9c07a3ee21f
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02ae20
; 
; Validation: build/pwrgoal/ball-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02ae20
02AE20: 226D1B8A                 movea.l ($1b8a,A5), A1
02AE24: 322A0020                 move.w  ($20,A2), D1
02AE28: 9229005F                 sub.b   ($5f,A1), D1
02AE2C: 6626                     bne     $2ae54
02AE2E: 30290070                 move.w  ($70,A1), D0
02AE32: 9029005F                 sub.b   ($5f,A1), D0
02AE36: 0C000018                 cmpi.b  #$18, D0
02AE3A: 6310                     bls     $2ae4c
02AE3C: 0C0000E8                 cmpi.b  #-$18, D0
02AE40: 640A                     bcc     $2ae4c
02AE42: 356900700020             move.w  ($70,A1), ($20,A2)
02AE48: 1200                     move.b  D0, D1
02AE4A: 6008                     bra     $2ae54
02AE4C: 0C6A0040000A             cmpi.w  #$40, ($a,A2)
02AE52: 634A                     bls     $2ae9e
02AE54: 70F8                     moveq   #-$8, D0
02AE56: 4A01                     tst.b   D1
02AE58: 6A04                     bpl     $2ae5e
02AE5A: 4400                     neg.b   D0
02AE5C: 4401                     neg.b   D1
02AE5E: 426A0022                 clr.w   ($22,A2)
02AE62: 0C010008                 cmpi.b  #$8, D1
02AE66: 6306                     bls     $2ae6e
02AE68: D12A0021                 add.b   D0, ($21,A2)
02AE6C: 6006                     bra     $2ae74
02AE6E: 3569005E0020             move.w  ($5e,A1), ($20,A2)
02AE74: 302A0020                 move.w  ($20,A2), D0
02AE78: 32290072                 move.w  ($72,A1), D1
02AE7C: 04410018                 subi.w  #$18, D1
02AE80: 0C410044                 cmpi.w  #$44, D1
02AE84: 6E02                     bgt     $2ae88
02AE86: 7244                     moveq   #$44, D1
02AE88: 4EB82062                 jsr     $2062.w
02AE8C: D0690006                 add.w   ($6,A1), D0
02AE90: D2690008                 add.w   ($8,A1), D1
02AE94: 48AA00030006             movem.w D0-D1, ($6,A2)
02AE9A: 6000007C                 bra     $2af18
02AE9E: 0C6900340072             cmpi.w  #$34, ($72,A1)
02AEA4: 624A                     bhi     $2aef0
02AEA6: 0C6A0018000A             cmpi.w  #$18, ($a,A2)
02AEAC: 6220                     bhi     $2aece
02AEAE: 426A000A                 clr.w   ($a,A2)
02AEB2: 257C00060000002C         move.l  #$60000, ($2c,A2)
02AEBA: 30290088                 move.w  ($88,A1), D0
02AEBE: 6754                     beq     $2af14
02AEC0: 3200                     move.w  D0, D1
02AEC2: E449                     lsr.w   #2, D1
02AEC4: D041                     add.w   D1, D0
02AEC6: 5840                     addq.w  #4, D0
02AEC8: 0C400014                 cmpi.w  #$14, D0
02AECC: 6408                     bcc     $2aed6
02AECE: 7014                     moveq   #$14, D0
02AED0: 35400022                 move.w  D0, ($22,A2)
02AED4: 6042                     bra     $2af18
02AED6: 35400022                 move.w  D0, ($22,A2)
02AEDA: 7000                     moveq   #$0, D0
02AEDC: 4CAA001C0006             movem.w ($6,A2), D2-D4
02AEE2: 4EB852BE                 jsr     $52be.w
02AEE6: 6630                     bne     $2af18
02AEE8: 316A0020000A             move.w  ($20,A2), ($a,A0)
02AEEE: 6028                     bra     $2af18
02AEF0: 30290088                 move.w  ($88,A1), D0
02AEF4: B0690042                 cmp.w   ($42,A1), D0
02AEF8: 6408                     bcc     $2af02
02AEFA: 302A0022                 move.w  ($22,A2), D0
02AEFE: E248                     lsr.w   #1, D0
02AF00: 6012                     bra     $2af14
02AF02: 4A6A0022                 tst.w   ($22,A2)
02AF06: 6710                     beq     $2af18
02AF08: 30290088                 move.w  ($88,A1), D0
02AF0C: B06A0022                 cmp.w   ($22,A2), D0
02AF10: 6306                     bls     $2af18
02AF12: 5340                     subq.w  #1, D0
02AF14: 35400022                 move.w  D0, ($22,A2)
02AF18: 0C6A1C000006             cmpi.w  #$1c00, ($6,A2)
02AF1E: 6D18                     blt     $2af38
02AF20: 0C691C000006             cmpi.w  #$1c00, ($6,A1)
02AF26: 6E6C                     bgt     $2af94
02AF28: 357C1C000006             move.w  #$1c00, ($6,A2)
02AF2E: 426A0022                 clr.w   ($22,A2)
02AF32: 42AA002C                 clr.l   ($2c,A2)
02AF36: 601E                     bra     $2af56
02AF38: 0C6AE4000006             cmpi.w  #-$1c00, ($6,A2)
02AF3E: 6E16                     bgt     $2af56
02AF40: 0C69E4000006             cmpi.w  #-$1c00, ($6,A1)
02AF46: 6D4C                     blt     $2af94
02AF48: 357CE4000006             move.w  #$e400, ($6,A2)
02AF4E: 426A0022                 clr.w   ($22,A2)
02AF52: 42AA002C                 clr.l   ($2c,A2)
02AF56: 0C6A1D800008             cmpi.w  #$1d80, ($8,A2)
02AF5C: 6D18                     blt     $2af76
02AF5E: 0C691D800008             cmpi.w  #$1d80, ($8,A1)
02AF64: 6E2E                     bgt     $2af94
02AF66: 357C1D800008             move.w  #$1d80, ($8,A2)
02AF6C: 426A0022                 clr.w   ($22,A2)
02AF70: 42AA002C                 clr.l   ($2c,A2)
02AF74: 601E                     bra     $2af94
02AF76: 0C6A02800008             cmpi.w  #$280, ($8,A2)
02AF7C: 6E16                     bgt     $2af94
02AF7E: 0C6902800008             cmpi.w  #$280, ($8,A1)
02AF84: 6D0E                     blt     $2af94
02AF86: 357C02800008             move.w  #$280, ($8,A2)
02AF8C: 426A0022                 clr.w   ($22,A2)
02AF90: 42AA002C                 clr.l   ($2c,A2)
02AF94: 4E75                     rts

; ROM DATA 0x00228a..0x00248a exclusive: 256 gesigneerde Q14-cosinuswoorden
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
