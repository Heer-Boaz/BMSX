; Grondduel: aanloop, contact, balvrijgave en herstel
; C: logic/recovered_ground_action.c :: powergoal_ground_action_tick
; Contract: coroutine; source SHA256: 31d6f418c3da6c79924e52e10a55aea9d38cd69bf7d04383cf419385c5f92d93
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015b18
; Behoudt D6-hitkind, D7-teller en A4-sequencepositie over echte974-yields. Zes mainposes duren3/3/4/17/6/6updates; herstel duurt7+7. Mainrender179d0 gebruikt post-moveXY; herstel17368 bewaart pre-moveXY. Contactbranches voeren tegenstanderflags/callback, oorspronkelijke balclaim, plaatsing en2b01e-vrijgave uit. Effect52be blijft outputgrens: succesZ=1 slaat15ca2 over; failureZ=0 richtingspayload op teruggegeven slot+a is afzonderlijk bewezen. Einde15b94 is echteRTS; actor+9e!=0 kiest14ba8 vóór reset.
; Validation: build/pwrgoal/ground-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x015b18
015B18: 4A2D0126                 tst.b   ($126,A5)
015B1C: 6706                     beq     $15b24
015B1E: 357C0001000A             move.w  #$1, ($a,A2)
015B24: 3F3C0067                 move.w  #$67, -(A7)
015B28: 4EB81886                 jsr     $1886.w
015B2C: 548F                     addq.l  #2, A7
015B2E: 08D20007                 bset    #$7, (A2)
015B32: 08D20005                 bset    #$5, (A2)
015B36: 3012                     move.w  (A2), D0
015B38: 426A0088                 clr.w   ($88,A2)
015B3C: 426A0096                 clr.w   ($96,A2)
015B40: 356A005C005E             move.w  ($5c,A2), ($5e,A2)
015B46: 6100014A                 bsr     $15c92
015B4A: 206D1B8A                 movea.l ($1b8a,A5), A0
015B4E: 1028005F                 move.b  ($5f,A0), D0
015B52: 902A005F                 sub.b   ($5f,A2), D0
015B56: 06000020                 addi.b  #$20, D0
015B5A: 0C000040                 cmpi.b  #$40, D0
015B5E: 6206                     bhi     $15b66
015B60: 3C3C8002                 move.w  #$8002, D6
015B64: 6004                     bra     $15b6a
015B66: 3C3C8006                 move.w  #$8006, D6
015B6A: 357C00100088             move.w  #$10, ($88,A2)
015B70: 47FAFF9E                 lea     (-$62,PC) ; ($15b10), A3
015B74: 49FA0020                 lea     ($20,PC) ; ($15b96), A4
015B78: 4EBA1AA0                 jsr     ($1aa0,PC) ; ($1761a)
015B7C: 61000134                 bsr     $15cb2
015B80: 426A000A                 clr.w   ($a,A2)
015B84: 08920007                 bclr    #$7, (A2)
015B88: 08920005                 bclr    #$5, (A2)
015B8C: 4A2A009E                 tst.b   ($9e,A2)
015B90: 6600F016                 bne     $14ba8
015B94: 4E75                     rts

; Code interval begins at 0x015c92
015C92: 303C0000                 move.w  #$0, D0
015C96: 4CAA001C0006             movem.w ($6,A2), D2-D4
015C9C: 4EB852BE                 jsr     $52be.w
015CA0: 6706                     beq     $15ca8
015CA2: 316A005E000A             move.w  ($5e,A2), ($a,A0)
015CA8: 4E75                     rts

; Code interval begins at 0x015cb2
015CB2: 47FAFFF6                 lea     (-$a,PC) ; ($15caa), A3
015CB6: 49FA0008                 lea     ($8,PC) ; ($15cc0), A4
015CBA: 4EBA1666                 jsr     ($1666,PC) ; ($17322)
015CBE: 4E75                     rts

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

; Code interval begins at 0x01761a
01761A: 426A0058                 clr.w   ($58,A2)
01761E: 422A00A2                 clr.b   ($a2,A2)
017622: 157C000400B6             move.b  #$4, ($b6,A2)
017628: 4A2D23C4                 tst.b   ($23c4,A5)
01762C: 6610                     bne     $1763e
01762E: 302A006E                 move.w  ($6e,A2), D0
017632: 6B0E                     bmi     $17642
017634: 0C75000403201FF6         cmpi.w  #$4, ($1ff6,A5,D0.w*2)
01763C: 6604                     bne     $17642
01763E: 50EA00A2                 st      ($a2,A2)
017642: 3E1C                     move.w  (A4)+, D7
017644: 4A6A0088                 tst.w   ($88,A2)
017648: 672C                     beq     $17676
01764A: 0C6A00020058             cmpi.w  #$2, ($58,A2)
017650: 6D0C                     blt     $1765e
017652: 576A0088                 subq.w  #3, ($88,A2)
017656: 6A06                     bpl     $1765e
017658: 426A0088                 clr.w   ($88,A2)
01765C: 6018                     bra     $17676
01765E: 302A005C                 move.w  ($5c,A2), D0
017662: 322A0088                 move.w  ($88,A2), D1
017666: 4EB82062                 jsr     $2062.w
01766A: D16A0006                 add.w   D0, ($6,A2)
01766E: D36A0008                 add.w   D1, ($8,A2)
017672: 6100F8FA                 bsr     $16f6e
017676: 48E70318                 movem.l D6-D7/A3-A4, -(A7)
01767A: 6100E528                 bsr     $15ba4
01767E: 4CDF18C0                 movem.l (A7)+, D6-D7/A3-A4
017682: 356A00880004             move.w  ($88,A2), ($4,A2)
017688: 322A0058                 move.w  ($58,A2), D1
01768C: 7A00                     moveq   #$0, D5
01768E: 4A41                     tst.w   D1
017690: 6706                     beq     $17698
017692: 5341                     subq.w  #1, D1
017694: 5045                     addq.w  #8, D5
017696: 60F6                     bra     $1768e
017698: 4EBA0336                 jsr     ($336,PC) ; ($179d0)
01769C: 3F3C0001                 move.w  #$1, -(A7)
0176A0: 4EB80974                 jsr     $974.w
0176A4: 544F                     addq.w  #2, A7
0176A6: 082A00060001             btst    #$6, ($1,A2)
0176AC: 660000F8                 bne     $177a6
0176B0: 4A6A0096                 tst.w   ($96,A2)
0176B4: 660000F0                 bne     $177a6
0176B8: 206D1B8A                 movea.l ($1b8a,A5), A0
0176BC: 082800060001             btst    #$6, ($1,A0)
0176C2: 661A                     bne     $176de
0176C4: 323C0080                 move.w  #$80, D1
0176C8: 343C00A0                 move.w  #$a0, D2
0176CC: 363C0090                 move.w  #$90, D3
0176D0: 383C00A0                 move.w  #$a0, D4
0176D4: 4EB85250                 jsr     $5250.w
0176D8: 667C                     bne     $17756
0176DA: 600000CA                 bra     $177a6
0176DE: 3012                     move.w  (A2), D0
0176E0: 3210                     move.w  (A0), D1
0176E2: B340                     eor.w   D1, D0
0176E4: 08000008                 btst    #$8, D0
0176E8: 670000BC                 beq     $177a6
0176EC: 4A10                     tst.b   (A0)
0176EE: 6B0000B6                 bmi     $177a6
0176F2: 082800050001             btst    #$5, ($1,A0)
0176F8: 660000AC                 bne     $177a6
0176FC: 323C0070                 move.w  #$70, D1
017700: 343C0080                 move.w  #$80, D2
017704: 363C0060                 move.w  #$60, D3
017708: 383C0080                 move.w  #$80, D4
01770C: 2F08                     move.l  A0, -(A7)
01770E: 4EB85250                 jsr     $5250.w
017712: 205F                     movea.l (A7)+, A0
017714: 661C                     bne     $17732
017716: 3006                     move.w  D6, D0
017718: 323C0080                 move.w  #$80, D1
01771C: 343C00A0                 move.w  #$a0, D2
017720: 363C00A0                 move.w  #$a0, D3
017724: 4EB851B6                 jsr     $51b6.w
017728: 677C                     beq     $177a6
01772A: 082800060001             btst    #$6, ($1,A0)
017730: 6774                     beq     $177a6
017732: 08D00005                 bset    #$5, (A0)
017736: 0246000F                 andi.w  #$f, D6
01773A: 7000                     moveq   #$0, D0
01773C: 0DC0                     bset    D6, D0
01773E: 3140003C                 move.w  D0, ($3c,A0)
017742: 214A0082                 move.l  A2, ($82,A0)
017746: 3F280022                 move.w  ($22,A0), -(A7)
01774A: 4EB80B8A                 jsr     $b8a.w
01774E: 544F                     addq.w  #2, A7
017750: 4EB90002C7BA             jsr     $2c7ba.l
017756: 4A6D0090                 tst.w   ($90,A5)
01775A: 664A                     bne     $177a6
01775C: 50EA0096                 st      ($96,A2)
017760: 4EB90002B22A             jsr     $2b22a.l
017766: 302A005E                 move.w  ($5e,A2), D0
01776A: 323C0100                 move.w  #$100, D1
01776E: 4EB82062                 jsr     $2062.w
017772: D06A0006                 add.w   ($6,A2), D0
017776: D26A0008                 add.w   ($8,A2), D1
01777A: 48AD00033B4E             movem.w D0-D1, ($3b4e,A5)
017780: 426D3B52                 clr.w   ($3b52,A5)
017784: 302A005E                 move.w  ($5e,A2), D0
017788: 323C0200                 move.w  #$200, D1
01778C: 343C0014                 move.w  #$14, D2
017790: 4EB90002B01E             jsr     $2b01e.l
017796: 3F3C0089                 move.w  #$89, -(A7)
01779A: 4EB81886                 jsr     $1886.w
01779E: 548F                     addq.l  #2, A7
0177A0: 3B7C00110836             move.w  #$11, ($836,A5)
0177A6: 0C6A00040058             cmpi.w  #$4, ($58,A2)
0177AC: 6C12                     bge     $177c0
0177AE: 042A000100B6             subi.b  #$1, ($b6,A2)
0177B4: 660A                     bne     $177c0
0177B6: 157C000400B6             move.b  #$4, ($b6,A2)
0177BC: 6100E4D4                 bsr     $15c92
0177C0: 51CFFE82                 dbra    D7, $17644
0177C4: 3E1C                     move.w  (A4)+, D7
0177C6: 6B000012                 bmi     $177da
0177CA: 526A0058                 addq.w  #1, ($58,A2)
0177CE: 0C6A00020058             cmpi.w  #$2, ($58,A2)
0177D4: 6706                     beq     $177dc
0177D6: 6000FE6C                 bra     $17644
0177DA: 4E75                     rts
0177DC: 4A2A00A2                 tst.b   ($a2,A2)
0177E0: 670E                     beq     $177f0
0177E2: 357C00500088             move.w  #$50, ($88,A2)
0177E8: 50EA00A2                 st      ($a2,A2)
0177EC: 6000FE56                 bra     $17644
0177F0: 357C003C0088             move.w  #$3c, ($88,A2)
0177F6: 6000FE4C                 bra     $17644

; Code interval begins at 0x02c7ba
02C7BA: 41ED39C8                 lea     ($39c8,A5), A0
02C7BE: 08120000                 btst    #$0, (A2)
02C7C2: 6604                     bne     $2c7c8
02C7C4: 41ED3A48                 lea     ($3a48,A5), A0
02C7C8: 302D1B9C                 move.w  ($1b9c,A5), D0
02C7CC: E248                     lsr.w   #1, D0
02C7CE: D068001A                 add.w   ($1a,A0), D0
02C7D2: 4440                     neg.w   D0
02C7D4: 0640002A                 addi.w  #$2a, D0
02C7D8: 1140006C                 move.b  D0, ($6c,A0)
02C7DC: 4E75                     rts

; ROM DATA 0x015b10..0x015b18 exclusive: Vier detailbases voor zes grondduelposes met acht richtingen
; SHA256 58621551516aff77aa7aa415ba5f8ca14fed0706310c5a590b1b89d604a10f4d
015B10: 0B66143E143E1A28                 dc.w $0B66, $143E, $143E, $1A28

; ROM DATA 0x015b96..0x015ba4 exclusive: DBRA-tellers2,2,3,16,5,5 plusffff-einde
; SHA256 dfe83beebe4aac9c3cd8c53a4ac870d11b19c89725ddbd81bfe1c3e5deac9c2e
015B96: 000200020003001000050005FFFF     dc.w $0002, $0002, $0003, $0010, $0005, $0005, $FFFF

; ROM DATA 0x015caa..0x015cb2 exclusive: Vier detailbases voor twee herstelposes met acht richtingen
; SHA256 36707c212cb7deb9ef87b2e91d8541a4d1cd7ceb361ae034c770bb63e30ab85a
015CAA: 07640CBA0F8C1654                 dc.w $0764, $0CBA, $0F8C, $1654

; ROM DATA 0x015cc0..0x015cc6 exclusive: Twee herstel-DBRA-tellers6,6 plusffff-einde
; SHA256 1d99e983f4af710d5ac5aeeae47222fd060bf1472ca1b76c0e75ee40f756f500
015CC0: 00060006FFFF                     dc.w $0006, $0006, $FFFF

; ROM DATA 0x00228a..0x00248a exclusive: OorspronkelijkeQ14-cosinuswoorden voor2062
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
