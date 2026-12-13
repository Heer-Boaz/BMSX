; Balcontact met apart object413ac8
; C: logic/recovered_contact.c :: powergoal_contact_object_413ac8
; Contract: reconstructed; source SHA256: 42db3d19bcdda2055b1d6e4dfd13c629673bc3de716a995d0efef9a57e3b1859
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02ac0e
; Oorspronkelijke callback- en geluidsgrenzen blijven expliciete events. DIVU-foutadressen blijven zichtbaar waar het callercontract dat toelaat.
; Validation: build/pwrgoal/contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02ac0e
02AC0E: 4A6D0090                 tst.w   ($90,A5)
02AC12: 660000CC                 bne     $2ace0
02AC16: 082D00063AC8             btst    #$6, ($3ac8,A5)
02AC1C: 660000C2                 bne     $2ace0
02AC20: 082D00053AC8             btst    #$5, ($3ac8,A5)
02AC26: 660000B8                 bne     $2ace0
02AC2A: 0C6A00080022             cmpi.w  #$8, ($22,A2)
02AC30: 630000AE                 bls     $2ace0
02AC34: 302A000A                 move.w  ($a,A2), D0
02AC38: 906D3AD2                 sub.w   ($3ad2,A5), D0
02AC3C: 0C400180                 cmpi.w  #$180, D0
02AC40: 6200009E                 bhi     $2ace0
02AC44: 4CAA00030006             movem.w ($6,A2), D0-D1
02AC4A: 906D3ACE                 sub.w   ($3ace,A5), D0
02AC4E: 926D3AD0                 sub.w   ($3ad0,A5), D1
02AC52: 4EBA0FC8                 jsr     ($fc8,PC) ; ($2bc1c)
02AC56: 0C410048                 cmpi.w  #$48, D1
02AC5A: 62000084                 bhi     $2ace0
02AC5E: 3F3C0024                 move.w  #$24, -(A7)
02AC62: 4EB80B8A                 jsr     $b8a.w
02AC66: 544F                     addq.w  #2, A7
02AC68: 6576                     bcs     $2ace0
02AC6A: 4A12                     tst.b   (A2)
02AC6C: 6B5C                     bmi     $2acca
02AC6E: 3B6A00203AEC             move.w  ($20,A2), ($3aec,A5)
02AC74: 3B6A00223AEE             move.w  ($22,A2), ($3aee,A5)
02AC7A: 08120000                 btst    #$0, (A2)
02AC7E: 660A                     bne     $2ac8a
02AC80: 102DE860                 move.b  (-$17a0,A5), D0
02AC84: 02000003                 andi.b  #$3, D0
02AC88: 6708                     beq     $2ac92
02AC8A: 08ED00053AC8             bset    #$5, ($3ac8,A5)
02AC90: 604A                     bra     $2acdc
02AC92: 3F3C006F                 move.w  #$6f, -(A7)
02AC96: 4EB81886                 jsr     $1886.w
02AC9A: 548F                     addq.l  #2, A7
02AC9C: 08ED00063AC8             bset    #$6, ($3ac8,A5)
02ACA2: 7000                     moveq   #$0, D0
02ACA4: 102DE860                 move.b  (-$17a0,A5), D0
02ACA8: 7200                     moveq   #$0, D1
02ACAA: 122DE861                 move.b  (-$179f,A5), D1
02ACAE: 064101C0                 addi.w  #$1c0, D1
02ACB2: 342A0022                 move.w  ($22,A2), D2
02ACB6: E44A                     lsr.w   #2, D2
02ACB8: 0C42000C                 cmpi.w  #$c, D2
02ACBC: 6206                     bhi     $2acc4
02ACBE: 740C                     moveq   #$c, D2
02ACC0: 04410060                 subi.w  #$60, D1
02ACC4: 4EBA04F2                 jsr     ($4f2,PC) ; ($2b1b8)
02ACC8: 6012                     bra     $2acdc
02ACCA: 08ED00063AC8             bset    #$6, ($3ac8,A5)
02ACD0: 3B6A00203AEC             move.w  ($20,A2), ($3aec,A5)
02ACD6: 3B6A00223AEE             move.w  ($22,A2), ($3aee,A5)
02ACDC: 70FF                     moveq   #-$1, D0
02ACDE: 4E75                     rts
02ACE0: 7000                     moveq   #$0, D0
02ACE2: 4E75                     rts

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
