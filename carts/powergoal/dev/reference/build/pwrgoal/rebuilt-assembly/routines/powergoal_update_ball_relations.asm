; Actuele/voorspelde balgeometrie voor alle22 actors
; C: logic/recovered_field.c :: powergoal_update_ball_relations
; Contract: reconstructed; source SHA256: 0c2264d6eb69f28b345f1f25a6ab423324a9de81a3883c196dca63d38fcf9b41
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02b924
; 
; Validation: build/pwrgoal/field/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02b924
02B924: 49ED39C8                 lea     ($39c8,A5), A4
02B928: 4EBA0006                 jsr     ($6,PC) ; ($2b930)
02B92C: 49ED3A48                 lea     ($3a48,A5), A4
02B930: 2B7C7FFF7FFF1B94         move.l  #$7fff7fff, ($1b94,A5)
02B938: 2B7C7FFF7FFF1B98         move.l  #$7fff7fff, ($1b98,A5)
02B940: 266C004C                 movea.l ($4c,A4), A3
02B944: 7E0A                     moveq   #$a, D7
02B946: 4CAA00600006             movem.w ($6,A2), D5-D6
02B94C: 082B00000001             btst    #$0, ($1,A3)
02B952: 670000F4                 beq     $2ba48
02B956: 3005                     move.w  D5, D0
02B958: 3206                     move.w  D6, D1
02B95A: 906B0006                 sub.w   ($6,A3), D0
02B95E: 926B0008                 sub.w   ($8,A3), D1
02B962: 4EBA02B8                 jsr     ($2b8,PC) ; ($2bc1c)
02B966: 37400070                 move.w  D0, ($70,A3)
02B96A: 37410072                 move.w  D1, ($72,A3)
02B96E: 4A13                     tst.b   (A3)
02B970: 6B0000D6                 bmi     $2ba48
02B974: 082B00060001             btst    #$6, ($1,A3)
02B97A: 660000CC                 bne     $2ba48
02B97E: 082B00050001             btst    #$5, ($1,A3)
02B984: 660000C2                 bne     $2ba48
02B988: 08120004                 btst    #$4, (A2)
02B98C: 6606                     bne     $2b994
02B98E: 08120005                 btst    #$5, (A2)
02B992: 6708                     beq     $2b99c
02B994: B7ED1B8A                 cmpa.l  ($1b8a,A5), A3
02B998: 670000AE                 beq     $2ba48
02B99C: 3801                     move.w  D1, D4
02B99E: B86D1B94                 cmp.w   ($1b94,A5), D4
02B9A2: 642E                     bcc     $2b9d2
02B9A4: 3004                     move.w  D4, D0
02B9A6: 4CAD000E1B94             movem.w ($1b94,A5), D1-D3
02B9AC: 48AD000F1B94             movem.w D0-D3, ($1b94,A5)
02B9B2: 302B0024                 move.w  ($24,A3), D0
02B9B6: 4CAC000E001C             movem.w ($1c,A4), D1-D3
02B9BC: 48AC000F001C             movem.w D0-D3, ($1c,A4)
02B9C2: 200B                     move.l  A3, D0
02B9C4: 4CEC000E002C             movem.l ($2c,A4), D1-D3
02B9CA: 48EC000F002C             movem.l D0-D3, ($2c,A4)
02B9D0: 6076                     bra     $2ba48
02B9D2: B86D1B96                 cmp.w   ($1b96,A5), D4
02B9D6: 642E                     bcc     $2ba06
02B9D8: 3004                     move.w  D4, D0
02B9DA: 4CAD00061B96             movem.w ($1b96,A5), D1-D2
02B9E0: 48AD00071B96             movem.w D0-D2, ($1b96,A5)
02B9E6: 302B0024                 move.w  ($24,A3), D0
02B9EA: 4CAC0006001E             movem.w ($1e,A4), D1-D2
02B9F0: 48AC0007001E             movem.w D0-D2, ($1e,A4)
02B9F6: 200B                     move.l  A3, D0
02B9F8: 4CEC00060030             movem.l ($30,A4), D1-D2
02B9FE: 48EC00070030             movem.l D0-D2, ($30,A4)
02BA04: 6042                     bra     $2ba48
02BA06: B86D1B98                 cmp.w   ($1b98,A5), D4
02BA0A: 6428                     bcc     $2ba34
02BA0C: 3004                     move.w  D4, D0
02BA0E: 322D1B98                 move.w  ($1b98,A5), D1
02BA12: 48AD00031B98             movem.w D0-D1, ($1b98,A5)
02BA18: 302B0024                 move.w  ($24,A3), D0
02BA1C: 322C0020                 move.w  ($20,A4), D1
02BA20: 48AC00030020             movem.w D0-D1, ($20,A4)
02BA26: 200B                     move.l  A3, D0
02BA28: 222C0034                 move.l  ($34,A4), D1
02BA2C: 48EC00030034             movem.l D0-D1, ($34,A4)
02BA32: 6014                     bra     $2ba48
02BA34: B86D1B9A                 cmp.w   ($1b9a,A5), D4
02BA38: 640E                     bcc     $2ba48
02BA3A: 3B441B9A                 move.w  D4, ($1b9a,A5)
02BA3E: 396B00240022             move.w  ($24,A3), ($22,A4)
02BA44: 294B0038                 move.l  A3, ($38,A4)
02BA48: 47EB0100                 lea     ($100,A3), A3
02BA4C: 51CFFEFE                 dbra    D7, $2b94c
02BA50: 2B7C7FFF7FFF1B94         move.l  #$7fff7fff, ($1b94,A5)
02BA58: 2B7C7FFF7FFF1B98         move.l  #$7fff7fff, ($1b98,A5)
02BA60: 266C004C                 movea.l ($4c,A4), A3
02BA64: 7E0A                     moveq   #$a, D7
02BA66: 4A6D1B88                 tst.w   ($1b88,A5)
02BA6A: 6A1C                     bpl     $2ba88
02BA6C: 4CAA00600070             movem.w ($70,A2), D5-D6
02BA72: 4A12                     tst.b   (A2)
02BA74: 6A10                     bpl     $2ba86
02BA76: 4A6A0022                 tst.w   ($22,A2)
02BA7A: 660A                     bne     $2ba86
02BA7C: 206D1B8A                 movea.l ($1b8a,A5), A0
02BA80: 4CA800600006             movem.w ($6,A0), D5-D6
02BA86: 6024                     bra     $2baac
02BA88: 4CAD00601B84             movem.w ($1b84,A5), D5-D6
02BA8E: 0C6A00100022             cmpi.w  #$10, ($22,A2)
02BA94: 6316                     bls     $2baac
02BA96: 4A2A0082                 tst.b   ($82,A2)
02BA9A: 6610                     bne     $2baac
02BA9C: 302A0020                 move.w  ($20,A2), D0
02BAA0: 323C0100                 move.w  #$100, D1
02BAA4: 4EB82062                 jsr     $2062.w
02BAA8: 9A40                     sub.w   D0, D5
02BAAA: 9C41                     sub.w   D1, D6
02BAAC: 0C451C20                 cmpi.w  #$1c20, D5
02BAB0: 6F04                     ble     $2bab6
02BAB2: 3A3C1C20                 move.w  #$1c20, D5
02BAB6: 0C45E3E0                 cmpi.w  #-$1c20, D5
02BABA: 6C04                     bge     $2bac0
02BABC: 3A3CE3E0                 move.w  #$e3e0, D5
02BAC0: 0C460260                 cmpi.w  #$260, D6
02BAC4: 6C04                     bge     $2baca
02BAC6: 3C3C0260                 move.w  #$260, D6
02BACA: 0C461DA0                 cmpi.w  #$1da0, D6
02BACE: 6F04                     ble     $2bad4
02BAD0: 3C3C1DA0                 move.w  #$1da0, D6
02BAD4: 08AB00020001             bclr    #$2, ($1,A3)
02BADA: 082B00000001             btst    #$0, ($1,A3)
02BAE0: 670000F4                 beq     $2bbd6
02BAE4: 3005                     move.w  D5, D0
02BAE6: 3206                     move.w  D6, D1
02BAE8: 906B0006                 sub.w   ($6,A3), D0
02BAEC: 926B0008                 sub.w   ($8,A3), D1
02BAF0: 4EBA012A                 jsr     ($12a,PC) ; ($2bc1c)
02BAF4: 37400074                 move.w  D0, ($74,A3)
02BAF8: 37410076                 move.w  D1, ($76,A3)
02BAFC: 4A13                     tst.b   (A3)
02BAFE: 6B0000D6                 bmi     $2bbd6
02BB02: 082B00060001             btst    #$6, ($1,A3)
02BB08: 660000CC                 bne     $2bbd6
02BB0C: 082B00050001             btst    #$5, ($1,A3)
02BB12: 660000C2                 bne     $2bbd6
02BB16: 08120004                 btst    #$4, (A2)
02BB1A: 6606                     bne     $2bb22
02BB1C: 08120005                 btst    #$5, (A2)
02BB20: 6708                     beq     $2bb2a
02BB22: B7ED1B8A                 cmpa.l  ($1b8a,A5), A3
02BB26: 670000AE                 beq     $2bbd6
02BB2A: 3801                     move.w  D1, D4
02BB2C: B86D1B94                 cmp.w   ($1b94,A5), D4
02BB30: 642E                     bcc     $2bb60
02BB32: 3004                     move.w  D4, D0
02BB34: 4CAD000E1B94             movem.w ($1b94,A5), D1-D3
02BB3A: 48AD000F1B94             movem.w D0-D3, ($1b94,A5)
02BB40: 302B0024                 move.w  ($24,A3), D0
02BB44: 4CAC000E0024             movem.w ($24,A4), D1-D3
02BB4A: 48AC000F0024             movem.w D0-D3, ($24,A4)
02BB50: 200B                     move.l  A3, D0
02BB52: 4CEC000E003C             movem.l ($3c,A4), D1-D3
02BB58: 48EC000F003C             movem.l D0-D3, ($3c,A4)
02BB5E: 6076                     bra     $2bbd6
02BB60: B86D1B96                 cmp.w   ($1b96,A5), D4
02BB64: 642E                     bcc     $2bb94
02BB66: 3004                     move.w  D4, D0
02BB68: 4CAD00061B96             movem.w ($1b96,A5), D1-D2
02BB6E: 48AD00071B96             movem.w D0-D2, ($1b96,A5)
02BB74: 302B0024                 move.w  ($24,A3), D0
02BB78: 4CAC00060026             movem.w ($26,A4), D1-D2
02BB7E: 48AC00070026             movem.w D0-D2, ($26,A4)
02BB84: 200B                     move.l  A3, D0
02BB86: 4CEC00060040             movem.l ($40,A4), D1-D2
02BB8C: 48EC00070040             movem.l D0-D2, ($40,A4)
02BB92: 6042                     bra     $2bbd6
02BB94: B86D1B98                 cmp.w   ($1b98,A5), D4
02BB98: 6428                     bcc     $2bbc2
02BB9A: 3004                     move.w  D4, D0
02BB9C: 322D1B98                 move.w  ($1b98,A5), D1
02BBA0: 48AD00031B98             movem.w D0-D1, ($1b98,A5)
02BBA6: 302B0024                 move.w  ($24,A3), D0
02BBAA: 322C0028                 move.w  ($28,A4), D1
02BBAE: 48AC00030028             movem.w D0-D1, ($28,A4)
02BBB4: 200B                     move.l  A3, D0
02BBB6: 222C0044                 move.l  ($44,A4), D1
02BBBA: 48EC00030044             movem.l D0-D1, ($44,A4)
02BBC0: 6014                     bra     $2bbd6
02BBC2: B86D1B9A                 cmp.w   ($1b9a,A5), D4
02BBC6: 640E                     bcc     $2bbd6
02BBC8: 3B441B9A                 move.w  D4, ($1b9a,A5)
02BBCC: 396B0024002A             move.w  ($24,A3), ($2a,A4)
02BBD2: 294B0048                 move.l  A3, ($48,A4)
02BBD6: 47EB0100                 lea     ($100,A3), A3
02BBDA: 51CFFEF8                 dbra    D7, $2bad4
02BBDE: 4A12                     tst.b   (A2)
02BBE0: 6B1E                     bmi     $2bc00
02BBE2: 266C003C                 movea.l ($3c,A4), A3
02BBE6: 322B0076                 move.w  ($76,A3), D1
02BBEA: 4A6D1B88                 tst.w   ($1b88,A5)
02BBEE: 6B04                     bmi     $2bbf4
02BBF0: 322B0072                 move.w  ($72,A3), D1
02BBF4: 0C410300                 cmpi.w  #$300, D1
02BBF8: 6206                     bhi     $2bc00
02BBFA: 08EB00020001             bset    #$2, ($1,A3)
02BC00: 4E75                     rts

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

; ROM DATA 0x00208a..0x00228a exclusive: 256 gesigneerde Q15-cosinuswoorden
; SHA256 ac630ad052034c1dec1385f6f7aefd1aef91de1c7924cd7dbb0cc971de82b1b9
00208A: 7FFF7FF57FD77FA67F617F087E9C7E1C dc.w $7FFF, $7FF5, $7FD7, $7FA6, $7F61, $7F08, $7E9C, $7E1C
00209A: 7D897CE27C297B5C7A7C79897883776B dc.w $7D89, $7CE2, $7C29, $7B5C, $7A7C, $7989, $7883, $776B
0020AA: 7640750373B5725470E16F5E6DC96C23 dc.w $7640, $7503, $73B5, $7254, $70E1, $6F5E, $6DC9, $6C23
0020BA: 6A6C68A566CE64E762F160EB5ED65CB3 dc.w $6A6C, $68A5, $66CE, $64E7, $62F1, $60EB, $5ED6, $5CB3
0020CA: 5A81584255F4539A51334EBF4C3F49B3 dc.w $5A81, $5842, $55F4, $539A, $5133, $4EBF, $4C3F, $49B3
0020DA: 471C447A41CD3F163C56398C36B933DE dc.w $471C, $447A, $41CD, $3F16, $3C56, $398C, $36B9, $33DE
0020EA: 30FB2E102B1E2826252722231F191C0B dc.w $30FB, $2E10, $2B1E, $2826, $2527, $2223, $1F19, $1C0B
0020FA: 18F815E112C70FAB0C8B096A06470324 dc.w $18F8, $15E1, $12C7, $0FAB, $0C8B, $096A, $0647, $0324
00210A: 0000FCDCF9B9F696F375F055ED39EA1F dc.w $0000, $FCDC, $F9B9, $F696, $F375, $F055, $ED39, $EA1F
00211A: E708E3F5E0E7DDDDDAD9D7DAD4E2D1F0 dc.w $E708, $E3F5, $E0E7, $DDDD, $DAD9, $D7DA, $D4E2, $D1F0
00212A: CF05CC22C947C674C3AAC0EABE33BB86 dc.w $CF05, $CC22, $C947, $C674, $C3AA, $C0EA, $BE33, $BB86
00213A: B8E4B64DB3C1B141AECDAC66AA0CA7BE dc.w $B8E4, $B64D, $B3C1, $B141, $AECD, $AC66, $AA0C, $A7BE
00214A: A57FA34DA12A9F159D0F9B199932975B dc.w $A57F, $A34D, $A12A, $9F15, $9D0F, $9B19, $9932, $975B
00215A: 959493DD923790A28F1F8DAC8C4B8AFD dc.w $9594, $93DD, $9237, $90A2, $8F1F, $8DAC, $8C4B, $8AFD
00216A: 89C08895877D8677858484A483D7831E dc.w $89C0, $8895, $877D, $8677, $8584, $84A4, $83D7, $831E
00217A: 827781E4816480F8809F805A8029800B dc.w $8277, $81E4, $8164, $80F8, $809F, $805A, $8029, $800B
00218A: 8001800B8029805A809F80F8816481E4 dc.w $8001, $800B, $8029, $805A, $809F, $80F8, $8164, $81E4
00219A: 8277831E83D784A485848677877D8895 dc.w $8277, $831E, $83D7, $84A4, $8584, $8677, $877D, $8895
0021AA: 89C08AFD8C4B8DAC8F1F90A2923793DD dc.w $89C0, $8AFD, $8C4B, $8DAC, $8F1F, $90A2, $9237, $93DD
0021BA: 9594975B99329B199D0F9F15A12AA34D dc.w $9594, $975B, $9932, $9B19, $9D0F, $9F15, $A12A, $A34D
0021CA: A57FA7BEAA0CAC66AECDB141B3C1B64D dc.w $A57F, $A7BE, $AA0C, $AC66, $AECD, $B141, $B3C1, $B64D
0021DA: B8E4BB86BE33C0EAC3AAC674C947CC22 dc.w $B8E4, $BB86, $BE33, $C0EA, $C3AA, $C674, $C947, $CC22
0021EA: CF05D1F0D4E2D7DADAD9DDDDE0E7E3F5 dc.w $CF05, $D1F0, $D4E2, $D7DA, $DAD9, $DDDD, $E0E7, $E3F5
0021FA: E708EA1FED39F055F375F696F9B9FCDC dc.w $E708, $EA1F, $ED39, $F055, $F375, $F696, $F9B9, $FCDC
00220A: 000003240647096A0C8B0FAB12C715E1 dc.w $0000, $0324, $0647, $096A, $0C8B, $0FAB, $12C7, $15E1
00221A: 18F81C0B1F192223252728262B1E2E10 dc.w $18F8, $1C0B, $1F19, $2223, $2527, $2826, $2B1E, $2E10
00222A: 30FB33DE36B9398C3C563F1641CD447A dc.w $30FB, $33DE, $36B9, $398C, $3C56, $3F16, $41CD, $447A
00223A: 471C49B34C3F4EBF5133539A55F45842 dc.w $471C, $49B3, $4C3F, $4EBF, $5133, $539A, $55F4, $5842
00224A: 5A815CB35ED660EB62F164E766CE68A5 dc.w $5A81, $5CB3, $5ED6, $60EB, $62F1, $64E7, $66CE, $68A5
00225A: 6A6C6C236DC96F5E70E1725473B57503 dc.w $6A6C, $6C23, $6DC9, $6F5E, $70E1, $7254, $73B5, $7503
00226A: 7640776B788379897A7C7B5C7C297CE2 dc.w $7640, $776B, $7883, $7989, $7A7C, $7B5C, $7C29, $7CE2
00227A: 7D897E1C7E9C7F087F617FA67FD77FF5 dc.w $7D89, $7E1C, $7E9C, $7F08, $7F61, $7FA6, $7FD7, $7FF5

; ROM DATA 0x02bcc2..0x02bec3 exclusive: 513 bytes van de originele octant-/hoeklookup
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
