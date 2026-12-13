; Vier staande luchtbalacties: opvang, trap/pass en herstel
; C: logic/recovered_aerial.c :: powergoal_aerial_tick
; Contract: coroutine; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x03225e, 0x032266, 0x03226e, 0x032276
; Variantbyte actor+8a kiest de originele zijde en schot/pass. RAM+58/+5a bewaart teller en pose. Body179d0 en grondschaduw177fa zijn afzonderlijke events, gevolgd door oorspronkelijke yield974. Voltooide RTS323f4 vraagt hervatten van de bewaarde caller: buitenste AI-selector reset keuzes; aanvallende caller heeft de afzonderlijke input/c2-staart. De echte attractcapture keert terug14bfe. Geen universele reset.
; Validation: build/pwrgoal/aerial/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x03225e
03225E: 157C0000008A             move.b  #$0, ($8a,A2)
032264: 6016                     bra     $3227c
032266: 157C0001008A             move.b  #$1, ($8a,A2)
03226C: 600E                     bra     $3227c
03226E: 157C0002008A             move.b  #$2, ($8a,A2)
032274: 6006                     bra     $3227c
032276: 157C0003008A             move.b  #$3, ($8a,A2)
03227C: 3B7C00110836             move.w  #$11, ($836,A5)
032282: 08D20005                 bset    #$5, (A2)
032286: 426A0088                 clr.w   ($88,A2)
03228A: 426A0004                 clr.w   ($4,A2)
03228E: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
032294: 357C000E0058             move.w  #$e, ($58,A2)
03229A: 357C0000005A             move.w  #$0, ($5a,A2)
0322A0: 302A0070                 move.w  ($70,A2), D0
0322A4: 4A2D3B48                 tst.b   ($3b48,A5)
0322A8: 6B1A                     bmi     $322c4
0322AA: 536A0058                 subq.w  #1, ($58,A2)
0322AE: 6B14                     bmi     $322c4
0322B0: 4EBA019C                 jsr     ($19c,PC) ; ($3244e)
0322B4: 4EBA0160                 jsr     ($160,PC) ; ($32416)
0322B8: 3F3C0001                 move.w  #$1, -(A7)
0322BC: 4EB80974                 jsr     $974.w
0322C0: 544F                     addq.w  #2, A7
0322C2: 60E0                     bra     $322a4
0322C4: 357C00030058             move.w  #$3, ($58,A2)
0322CA: 357C0001005A             move.w  #$1, ($5a,A2)
0322D0: 536A0058                 subq.w  #1, ($58,A2)
0322D4: 6B4A                     bmi     $32320
0322D6: 4EBA0176                 jsr     ($176,PC) ; ($3244e)
0322DA: 082A00060001             btst    #$6, ($1,A2)
0322E0: 6732                     beq     $32314
0322E2: 7040                     moveq   #$40, D0
0322E4: 082A0001008A             btst    #$1, ($8a,A2)
0322EA: 6704                     beq     $322f0
0322EC: 303C00C0                 move.w  #$c0, D0
0322F0: D02A005F                 add.b   ($5f,A2), D0
0322F4: 06000010                 addi.b  #$10, D0
0322F8: EA08                     lsr.b   #5, D0
0322FA: 4CBB0003052000F8         movem.w ($f8,PC,D0.w*4), D0-D1
032302: D06A0006                 add.w   ($6,A2), D0
032306: D26A0008                 add.w   ($8,A2), D1
03230A: 343C00C0                 move.w  #$c0, D2
03230E: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)
032314: 3F3C0001                 move.w  #$1, -(A7)
032318: 4EB80974                 jsr     $974.w
03231C: 544F                     addq.w  #2, A7
03231E: 60B0                     bra     $322d0
032320: 357C00020058             move.w  #$2, ($58,A2)
032326: 082A00060001             btst    #$6, ($1,A2)
03232C: 67000052                 beq     $32380
032330: 082A0000008A             btst    #$0, ($8a,A2)
032336: 662A                     bne     $32362
032338: 302A005C                 move.w  ($5c,A2), D0
03233C: 4EB9000303BA             jsr     $303ba.l
032342: 082A00040029             btst    #$4, ($29,A2)
032348: 670A                     beq     $32354
03234A: 7240                     moveq   #$40, D1
03234C: 243C00010000             move.l  #$10000, D2
032352: 6008                     bra     $3235c
032354: 7242                     moveq   #$42, D1
032356: 243C001C0000             move.l  #$1c0000, D2
03235C: 4EBA0C34                 jsr     ($c34,PC) ; ($32f92)
032360: 601E                     bra     $32380
032362: 302A005C                 move.w  ($5c,A2), D0
032366: 082A00050029             btst    #$5, ($29,A2)
03236C: 6708                     beq     $32376
03236E: 323C0580                 move.w  #$580, D1
032372: 7422                     moveq   #$22, D2
032374: 6006                     bra     $3237c
032376: 323C0980                 move.w  #$980, D1
03237A: 742A                     moveq   #$2a, D2
03237C: 4EBA0BC4                 jsr     ($bc4,PC) ; ($32f42)
032380: 536A0058                 subq.w  #1, ($58,A2)
032384: 6B10                     bmi     $32396
032386: 4EBA00C6                 jsr     ($c6,PC) ; ($3244e)
03238A: 3F3C0001                 move.w  #$1, -(A7)
03238E: 4EB80974                 jsr     $974.w
032392: 544F                     addq.w  #2, A7
032394: 60EA                     bra     $32380
032396: 357C0002005A             move.w  #$2, ($5a,A2)
03239C: 357C00070058             move.w  #$7, ($58,A2)
0323A2: 536A0058                 subq.w  #1, ($58,A2)
0323A6: 6A12                     bpl     $323ba
0323A8: 526A005A                 addq.w  #1, ($5a,A2)
0323AC: 0C6A0005005A             cmpi.w  #$5, ($5a,A2)
0323B2: 641A                     bcc     $323ce
0323B4: 357C00040058             move.w  #$4, ($58,A2)
0323BA: 4EBA007A                 jsr     ($7a,PC) ; ($32436)
0323BE: 4EBA008E                 jsr     ($8e,PC) ; ($3244e)
0323C2: 3F3C0001                 move.w  #$1, -(A7)
0323C6: 4EB80974                 jsr     $974.w
0323CA: 544F                     addq.w  #2, A7
0323CC: 60D4                     bra     $323a2
0323CE: 357C0005005A             move.w  #$5, ($5a,A2)
0323D4: 357C000C0058             move.w  #$c, ($58,A2)
0323DA: 08920005                 bclr    #$5, (A2)
0323DE: 536A0058                 subq.w  #1, ($58,A2)
0323E2: 6B10                     bmi     $323f4
0323E4: 4EBA0068                 jsr     ($68,PC) ; ($3244e)
0323E8: 3F3C0001                 move.w  #$1, -(A7)
0323EC: 4EB80974                 jsr     $974.w
0323F0: 544F                     addq.w  #2, A7
0323F2: 60EA                     bra     $323de
0323F4: 4E75                     rts

; Code interval begins at 0x032436
032436: 302A005E                 move.w  ($5e,A2), D0
03243A: 720A                     moveq   #$a, D1
03243C: 35410004                 move.w  D1, ($4,A2)
032440: 4EB82062                 jsr     $2062.w
032444: D16A0006                 add.w   D0, ($6,A2)
032448: D36A0008                 add.w   D1, ($8,A2)
03244C: 4E75                     rts
03244E: 3A2A005A                 move.w  ($5a,A2), D5
032452: E74D                     lsl.w   #3, D5
032454: 47FA001C                 lea     ($1c,PC) ; ($32472), A3
032458: 082A0001008A             btst    #$1, ($8a,A2)
03245E: 6604                     bne     $32464
032460: 47FA0018                 lea     ($18,PC) ; ($3247a), A3
032464: 4EB9000179D0             jsr     $179d0.l
03246A: 7A00                     moveq   #$0, D5
03246C: 4EF9000177FA             jmp     $177fa.l

; ROM DATA 0x0323f6..0x032416 exclusive: Acht oorspronkelijke X/Y-offsetparen voor vasthouden tijdens de actie
; SHA256 5d31c9369d77beaf6d2b348dc85e31be2bb1dc5177bdbf11db1d7bbb1e347d91
0323F6: 00800000005A005A00000080FFA6005A dc.w $0080, $0000, $005A, $005A, $0000, $0080, $FFA6, $005A
032406: FF800000FFA6FFA60000FF80005AFFA6 dc.w $FF80, $0000, $FFA6, $FFA6, $0000, $FF80, $005A, $FFA6

; ROM DATA 0x032472..0x03247a exclusive: Vier LOD-bases voor variantbit1 gezet; zes poses met acht richtingen
; SHA256 8a65082b5c032668b8642afd715718599a4bbae3484612c63248826af8fd0f51
032472: 085A109C109C174A                 dc.w $085A, $109C, $109C, $174A

; ROM DATA 0x03247a..0x032482 exclusive: Vier LOD-bases voor variantbit1 gewist; zes poses met acht richtingen
; SHA256 f3144a25baaa276a27f5b4ba7817639aad328c0079138b3f5c8582aff9ff6ee4
03247A: 088A10CC10CC1784                 dc.w $088A, $10CC, $10CC, $1784

; ROM DATA 0x00228a..0x00248a exclusive: Oorspronkelijke Q14-cosinuswoorden voor herstelverplaatsing2062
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
