; Actual announcement monitor and twelve-point aim indicator worker
; C: logic/recovered_restart.c :: powergoal_restart_worker_tick
; Contract: coroutine; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00e438, 0x01091a
; e438 yields before testing live announcement162 and exits through b18;3a1c2 conditionally writes UI state and emits original video fill1f8a.1091a loads signed owner-controller WORD into A2 (not an actorpointer);10922 generates12 world points. ADD.B controller,self preserves the highbyte; index<=remaining is signed WORD. Radius grows by4, first clears ready79d only after reaching132 then clamping128, and shrinks with exact SUBQ/BLE overflow. Countdown79a/798 likewise retains original subtraction flags. Task order is measured independently; worker begin/tick do not fabricate announcement completion.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00e438
00E438: 3F3C0001                 move.w  #$1, -(A7)
00E43C: 4EB80974                 jsr     $974.w
00E440: 544F                     addq.w  #2, A7
00E442: 4A6D0162                 tst.w   ($162,A5)
00E446: 66F0                     bne     $e438
00E448: 48780B18                 pea     $b18.w
00E44C: 4EF90003A1C2             jmp     $3a1c2.l

; Code interval begins at 0x01091a
01091A: 347501621B8A006E         movea.w ([$1b8a,A5],$6e), A2
010922: 4A2D079C                 tst.b   ($79c,A5)
010926: 660C                     bne     $10934
010928: 082D00008115             btst    #$0, (-$7eeb,A5)
01092E: 66000084                 bne     $109b4
010932: 6006                     bra     $1093a
010934: 3B6D077A0792             move.w  ($77a,A5), ($792,A5)
01093A: 4CAD00030792             movem.w ($792,A5), D0-D1
010940: 4EB82062                 jsr     $2062.w
010944: 3E00                     move.w  D0, D7
010946: 4847                     swap    D7
010948: 3E01                     move.w  D1, D7
01094A: 7A0B                     moveq   #$b, D5
01094C: 2C2D078E                 move.l  ($78e,A5), D6
010950: DC47                     add.w   D7, D6
010952: 3606                     move.w  D6, D3
010954: 4846                     swap    D6
010956: 4847                     swap    D7
010958: DC47                     add.w   D7, D6
01095A: 3406                     move.w  D6, D2
01095C: 4846                     swap    D6
01095E: 4847                     swap    D7
010960: 4EB84580                 jsr     $4580.w
010964: D080                     add.l   D0, D0
010966: 4EB84716                 jsr     $4716.w
01096A: 700C                     moveq   #$c, D0
01096C: 323C0223                 move.w  #$223, D1
010970: 9005                     sub.b   D5, D0
010972: B06D0798                 cmp.w   ($798,A5), D0
010976: 6F02                     ble     $1097a
010978: 5241                     addq.w  #1, D1
01097A: 7000                     moveq   #$0, D0
01097C: 300A                     move.w  A2, D0
01097E: 6A08                     bpl     $10988
010980: 347501621B8A006E         movea.w ([$1b8a,A5],$6e), A2
010988: D000                     add.b   D0, D0
01098A: D041                     add.w   D1, D0
01098C: 91C8                     suba.l  A0, A0
01098E: 4EB831A0                 jsr     $31a0.w
010992: 51CDFFBC                 dbra    D5, $10950
010996: 4A2D079C                 tst.b   ($79c,A5)
01099A: 6718                     beq     $109b4
01099C: 586D0794                 addq.w  #4, ($794,A5)
0109A0: 0C6D00800794             cmpi.w  #$80, ($794,A5)
0109A6: 6F0A                     ble     $109b2
0109A8: 3B7C00800794             move.w  #$80, ($794,A5)
0109AE: 51ED079D                 sf      ($79d,A5)
0109B2: 6006                     bra     $109ba
0109B4: 596D0794                 subq.w  #4, ($794,A5)
0109B8: 6F30                     ble     $109ea
0109BA: 4A2D079D                 tst.b   ($79d,A5)
0109BE: 661C                     bne     $109dc
0109C0: 4A2D1FEA                 tst.b   ($1fea,A5)
0109C4: 6616                     bne     $109dc
0109C6: 536D079A                 subq.w  #1, ($79a,A5)
0109CA: 6E10                     bgt     $109dc
0109CC: 3B6D0796079A             move.w  ($796,A5), ($79a,A5)
0109D2: 536D0798                 subq.w  #1, ($798,A5)
0109D6: 6E04                     bgt     $109dc
0109D8: 51ED079C                 sf      ($79c,A5)
0109DC: 3F3C0001                 move.w  #$1, -(A7)
0109E0: 4EB80974                 jsr     $974.w
0109E4: 544F                     addq.w  #2, A7
0109E6: 6000FF3A                 bra     $10922
0109EA: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x03a1c2
03A1C2: 082D0003F7B5             btst    #$3, (-$84b,A5)
03A1C8: 672A                     beq     $3a1f4
03A1CA: 4A2D011D                 tst.b   ($11d,A5)
03A1CE: 6A24                     bpl     $3a1f4
03A1D0: 50ED1FE9                 st      ($1fe9,A5)
03A1D4: 51ED1FEA                 sf      ($1fea,A5)
03A1D8: 51ED1FEB                 sf      ($1feb,A5)
03A1DC: 426D1FEC                 clr.w   ($1fec,A5)
03A1E0: 41F90062A200             lea     $62a200.l, A0
03A1E6: D0ED810C                 adda.w  (-$7ef4,A5), A0
03A1EA: 223C000001C0             move.l  #$1c0, D1
03A1F0: 4EF81F8A                 jmp     $1f8a.w
03A1F4: 4E75                     rts

; ROM DATA 0x00228a..0x00248a exclusive: Original Q14 cosine for successive world indicator positions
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
