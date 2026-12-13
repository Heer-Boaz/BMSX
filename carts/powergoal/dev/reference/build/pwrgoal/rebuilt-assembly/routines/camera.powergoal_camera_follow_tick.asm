; Taak8: oorspronkelijke doelvolging, interpolatie en camerabegrenzing
; C: logic/recovered_camera.c :: powergoal_camera_follow_tick
; Contract: coroutine; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006936, 0x006988, 0x006996, 0x006a02, 0x006b3e, 0x006dfc
; Resumes existing6dfc state. A2target/A6sixty-byte context remain live; priority flags and integer fractions preserve width. Core ends at original8dec service request, then original974wait1. Cold6a40 initialization is explicitly outside this resume API.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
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

; Code interval begins at 0x006936
006936: 0A000007                 eori.b  #$7, D0
00693A: 01AD013E                 bclr    D0, ($13e,A5)
00693E: 60000214                 bra     $6b54

; Code interval begins at 0x006962
006962: B08A                     cmp.l   A2, D0
006964: 6606                     bne     $696c
006966: 322D3B6A                 move.w  ($3b6a,A5), D1
00696A: 6004                     bra     $6970
00696C: 322A0004                 move.w  ($4,A2), D1
006970: 6710                     beq     $6982
006972: 302E001C                 move.w  ($1c,A6), D0
006976: 4EB82062                 jsr     $2062.w
00697A: 48AE00030018             movem.w D0-D1, ($18,A6)
006980: 6004                     bra     $6986
006982: 42AE0018                 clr.l   ($18,A6)
006986: 4E75                     rts
006988: 08AD0007013E             bclr    #$7, ($13e,A5)
00698E: 246D012A                 movea.l ($12a,A5), A2
006992: 6000016C                 bra     $6b00
006996: 08AD0006013E             bclr    #$6, ($13e,A5)
00699C: 42AE0020                 clr.l   ($20,A6)
0069A0: 322D0132                 move.w  ($132,A5), D1
0069A4: 342D0138                 move.w  ($138,A5), D2
0069A8: 0C4200C0                 cmpi.w  #$c0, D2
0069AC: 6308                     bls     $69b6
0069AE: 343C00C0                 move.w  #$c0, D2
0069B2: 3B420138                 move.w  D2, ($138,A5)
0069B6: 946DFC2A                 sub.w   (-$3d6,A5), D2
0069BA: 48C2                     ext.l   D2
0069BC: E182                     asl.l   #8, D2
0069BE: 85C1                     divs.w  D1, D2
0069C0: 3D420024                 move.w  D2, ($24,A6)
0069C4: 5BEE0037                 smi     ($37,A6)
0069C8: 362D013A                 move.w  ($13a,A5), D3
0069CC: 0C430100                 cmpi.w  #$100, D3
0069D0: 6308                     bls     $69da
0069D2: 363C0100                 move.w  #$100, D3
0069D6: 3B43013A                 move.w  D3, ($13a,A5)
0069DA: 0C430010                 cmpi.w  #$10, D3
0069DE: 6408                     bcc     $69e8
0069E0: 363C0010                 move.w  #$10, D3
0069E4: 3B43013A                 move.w  D3, ($13a,A5)
0069E8: 966DFC2C                 sub.w   (-$3d4,A5), D3
0069EC: 48C3                     ext.l   D3
0069EE: E183                     asl.l   #8, D3
0069F0: 87C1                     divs.w  D1, D3
0069F2: 3D430026                 move.w  D3, ($26,A6)
0069F6: 5AEE0037                 spl     ($37,A6)
0069FA: 3D410028                 move.w  D1, ($28,A6)
0069FE: 6000013E                 bra     $6b3e
006A02: 08AD0005013E             bclr    #$5, ($13e,A5)
006A08: 42AE002A                 clr.l   ($2a,A6)
006A0C: 322D0132                 move.w  ($132,A5), D1
006A10: 342D0134                 move.w  ($134,A5), D2
006A14: 946D012E                 sub.w   ($12e,A5), D2
006A18: 6706                     beq     $6a20
006A1A: 48C2                     ext.l   D2
006A1C: E182                     asl.l   #8, D2
006A1E: 85C1                     divs.w  D1, D2
006A20: 3D42002E                 move.w  D2, ($2e,A6)
006A24: 362D0136                 move.w  ($136,A5), D3
006A28: 966D0130                 sub.w   ($130,A5), D3
006A2C: 6706                     beq     $6a34
006A2E: 48C3                     ext.l   D3
006A30: E183                     asl.l   #8, D3
006A32: 87C1                     divs.w  D1, D3
006A34: 3D430030                 move.w  D3, ($30,A6)
006A38: 3D410032                 move.w  D1, ($32,A6)
006A3C: 60000100                 bra     $6b3e

; Code interval begins at 0x006b3e
006B3E: 4A2D083C                 tst.b   ($83c,A5)
006B42: 660002BE                 bne     $6e02
006B46: EDED0008013E             bfffo   D0, ($13e,A5) {0:8}; (2+)
006B4C: 6706                     beq     $6b54
006B4E: 4EFB0521FDF2             jmp     ([-$20e,PC,D0.w*4])
006B54: 3B7C001E0132             move.w  #$1e, ($132,A5)
006B5A: 7000                     moveq   #$0, D0
006B5C: 4A2E0038                 tst.b   ($38,A6)
006B60: 6712                     beq     $6b74
006B62: 4A6D3B48                 tst.w   ($3b48,A5)
006B66: 6B08                     bmi     $6b70
006B68: 45ED3B48                 lea     ($3b48,A5), A2
006B6C: 200A                     move.l  A2, D0
006B6E: 6004                     bra     $6b74
006B70: 246D1B8A                 movea.l ($1b8a,A5), A2
006B74: 2B4A012A                 move.l  A2, ($12a,A5)
006B78: 3D6E001C001E             move.w  ($1c,A6), ($1e,A6)
006B7E: B08A                     cmp.l   A2, D0
006B80: 6608                     bne     $6b8a
006B82: 3D6D3B68001C             move.w  ($3b68,A5), ($1c,A6)
006B88: 6006                     bra     $6b90
006B8A: 3D6A005C001C             move.w  ($5c,A2), ($1c,A6)
006B90: 4EBAFDD0                 jsr     (-$230,PC) ; ($6962)
006B94: 4A6E003A                 tst.w   ($3a,A6)
006B98: 56EE0039                 sne     ($39,A6)
006B9C: 4A2E0039                 tst.b   ($39,A6)
006BA0: 67000054                 beq     $6bf6
006BA4: 41EE0014                 lea     ($14,A6), A0
006BA8: 43EE003A                 lea     ($3a,A6), A1
006BAC: 342A0006                 move.w  ($6,A2), D2
006BB0: 946E0006                 sub.w   ($6,A6), D2
006BB4: 3002                     move.w  D2, D0
006BB6: 6A02                     bpl     $6bba
006BB8: 4440                     neg.w   D0
006BBA: 4EBA0254                 jsr     ($254,PC) ; ($6e10)
006BBE: 4A42                     tst.w   D2
006BC0: 6A02                     bpl     $6bc4
006BC2: 4440                     neg.w   D0
006BC4: D06E0018                 add.w   ($18,A6), D0
006BC8: D16E0006                 add.w   D0, ($6,A6)
006BCC: 41EE0016                 lea     ($16,A6), A0
006BD0: 43EE003B                 lea     ($3b,A6), A1
006BD4: 362A0008                 move.w  ($8,A2), D3
006BD8: 966E0008                 sub.w   ($8,A6), D3
006BDC: 3003                     move.w  D3, D0
006BDE: 6A02                     bpl     $6be2
006BE0: 4440                     neg.w   D0
006BE2: 4EBA022C                 jsr     ($22c,PC) ; ($6e10)
006BE6: 4A43                     tst.w   D3
006BE8: 6A02                     bpl     $6bec
006BEA: 4440                     neg.w   D0
006BEC: D06E001A                 add.w   ($1a,A6), D0
006BF0: D16E0008                 add.w   D0, ($8,A6)
006BF4: 6006                     bra     $6bfc
006BF6: 2D6A00060006             move.l  ($6,A2), ($6,A6)
006BFC: 7E0C                     moveq   #$c, D7
006BFE: 242E000C                 move.l  ($c,A6), D2
006C02: 262E0010                 move.l  ($10,A6), D3
006C06: 7000                     moveq   #$0, D0
006C08: 302E0014                 move.w  ($14,A6), D0
006C0C: 670C                     beq     $6c1a
006C0E: 322A0006                 move.w  ($6,A2), D1
006C12: B26E0006                 cmp.w   ($6,A6), D1
006C16: 6A02                     bpl     $6c1a
006C18: 4440                     neg.w   D0
006C1A: D06E0018                 add.w   ($18,A6), D0
006C1E: 48C0                     ext.l   D0
006C20: EFA0                     asl.l   D7, D0
006C22: D480                     add.l   D0, D2
006C24: 4842                     swap    D2
006C26: 7000                     moveq   #$0, D0
006C28: 302E0016                 move.w  ($16,A6), D0
006C2C: 670C                     beq     $6c3a
006C2E: 322A0008                 move.w  ($8,A2), D1
006C32: B26E0008                 cmp.w   ($8,A6), D1
006C36: 6A02                     bpl     $6c3a
006C38: 4440                     neg.w   D0
006C3A: D06E001A                 add.w   ($1a,A6), D0
006C3E: 48C0                     ext.l   D0
006C40: EFA0                     asl.l   D7, D0
006C42: D680                     add.l   D0, D3
006C44: 4843                     swap    D3
006C46: 7E00                     moveq   #$0, D7
006C48: 7E70                     moveq   #$70, D7
006C4A: 9E6D0130                 sub.w   ($130,A5), D7
006C4E: 323C0100                 move.w  #$100, D1
006C52: 926DFC2C                 sub.w   (-$3d4,A5), D1
006C56: 631C                     bls     $6c74
006C58: 3001                     move.w  D1, D0
006C5A: C3C7                     muls.w  D7, D1
006C5C: E081                     asr.l   #8, D1
006C5E: D26D0130                 add.w   ($130,A5), D1
006C62: C1ED012E                 muls.w  ($12e,A5), D0
006C66: E080                     asr.l   #8, D0
006C68: 906D012E                 sub.w   ($12e,A5), D0
006C6C: 4440                     neg.w   D0
006C6E: 4841                     swap    D1
006C70: 3200                     move.w  D0, D1
006C72: 6006                     bra     $6c7a
006C74: 222D012E                 move.l  ($12e,A5), D1
006C78: 4841                     swap    D1
006C7A: 2002                     move.l  D2, D0
006C7C: 4840                     swap    D0
006C7E: 2D40000C                 move.l  D0, ($c,A6)
006C82: 2003                     move.l  D3, D0
006C84: 4840                     swap    D0
006C86: 2D400010                 move.l  D0, ($10,A6)
006C8A: D441                     add.w   D1, D2
006C8C: 4841                     swap    D1
006C8E: D641                     add.w   D1, D3
006C90: 946DFC54                 sub.w   (-$3ac,A5), D2
006C94: 966DFC56                 sub.w   (-$3aa,A5), D3
006C98: 41EE000C                 lea     ($c,A6), A0
006C9C: 302E0006                 move.w  ($6,A6), D0
006CA0: E840                     asr.w   #4, D0
006CA2: B050                     cmp.w   (A0), D0
006CA4: 670C                     beq     $6cb2
006CA6: 6B06                     bmi     $6cae
006CA8: 5242                     addq.w  #1, D2
006CAA: 5250                     addq.w  #1, (A0)
006CAC: 6004                     bra     $6cb2
006CAE: 5342                     subq.w  #1, D2
006CB0: 5350                     subq.w  #1, (A0)
006CB2: 41EE0010                 lea     ($10,A6), A0
006CB6: 302E0008                 move.w  ($8,A6), D0
006CBA: E840                     asr.w   #4, D0
006CBC: D06E0034                 add.w   ($34,A6), D0
006CC0: B050                     cmp.w   (A0), D0
006CC2: 670C                     beq     $6cd0
006CC4: 6B06                     bmi     $6ccc
006CC6: 5243                     addq.w  #1, D3
006CC8: 5250                     addq.w  #1, (A0)
006CCA: 6004                     bra     $6cd0
006CCC: 5343                     subq.w  #1, D3
006CCE: 5350                     subq.w  #1, (A0)
006CD0: 3002                     move.w  D2, D0
006CD2: 6704                     beq     $6cd8
006CD4: 5BEE0036                 smi     ($36,A6)
006CD8: 6F06                     ble     $6ce0
006CDA: 4EB84C6E                 jsr     $4c6e.w
006CDE: 6006                     bra     $6ce6
006CE0: 4440                     neg.w   D0
006CE2: 4EB84CAE                 jsr     $4cae.w
006CE6: 3003                     move.w  D3, D0
006CE8: 6704                     beq     $6cee
006CEA: 5BEE0037                 smi     ($37,A6)
006CEE: 6F06                     ble     $6cf6
006CF0: 4EB84BEE                 jsr     $4bee.w
006CF4: 6006                     bra     $6cfc
006CF6: 4440                     neg.w   D0
006CF8: 4EB84C2E                 jsr     $4c2e.w
006CFC: 4CAD0003FC54             movem.w (-$3ac,A5), D0-D1
006D02: 4A6DFC4A                 tst.w   (-$3b6,A5)
006D06: 6708                     beq     $6d10
006D08: D06DFC4C                 add.w   (-$3b4,A5), D0
006D0C: D26DFC4E                 add.w   (-$3b2,A5), D1
006D10: 3B408144                 move.w  D0, (-$7ebc,A5)
006D14: 3B41813C                 move.w  D1, (-$7ec4,A5)
006D18: 4A2D013F                 tst.b   ($13f,A5)
006D1C: 6600007C                 bne     $6d9a
006D20: 302E0024                 move.w  ($24,A6), D0
006D24: 6726                     beq     $6d4c
006D26: D16E0020                 add.w   D0, ($20,A6)
006D2A: 102E0020                 move.b  ($20,A6), D0
006D2E: 4880                     ext.w   D0
006D30: 422E0020                 clr.b   ($20,A6)
006D34: D16DFC2A                 add.w   D0, (-$3d6,A5)
006D38: 6C04                     bge     $6d3e
006D3A: 426DFC2A                 clr.w   (-$3d6,A5)
006D3E: 0C6D00C0FC2A             cmpi.w  #$c0, (-$3d6,A5)
006D44: 6306                     bls     $6d4c
006D46: 3B7C00C0FC2A             move.w  #$c0, (-$3d6,A5)
006D4C: 302E0026                 move.w  ($26,A6), D0
006D50: 6748                     beq     $6d9a
006D52: D16E0022                 add.w   D0, ($22,A6)
006D56: 102E0022                 move.b  ($22,A6), D0
006D5A: 4880                     ext.w   D0
006D5C: 422E0022                 clr.b   ($22,A6)
006D60: D16DFC2C                 add.w   D0, (-$3d4,A5)
006D64: 0C6D0010FC2C             cmpi.w  #$10, (-$3d4,A5)
006D6A: 6406                     bcc     $6d72
006D6C: 3B7C0010FC2C             move.w  #$10, (-$3d4,A5)
006D72: 0C6D0100FC2C             cmpi.w  #$100, (-$3d4,A5)
006D78: 6306                     bls     $6d80
006D7A: 3B7C0100FC2C             move.w  #$100, (-$3d4,A5)
006D80: 536E0028                 subq.w  #1, ($28,A6)
006D84: 6414                     bcc     $6d9a
006D86: 426E0028                 clr.w   ($28,A6)
006D8A: 42AE0024                 clr.l   ($24,A6)
006D8E: 3B6D0138FC2A             move.w  ($138,A5), (-$3d6,A5)
006D94: 3B6D013AFC2C             move.w  ($13a,A5), (-$3d4,A5)
006D9A: 302E002E                 move.w  ($2e,A6), D0
006D9E: 6712                     beq     $6db2
006DA0: D16E002A                 add.w   D0, ($2a,A6)
006DA4: 102E002A                 move.b  ($2a,A6), D0
006DA8: 4880                     ext.w   D0
006DAA: 422E002A                 clr.b   ($2a,A6)
006DAE: D16D012E                 add.w   D0, ($12e,A5)
006DB2: 302E0030                 move.w  ($30,A6), D0
006DB6: 6712                     beq     $6dca
006DB8: D16E002C                 add.w   D0, ($2c,A6)
006DBC: 102E002C                 move.b  ($2c,A6), D0
006DC0: 4880                     ext.w   D0
006DC2: 422E002C                 clr.b   ($2c,A6)
006DC6: D16D0130                 add.w   D0, ($130,A5)
006DCA: 536E0032                 subq.w  #1, ($32,A6)
006DCE: 640E                     bcc     $6dde
006DD0: 426E0032                 clr.w   ($32,A6)
006DD4: 42AE002E                 clr.l   ($2e,A6)
006DD8: 2B6D0134012E             move.l  ($134,A5), ($12e,A5)
006DDE: 4A6E0039                 tst.w   ($39,A6)
006DE2: 660A                     bne     $6dee
006DE4: 41EA0006                 lea     ($6,A2), A0
006DE8: 43D6                     lea     (A6), A1
006DEA: 22D8                     move.l  (A0)+, (A1)+
006DEC: 32D8                     move.w  (A0)+, (A1)+
006DEE: 4EB900008DEC             jsr     $8dec.l
006DF4: 3F3C0001                 move.w  #$1, -(A7)
006DF8: 4EB80974                 jsr     $974.w
006DFC: 544F                     addq.w  #2, A7
006DFE: 6000FD3E                 bra     $6b3e
006E02: 3B6DFC548144             move.w  (-$3ac,A5), (-$7ebc,A5)
006E08: 3B6DFC56813C             move.w  (-$3aa,A5), (-$7ec4,A5)
006E0E: 60DE                     bra     $6dee

; ROM DATA 0x00228a..0x00248a exclusive: 256 original signed movement components read by2062; byte addition192 wraps for the second component.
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

; ROM DATA 0x006942..0x006962 exclusive: BFFFO command table:6988,6996,6a02 then five6936 defaults; highest requested bit first.
; SHA256 889883607a1571f6814da778048fb9c46e5a411a95137c7070e4815eb860e6df
006942: 000069880000699600006A0200006936 dc.l $00006988, $00006996, $00006A02, $00006936
006952: 00006936000069360000693600006936 dc.l $00006936, $00006936, $00006936, $00006936
