; Keeperafweer met oorspronkelijke randomhoek en balvrijgave
; C: logic/recovered_keeper.c :: powergoal_keeper_deflect
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02162e
; Synchrone helper: sounds89/6b, bezitflag en laatstecontact, drie oorspronkelijke mode/context+32-takken en exacte2b1b8-balfysica. Byte-optelling behoudt het hoge hoekwoord voor de gerichte tak. Callers bepalen voorafgaand geluid6f/context+32 en of recoil dezelfde of volgende update begint. Geen externe input-D-registers; A2/A6 en RAM zijn voldoende.
; Validation: build/pwrgoal/keeper-deflect/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02162e
02162E: 3F3C0089                 move.w  #$89, -(A7)
021632: 4EB81886                 jsr     $1886.w
021636: 548F                     addq.l  #2, A7
021638: 08AA00060001             bclr    #$6, ($1,A2)
02163E: 2B4A1B8E                 move.l  A2, ($1b8e,A5)
021642: 08D20005                 bset    #$5, (A2)
021646: 4A2E0032                 tst.b   ($32,A6)
02164A: 672A                     beq     $21676
02164C: 302A00F0                 move.w  ($f0,A2), D0
021650: 0400000F                 subi.b  #$f, D0
021654: 162D8115                 move.b  (-$7eeb,A5), D3
021658: 0203001F                 andi.b  #$1f, D3
02165C: D003                     add.b   D3, D0
02165E: 323C0A00                 move.w  #$a00, D1
021662: 343C0018                 move.w  #$18, D2
021666: 7600                     moveq   #$0, D3
021668: 162D8115                 move.b  (-$7eeb,A5), D3
02166C: 0203000F                 andi.b  #$f, D3
021670: D403                     add.b   D3, D2
021672: 600000E6                 bra     $2175a
021676: 3B7C00100836             move.w  #$10, ($836,A5)
02167C: 08120000                 btst    #$0, (A2)
021680: 6704                     beq     $21686
021682: 7000                     moveq   #$0, D0
021684: 6004                     bra     $2168a
021686: 303C0040                 move.w  #$40, D0
02168A: 0C2E00410003             cmpi.b  #$41, ($3,A6)
021690: 64000084                 bcc     $21716
021694: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
02169A: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
0216A0: 3B6A000A3B52             move.w  ($a,A2), ($3b52,A5)
0216A6: 066D03003B52             addi.w  #$300, ($3b52,A5)
0216AC: 0400001F                 subi.b  #$1f, D0
0216B0: 122D8115                 move.b  (-$7eeb,A5), D1
0216B4: 0201003F                 andi.b  #$3f, D1
0216B8: D001                     add.b   D1, D0
0216BA: 08120000                 btst    #$0, (A2)
0216BE: 6622                     bne     $216e2
0216C0: 4A00                     tst.b   D0
0216C2: 6B0E                     bmi     $216d2
0216C4: 0C000040                 cmpi.b  #$40, D0
0216C8: 6C08                     bge     $216d2
0216CA: 103C0040                 move.b  #$40, D0
0216CE: D001                     add.b   D1, D0
0216D0: 602E                     bra     $21700
0216D2: 0C0000C0                 cmpi.b  #-$40, D0
0216D6: 6F08                     ble     $216e0
0216D8: 103C00C0                 move.b  #$c0, D0
0216DC: 9001                     sub.b   D1, D0
0216DE: 6020                     bra     $21700
0216E0: 601E                     bra     $21700
0216E2: 4A00                     tst.b   D0
0216E4: 6B0E                     bmi     $216f4
0216E6: 0C000040                 cmpi.b  #$40, D0
0216EA: 6F08                     ble     $216f4
0216EC: 103C0040                 move.b  #$40, D0
0216F0: 9001                     sub.b   D1, D0
0216F2: 600C                     bra     $21700
0216F4: 0C0000C0                 cmpi.b  #-$40, D0
0216F8: 6C06                     bge     $21700
0216FA: 103C00C0                 move.b  #$c0, D0
0216FE: D001                     add.b   D1, D0
021700: 323C0700                 move.w  #$700, D1
021704: 343C0020                 move.w  #$20, D2
021708: 7600                     moveq   #$0, D3
02170A: 162D8115                 move.b  (-$7eeb,A5), D3
02170E: 02030007                 andi.b  #$7, D3
021712: D443                     add.w   D3, D2
021714: 6044                     bra     $2175a
021716: 3B7C00100836             move.w  #$10, ($836,A5)
02171C: 08120000                 btst    #$0, (A2)
021720: 6704                     beq     $21726
021722: 7000                     moveq   #$0, D0
021724: 6004                     bra     $2172a
021726: 303C0080                 move.w  #$80, D0
02172A: 0400001F                 subi.b  #$1f, D0
02172E: 122D8115                 move.b  (-$7eeb,A5), D1
021732: 0201003F                 andi.b  #$3f, D1
021736: D001                     add.b   D1, D0
021738: 0C6D00183B6A             cmpi.w  #$18, ($3b6a,A5)
02173E: 6E06                     bgt     $21746
021740: 323C0400                 move.w  #$400, D1
021744: 6004                     bra     $2174a
021746: 323C0600                 move.w  #$600, D1
02174A: 343C0018                 move.w  #$18, D2
02174E: 7600                     moveq   #$0, D3
021750: 162D8115                 move.b  (-$7eeb,A5), D3
021754: 02030007                 andi.b  #$7, D3
021758: D403                     add.b   D3, D2
02175A: 3F3C006B                 move.w  #$6b, -(A7)
02175E: 4EB81886                 jsr     $1886.w
021762: 548F                     addq.l  #2, A7
021764: 2B4A1B8E                 move.l  A2, ($1b8e,A5)
021768: 4EB90002B1B8             jsr     $2b1b8.l
02176E: 4E75                     rts

; ROM DATA 0x00228a..0x00248a exclusive: Oorspronkelijke Q14-cosinuswoorden voor bestaande2b1b8-deflectiekern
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
