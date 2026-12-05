; Backward fall, lying wait and get-up to the original reset jump
; C: logic/recovered_player_reaction.c :: powergoal_player_reaction_tick
; Contract: coroutine; source SHA256: 1d0f91ca7d98a8955506e6dab7871aeb96638ca84a1bc460a4777e02e5ec6678
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x016b66, 0x016c16
; Original16b66 reverses facing with ADDI.B, conditionally releases ball2b288, and retains live D4 height over33 yields. The16c16 tail waits actor+46 byte+1 updates, or121 for global0090=3, then35 get-up updates. Body179c4 uses post-moveXYZ plus ground shadow177fa. Lying17a3a uses ground projection/4716; get-up17368 uses pre-moveXY. End clears actor+3c and high flag bits7/6, then tail-JMP14ba8 before reset. This does not RTS through the dispatcher stacked return16948.
; Validation: build/pwrgoal/player-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x016b66
016B66: 357C00020088             move.w  #$2, ($88,A2)
016B6C: 302A005E                 move.w  ($5e,A2), D0
016B70: 06000080                 addi.b  #-$80, D0
016B74: 3540005C                 move.w  D0, ($5c,A2)
016B78: 08D20007                 bset    #$7, (A2)
016B7C: 4EB90002B288             jsr     $2b288.l
016B82: 7801                     moveq   #$1, D4
016B84: 357C0020009A             move.w  #$20, ($9a,A2)
016B8A: 426A0058                 clr.w   ($58,A2)
016B8E: 43FA00E8                 lea     ($e8,PC) ; ($16c78), A1
016B92: 47FAFFCA                 lea     (-$36,PC) ; ($16b5e), A3
016B96: 49FA00D2                 lea     ($d2,PC) ; ($16c6a), A4
016B9A: 3C1C                     move.w  (A4)+, D6
016B9C: 4A6A0058                 tst.w   ($58,A2)
016BA0: 671C                     beq     $16bbe
016BA2: 4A44                     tst.w   D4
016BA4: 6718                     beq     $16bbe
016BA6: D86A009A                 add.w   ($9a,A2), D4
016BAA: 6B06                     bmi     $16bb2
016BAC: 596A009A                 subq.w  #4, ($9a,A2)
016BB0: 600C                     bra     $16bbe
016BB2: 7800                     moveq   #$0, D4
016BB4: 3F3C006D                 move.w  #$6d, -(A7)
016BB8: 4EB81886                 jsr     $1886.w
016BBC: 548F                     addq.l  #2, A7
016BBE: 4EBA0378                 jsr     ($378,PC) ; ($16f38)
016BC2: 3E11                     move.w  (A1), D7
016BC4: 7A00                     moveq   #$0, D5
016BC6: 4A47                     tst.w   D7
016BC8: 6706                     beq     $16bd0
016BCA: 5347                     subq.w  #1, D7
016BCC: 5045                     addq.w  #8, D5
016BCE: 60F6                     bra     $16bc6
016BD0: 3544000A                 move.w  D4, ($a,A2)
016BD4: 48E70E58                 movem.l D4-D6/A1/A3-A4, -(A7)
016BD8: 61000DEA                 bsr     $179c4
016BDC: 7A00                     moveq   #$0, D5
016BDE: 4EBA0C1A                 jsr     ($c1a,PC) ; ($177fa)
016BE2: 4CDF1A70                 movem.l (A7)+, D4-D6/A1/A3-A4
016BE6: 3F3C0001                 move.w  #$1, -(A7)
016BEA: 4EB80974                 jsr     $974.w
016BEE: 544F                     addq.w  #2, A7
016BF0: 51CEFFAA                 dbra    D6, $16b9c
016BF4: 5489                     addq.l  #2, A1
016BF6: 526A0058                 addq.w  #1, ($58,A2)
016BFA: 3C1C                     move.w  (A4)+, D6
016BFC: 6A9E                     bpl     $16b9c
016BFE: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
016C04: 6010                     bra     $16c16

; Code interval begins at 0x016c16
016C16: 426A0088                 clr.w   ($88,A2)
016C1A: 0C6D00030090             cmpi.w  #$3, ($90,A5)
016C20: 6708                     beq     $16c2a
016C22: 7E00                     moveq   #$0, D7
016C24: 1E2A0046                 move.b  ($46,A2), D7
016C28: 6004                     bra     $16c2e
016C2A: 3E3C0078                 move.w  #$78, D7
016C2E: 47F900016C06             lea     $16c06.l, A3
016C34: 7A00                     moveq   #$0, D5
016C36: 61000E02                 bsr     $17a3a
016C3A: 3F3C0001                 move.w  #$1, -(A7)
016C3E: 4EB80974                 jsr     $974.w
016C42: 544F                     addq.w  #2, A7
016C44: 51CFFFE8                 dbra    D7, $16c2e
016C48: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
016C4E: 49FAFEF8                 lea     (-$108,PC) ; ($16b48), A4
016C52: 47FAFFBA                 lea     (-$46,PC) ; ($16c0e), A3
016C56: 4EBA06CA                 jsr     ($6ca,PC) ; ($17322)
016C5A: 426A003C                 clr.w   ($3c,A2)
016C5E: 02523FFF                 andi.w  #$3fff, (A2)
016C62: 08920007                 bclr    #$7, (A2)
016C66: 4EFADF40                 jmp     (-$20c0,PC) ; ($14ba8)

; Code interval begins at 0x017322
017322: 426A00A4                 clr.w   ($a4,A2)
017326: 3C1C                     move.w  (A4)+, D6
017328: 4CAA000C0006             movem.w ($6,A2), D2-D3
01732E: 302A0088                 move.w  ($88,A2), D0
017332: 6A06                     bpl     $1733a
017334: 4440                     neg.w   D0
017336: 35400004                 move.w  D0, ($4,A2)
01733A: 6100FBF4                 bsr     $16f30
01733E: 3A2A00A4                 move.w  ($a4,A2), D5
017342: 4EBA0024                 jsr     ($24,PC) ; ($17368)
017346: 3F3C0001                 move.w  #$1, -(A7)
01734A: 4EB80974                 jsr     $974.w
01734E: 544F                     addq.w  #2, A7
017350: 4CAA000C0006             movem.w ($6,A2), D2-D3
017356: 51CEFFD6                 dbra    D6, $1732e
01735A: 506A00A4                 addq.w  #8, ($a4,A2)
01735E: 3C1C                     move.w  (A4)+, D6
017360: 6ACC                     bpl     $1732e
017362: 426A0088                 clr.w   ($88,A2)
017366: 4E75                     rts

; ROM DATA 0x016b48..0x016b50 exclusive: Get-up DBRA counters16,8,8,ffff:17/9/9 updates
; SHA256 88931e829aa9b8c532edc717e21c672c648759e9c0cab4a44bbf8d126894a5e2
016B48: 001000080008FFFF                 dc.w $0010, $0008, $0008, $FFFF

; ROM DATA 0x016b5e..0x016b66 exclusive: Four LOD bases for six backward-fall poses and eight directions
; SHA256 1905a75fd3ca06f32fc376353c9cf1a840171fc51f255f7d3c0c04c7d8664c96
016B5E: 07740F9C0F9C1664                 dc.w $0774, $0F9C, $0F9C, $1664

; ROM DATA 0x016c06..0x016c0e exclusive: Four LOD bases for the lying ground pose
; SHA256 c48f0ad7b368dcbd4d494ed5bd253bc1a97902087ce88271d132f5e1ea1a8072
016C06: 07540CAA0F7C1644                 dc.w $0754, $0CAA, $0F7C, $1644

; ROM DATA 0x016c0e..0x016c16 exclusive: Four LOD bases for the three get-up poses
; SHA256 38d66212157414c270cc94ef1803f2f3b29a9796a560d72394fe702ba521242a
016C0E: 075C0CB20F84164C                 dc.w $075C, $0CB2, $0F84, $164C

; ROM DATA 0x016c6a..0x016c78 exclusive: Fall DBRA counters2,8,8,3,3,3,ffff:3/9/9/4/4/4 updates
; SHA256 351ae2c98cf085c58a8ef1956f7e382f63d97ec51b7c40b759e9ccfc6c34f442
016C6A: 000200080008000300030003FFFF     dc.w $0002, $0008, $0008, $0003, $0003, $0003, $FFFF

; ROM DATA 0x016c78..0x016c84 exclusive: Explicit fall pose words0,1,2,3,4,5; multiplied by8
; SHA256 f4606a0fdec5bce56b146fbfd62a69c11cb9a4d9adb264c566da1b059523d273
016C78: 000000010002000300040005         dc.w $0000, $0001, $0002, $0003, $0004, $0005

; ROM DATA 0x00228a..0x00248a exclusive: Original Q14 cosine words used by movement2062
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
