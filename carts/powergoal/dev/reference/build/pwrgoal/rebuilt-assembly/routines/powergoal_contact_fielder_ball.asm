; Balcontact met beide tien-spelerpools
; C: logic/recovered_contact.c :: powergoal_contact_fielder_ball
; Contract: reconstructed; source SHA256: 42db3d19bcdda2055b1d6e4dfd13c629673bc3de716a995d0efef9a57e3b1859
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02aa74
; Oorspronkelijke callback- en geluidsgrenzen blijven expliciete events. DIVU-foutadressen blijven zichtbaar waar het callercontract dat toelaat.
; Validation: build/pwrgoal/contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02aa74
02AA74: 4A6D0090                 tst.w   ($90,A5)
02AA78: 66000190                 bne     $2ac0a
02AA7C: 4A12                     tst.b   (A2)
02AA7E: 6B00018A                 bmi     $2ac0a
02AA82: 0C6A0008003C             cmpi.w  #$8, ($3c,A2)
02AA88: 65000180                 bcs     $2ac0a
02AA8C: 41ED23C8                 lea     ($23c8,A5), A0
02AA90: 4EBA000A                 jsr     ($a,PC) ; ($2aa9c)
02AA94: 6702                     beq     $2aa98
02AA96: 4E75                     rts
02AA98: 41ED2EC8                 lea     ($2ec8,A5), A0
02AA9C: 7409                     moveq   #$9, D2
02AA9E: 1612                     move.b  (A2), D3
02AAA0: 382A000A                 move.w  ($a,A2), D4
02AAA4: 3A2A0022                 move.w  ($22,A2), D5
02AAA8: 3010                     move.w  (A0), D0
02AAAA: 0240A041                 andi.w  #$a041, D0
02AAAE: 0C400001                 cmpi.w  #$1, D0
02AAB2: 6600014E                 bne     $2ac02
02AAB6: 3004                     move.w  D4, D0
02AAB8: 9068000A                 sub.w   ($a,A0), D0
02AABC: 0C4001C0                 cmpi.w  #$1c0, D0
02AAC0: 62000140                 bhi     $2ac02
02AAC4: 08030000                 btst    #$0, D3
02AAC8: 6706                     beq     $2aad0
02AACA: 303C0180                 move.w  #$180, D0
02AACE: 6024                     bra     $2aaf4
02AAD0: 08030006                 btst    #$6, D3
02AAD4: 56C0                     sne     D0
02AAD6: 08100000                 btst    #$0, (A0)
02AADA: 56C1                     sne     D1
02AADC: B101                     eor.b   D0, D1
02AADE: 6706                     beq     $2aae6
02AAE0: 303C0080                 move.w  #$80, D0
02AAE4: 600E                     bra     $2aaf4
02AAE6: 303C00A0                 move.w  #$a0, D0
02AAEA: 0C450028                 cmpi.w  #$28, D5
02AAEE: 6304                     bls     $2aaf4
02AAF0: 303C00B0                 move.w  #$b0, D0
02AAF4: B0680072                 cmp.w   ($72,A0), D0
02AAF8: 65000108                 bcs     $2ac02
02AAFC: 0C450010                 cmpi.w  #$10, D5
02AB00: 620A                     bhi     $2ab0c
02AB02: 3568005E0020             move.w  ($5e,A0), ($20,A2)
02AB08: 600000B8                 bra     $2abc2
02AB0C: 08120000                 btst    #$0, (A2)
02AB10: 660000C6                 bne     $2abd8
02AB14: 4A01                     tst.b   D1
02AB16: 6700007E                 beq     $2ab96
02AB1A: 302A003E                 move.w  ($3e,A2), D0
02AB1E: 6B76                     bmi     $2ab96
02AB20: 322DE860                 move.w  (-$17a0,A5), D1
02AB24: 0241000F                 andi.w  #$f, D1
02AB28: D2280047                 add.b   ($47,A0), D1
02AB2C: B240                     cmp.w   D0, D1
02AB2E: 6466                     bcc     $2ab96
02AB30: 0C450022                 cmpi.w  #$22, D5
02AB34: 6360                     bls     $2ab96
02AB36: 082D0000E860             btst    #$0, (-$17a0,A5)
02AB3C: 6658                     bne     $2ab96
02AB3E: 08E80002003D             bset    #$2, ($3d,A0)
02AB44: 302A0020                 move.w  ($20,A2), D0
02AB48: 06000080                 addi.b  #-$80, D0
02AB4C: 3140005E                 move.w  D0, ($5e,A0)
02AB50: 3F280022                 move.w  ($22,A0), -(A7)
02AB54: 4EB80B8A                 jsr     $b8a.w
02AB58: 544F                     addq.w  #2, A7
02AB5A: 3F3C006F                 move.w  #$6f, -(A7)
02AB5E: 4EB81886                 jsr     $1886.w
02AB62: 548F                     addq.l  #2, A7
02AB64: 2B481B8E                 move.l  A0, ($1b8e,A5)
02AB68: 7000                     moveq   #$0, D0
02AB6A: 102DE860                 move.b  (-$17a0,A5), D0
02AB6E: 7200                     moveq   #$0, D1
02AB70: 122DE861                 move.b  (-$179f,A5), D1
02AB74: 064101A0                 addi.w  #$1a0, D1
02AB78: 3405                     move.w  D5, D2
02AB7A: E44A                     lsr.w   #2, D2
02AB7C: 0C42000C                 cmpi.w  #$c, D2
02AB80: 6206                     bhi     $2ab88
02AB82: 740C                     moveq   #$c, D2
02AB84: 04410060                 subi.w  #$60, D1
02AB88: 4EBA062E                 jsr     ($62e,PC) ; ($2b1b8)
02AB8C: 3B7C00080836             move.w  #$8, ($836,A5)
02AB92: 70FF                     moveq   #-$1, D0
02AB94: 4E75                     rts
02AB96: 08E80001003D             bset    #$1, ($3d,A0)
02AB9C: 4A6D1B88                 tst.w   ($1b88,A5)
02ABA0: 6A06                     bpl     $2aba8
02ABA2: 0C450024                 cmpi.w  #$24, D5
02ABA6: 6310                     bls     $2abb8
02ABA8: 302A0020                 move.w  ($20,A2), D0
02ABAC: 06000080                 addi.b  #-$80, D0
02ABB0: 3140005E                 move.w  D0, ($5e,A0)
02ABB4: 3140005C                 move.w  D0, ($5c,A0)
02ABB8: 3F280022                 move.w  ($22,A0), -(A7)
02ABBC: 4EB80B8A                 jsr     $b8a.w
02ABC0: 544F                     addq.w  #2, A7
02ABC2: 224A                     movea.l A2, A1
02ABC4: 2448                     movea.l A0, A2
02ABC6: 4EBA0662                 jsr     ($662,PC) ; ($2b22a)
02ABCA: 2449                     movea.l A1, A2
02ABCC: 426A0022                 clr.w   ($22,A2)
02ABD0: 42AA002C                 clr.l   ($2c,A2)
02ABD4: 70FF                     moveq   #-$1, D0
02ABD6: 4E75                     rts
02ABD8: 4A01                     tst.b   D1
02ABDA: 672E                     beq     $2ac0a
02ABDC: 08E80002003D             bset    #$2, ($3d,A0)
02ABE2: 302A0020                 move.w  ($20,A2), D0
02ABE6: 06000080                 addi.b  #-$80, D0
02ABEA: 3140005E                 move.w  D0, ($5e,A0)
02ABEE: 3F280022                 move.w  ($22,A0), -(A7)
02ABF2: 4EB80B8A                 jsr     $b8a.w
02ABF6: 544F                     addq.w  #2, A7
02ABF8: 3F3C006F                 move.w  #$6f, -(A7)
02ABFC: 4EB81886                 jsr     $1886.w
02AC00: 548F                     addq.l  #2, A7
02AC02: 41E80100                 lea     ($100,A0), A0
02AC06: 51CAFEA0                 dbra    D2, $2aaa8
02AC0A: 7000                     moveq   #$0, D0
02AC0C: 4E75                     rts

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
