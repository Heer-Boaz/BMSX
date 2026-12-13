; Doelpunt, eigen doelpunt en originele skiproute
; C: logic/recovered_match.c :: powergoal_match_resume
; Contract: coroutine; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x008256, 0x00c5fc, 0x00c636, 0x00c904, 0x00ca22, 0x00cc30, 0x00cdc4, 0x00d400, 0x00d40c, 0x00d422
; Readinessvelden, callbackacceptatie, taakstarts en presentatiewerk zijn expliciete grenzen. Een event betekent niet dat de ontvangende taak al voltooid is.
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x008256
008256: 4A40                     tst.w   D0
008258: 67F8                     beq     $8252
00825A: 611A                     bsr     $8276
00825C: 3B400162                 move.w  D0, ($162,A5)
008260: 3F3C0025                 move.w  #$25, -(A7)
008264: 4EB80A80                 jsr     $a80.w
008268: 544F                     addq.w  #2, A7
00826A: 4E75                     rts

; Code interval begins at 0x00c5fc
00C5FC: 7E09                     moveq   #$9, D7
00C5FE: 02527FFF                 andi.w  #$7fff, (A2)
00C602: 6728                     beq     $c62c
00C604: 002A0001003D             ori.b   #$1, ($3d,A2)
00C60A: 426A003E                 clr.w   ($3e,A2)
00C60E: 4EB90002D662             jsr     $2d662.l
00C614: 48AA00030006             movem.w D0-D1, ($6,A2)
00C61A: 426A000A                 clr.w   ($a,A2)
00C61E: 426A0088                 clr.w   ($88,A2)
00C622: 3F2A0022                 move.w  ($22,A2), -(A7)
00C626: 4EB80B8A                 jsr     $b8a.w
00C62A: 544F                     addq.w  #2, A7
00C62C: 45EA0100                 lea     ($100,A2), A2
00C630: 51CFFFCC                 dbra    D7, $c5fe
00C634: 4E75                     rts
00C636: 3F3C0000                 move.w  #$0, -(A7)
00C63A: 3F3CFFFF                 move.w  #$ffff, -(A7)
00C63E: 3F3C0017                 move.w  #$17, -(A7)
00C642: 3F3C002A                 move.w  #$2a, -(A7)
00C646: 4EB81BE2                 jsr     $1be2.w
00C64A: 508F                     addq.l  #8, A7
00C64C: 3F3C0000                 move.w  #$0, -(A7)
00C650: 3F3CFFFF                 move.w  #$ffff, -(A7)
00C654: 3F3C0017                 move.w  #$17, -(A7)
00C658: 3F3C00B8                 move.w  #$b8, -(A7)
00C65C: 4EB81BE2                 jsr     $1be2.w
00C660: 508F                     addq.l  #8, A7
00C662: 3F3C0000                 move.w  #$0, -(A7)
00C666: 3F3CFFFF                 move.w  #$ffff, -(A7)
00C66A: 3F3C0017                 move.w  #$17, -(A7)
00C66E: 3F3C00BE                 move.w  #$be, -(A7)
00C672: 4EB81BE2                 jsr     $1be2.w
00C676: 508F                     addq.l  #8, A7
00C678: 3F3C0000                 move.w  #$0, -(A7)
00C67C: 3F3CFFFF                 move.w  #$ffff, -(A7)
00C680: 3F3C0017                 move.w  #$17, -(A7)
00C684: 3F3C00BA                 move.w  #$ba, -(A7)
00C688: 4EB81BE2                 jsr     $1be2.w
00C68C: 508F                     addq.l  #8, A7
00C68E: 3F3C0000                 move.w  #$0, -(A7)
00C692: 3F3CFFFF                 move.w  #$ffff, -(A7)
00C696: 3F3C0017                 move.w  #$17, -(A7)
00C69A: 3F3C00B1                 move.w  #$b1, -(A7)
00C69E: 4EB81BE2                 jsr     $1be2.w
00C6A2: 508F                     addq.l  #8, A7
00C6A4: 203C8B0F0010             move.l  #$8b0f0010, D0
00C6AA: 4EB83AC0                 jsr     $3ac0.w
00C6AE: 3F3C0010                 move.w  #$10, -(A7)
00C6B2: 4EB80974                 jsr     $974.w
00C6B6: 544F                     addq.w  #2, A7
00C6B8: 4EB83790                 jsr     $3790.w
00C6BC: 246D1B8A                 movea.l ($1b8a,A5), A2
00C6C0: 4EB90002B288             jsr     $2b288.l
00C6C6: 45ED23C8                 lea     ($23c8,A5), A2
00C6CA: 4EBAFF30                 jsr     (-$d0,PC) ; ($c5fc)
00C6CE: 45ED2EC8                 lea     ($2ec8,A5), A2
00C6D2: 4EBAFF28                 jsr     (-$d8,PC) ; ($c5fc)
00C6D6: 3BBC000E01621B8A003E     move.w  #$e, ([$1b8a,A5],$3e)
00C6E0: 3B7C00003B4E             move.w  #$0, ($3b4e,A5)
00C6E6: 3B7C10003B50             move.w  #$1000, ($3b50,A5)
00C6EC: 426D3B52                 clr.w   ($3b52,A5)
00C6F0: 426D3B6A                 clr.w   ($3b6a,A5)
00C6F4: 42AD3B74                 clr.l   ($3b74,A5)
00C6F8: 426D3AC8                 clr.w   ($3ac8,A5)
00C6FC: 426D3AF8                 clr.w   ($3af8,A5)
00C700: 3B7C00C03AF4             move.w  #$c0, ($3af4,A5)
00C706: 3B7C00003ACE             move.w  #$0, ($3ace,A5)
00C70C: 3B7C12003AD0             move.w  #$1200, ($3ad0,A5)
00C712: 08ED00003AC9             bset    #$0, ($3ac9,A5)
00C718: 3F3C0024                 move.w  #$24, -(A7)
00C71C: 4EB80B8A                 jsr     $b8a.w
00C720: 544F                     addq.w  #2, A7
00C722: 50ED06C6                 st      ($6c6,A5)
00C726: 4EB82CDE                 jsr     $2cde.w
00C72A: 4EB82CFE                 jsr     $2cfe.w
00C72E: 4EB82D66                 jsr     $2d66.w
00C732: 4EB82DBE                 jsr     $2dbe.w
00C736: 4EB90002C76A             jsr     $2c76a.l
00C73C: 4EB900008204             jsr     $8204.l
00C742: 3F3C0025                 move.w  #$25, -(A7)
00C746: 4EB809A2                 jsr     $9a2.w
00C74A: 544F                     addq.w  #2, A7
00C74C: 426D0162                 clr.w   ($162,A5)
00C750: 3F3C002B                 move.w  #$2b, -(A7)
00C754: 4EB809A2                 jsr     $9a2.w
00C758: 544F                     addq.w  #2, A7
00C75A: 3F3C002C                 move.w  #$2c, -(A7)
00C75E: 4EB809A2                 jsr     $9a2.w
00C762: 544F                     addq.w  #2, A7
00C764: 3F3C0007                 move.w  #$7, -(A7)
00C768: 4EB809A2                 jsr     $9a2.w
00C76C: 544F                     addq.w  #2, A7
00C76E: 4EB90000D422             jsr     $d422.l
00C774: 3F3C002A                 move.w  #$2a, -(A7)
00C778: 4EB81A4E                 jsr     $1a4e.w
00C77C: 548F                     addq.l  #2, A7
00C77E: 3F3C00B8                 move.w  #$b8, -(A7)
00C782: 4EB81A4E                 jsr     $1a4e.w
00C786: 548F                     addq.l  #2, A7
00C788: 3F3C00BE                 move.w  #$be, -(A7)
00C78C: 4EB81A4E                 jsr     $1a4e.w
00C790: 548F                     addq.l  #2, A7
00C792: 3F3C00BA                 move.w  #$ba, -(A7)
00C796: 4EB81A4E                 jsr     $1a4e.w
00C79A: 548F                     addq.l  #2, A7
00C79C: 3F3C00B1                 move.w  #$b1, -(A7)
00C7A0: 4EB81A4E                 jsr     $1a4e.w
00C7A4: 548F                     addq.l  #2, A7
00C7A6: 3F3C0008                 move.w  #$8, -(A7)
00C7AA: 4EB809A2                 jsr     $9a2.w
00C7AE: 544F                     addq.w  #2, A7
00C7B0: 426DFC54                 clr.w   (-$3ac,A5)
00C7B4: 426D8144                 clr.w   (-$7ebc,A5)
00C7B8: 3B7C0080FC56             move.w  #$80, (-$3aa,A5)
00C7BE: 3B7C0080813C             move.w  #$80, (-$7ec4,A5)
00C7C4: 426DFC2A                 clr.w   (-$3d6,A5)
00C7C8: 3B7C0100FC2C             move.w  #$100, (-$3d4,A5)
00C7CE: 2B7C00413B48012A         move.l  #$413b48, ($12a,A5)
00C7D6: 3F3C0008                 move.w  #$8, -(A7)
00C7DA: 4EB80A80                 jsr     $a80.w
00C7DE: 544F                     addq.w  #2, A7
00C7E0: 3F3C0002                 move.w  #$2, -(A7)
00C7E4: 4EB80974                 jsr     $974.w
00C7E8: 544F                     addq.w  #2, A7
00C7EA: 3B7C00020132             move.w  #$2, ($132,A5)
00C7F0: 4EB86EA0                 jsr     $6ea0.w
00C7F4: 3F3C0002                 move.w  #$2, -(A7)
00C7F8: 4EB80974                 jsr     $974.w
00C7FC: 544F                     addq.w  #2, A7
00C7FE: 4EB83790                 jsr     $3790.w
00C802: 203C0B0F0010             move.l  #$b0f0010, D0
00C808: 4EB83AC0                 jsr     $3ac0.w
00C80C: 4EB83B74                 jsr     $3b74.w
00C810: 426D06EA                 clr.w   ($6ea,A5)
00C814: 60000116                 bra     $c92c

; Code interval begins at 0x00c904
00C904: 50ED083B                 st      ($83b,A5)
00C908: 302D06D2                 move.w  ($6d2,A5), D0
00C90C: 3F3C0001                 move.w  #$1, -(A7)
00C910: 4EB80974                 jsr     $974.w
00C914: 544F                     addq.w  #2, A7
00C916: B06D06DE                 cmp.w   ($6de,A5), D0
00C91A: 6EF0                     bgt     $c90c
00C91C: 3F3C0001                 move.w  #$1, -(A7)
00C920: 4EB80974                 jsr     $974.w
00C924: 544F                     addq.w  #2, A7
00C926: 4A6D06C4                 tst.w   ($6c4,A5)
00C92A: 66F0                     bne     $c91c
00C92C: 08AD00072DC8             bclr    #$7, ($2dc8,A5)
00C932: 08AD00002E05             bclr    #$0, ($2e05,A5)
00C938: 426D2E06                 clr.w   ($2e06,A5)
00C93C: 3F2D2DEA                 move.w  ($2dea,A5), -(A7)
00C940: 4EB80B8A                 jsr     $b8a.w
00C944: 544F                     addq.w  #2, A7
00C946: 08AD000738C8             bclr    #$7, ($38c8,A5)
00C94C: 08AD00003905             bclr    #$0, ($3905,A5)
00C952: 426D3906                 clr.w   ($3906,A5)
00C956: 3F2D38EA                 move.w  ($38ea,A5), -(A7)
00C95A: 4EB80B8A                 jsr     $b8a.w
00C95E: 544F                     addq.w  #2, A7
00C960: 302D39CA                 move.w  ($39ca,A5), D0
00C964: 906D3A4A                 sub.w   ($3a4a,A5), D0
00C968: 6708                     beq     $c972
00C96A: 5DED06E0                 slt     ($6e0,A5)
00C96E: 5EED06E1                 sgt     ($6e1,A5)
00C972: 50ED033B                 st      ($33b,A5)
00C976: 246D1B8A                 movea.l ($1b8a,A5), A2
00C97A: 7009                     moveq   #$9, D0
00C97C: 08120000                 btst    #$0, (A2)
00C980: 6702                     beq     $c984
00C982: 4440                     neg.w   D0
00C984: 4EB900008256             jsr     $8256.l
00C98A: 3F3C0050                 move.w  #$50, -(A7)
00C98E: 4EB80974                 jsr     $974.w
00C992: 544F                     addq.w  #2, A7
00C994: 08ED00013AC9             bset    #$1, ($3ac9,A5)
00C99A: 3F3C0024                 move.w  #$24, -(A7)
00C99E: 4EB80B8A                 jsr     $b8a.w
00C9A2: 544F                     addq.w  #2, A7
00C9A4: 4EB900008276             jsr     $8276.l
00C9AA: 3F2A0022                 move.w  ($22,A2), -(A7)
00C9AE: 4EB80B8A                 jsr     $b8a.w
00C9B2: 544F                     addq.w  #2, A7
00C9B4: 640C                     bcc     $c9c2
00C9B6: 3F3C0001                 move.w  #$1, -(A7)
00C9BA: 4EB80974                 jsr     $974.w
00C9BE: 544F                     addq.w  #2, A7
00C9C0: 60E8                     bra     $c9aa
00C9C2: 50ED0836                 st      ($836,A5)
00C9C6: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x00ca22
00CA22: 4EB90002C6FE             jsr     $2c6fe.l
00CA28: 4EBA039A                 jsr     ($39a,PC) ; ($cdc4)
00CA2C: 4A2D06EC                 tst.b   ($6ec,A5)
00CA30: 660A                     bne     $ca3c
00CA32: 082D00013B48             btst    #$1, ($3b48,A5)
00CA38: 56ED06EC                 sne     ($6ec,A5)
00CA3C: 082D00003B48             btst    #$0, ($3b48,A5)
00CA42: 56ED06ED                 sne     ($6ed,A5)
00CA46: 670A                     beq     $ca52
00CA48: 3F3C001E                 move.w  #$1e, -(A7)
00CA4C: 4EB80974                 jsr     $974.w
00CA50: 544F                     addq.w  #2, A7
00CA52: 41ED06C2                 lea     ($6c2,A5), A0
00CA56: 7001                     moveq   #$1, D0
00CA58: 7203                     moveq   #$3, D1
00CA5A: 342D39CA                 move.w  ($39ca,A5), D2
00CA5E: 362D3A4A                 move.w  ($3a4a,A5), D3
00CA62: 02020001                 andi.b  #$1, D2
00CA66: 02030001                 andi.b  #$1, D3
00CA6A: 08120000                 btst    #$0, (A2)
00CA6E: 6702                     beq     $ca72
00CA70: C141                     exg     D0, D1
00CA72: D002                     add.b   D2, D0
00CA74: D203                     add.b   D3, D1
00CA76: 10C0                     move.b  D0, (A0)+
00CA78: 10C1                     move.b  D1, (A0)+
00CA7A: 3F3C002A                 move.w  #$2a, -(A7)
00CA7E: 4EB81886                 jsr     $1886.w
00CA82: 548F                     addq.l  #2, A7
00CA84: 4EBA0986                 jsr     ($986,PC) ; ($d40c)
00CA88: 701E                     moveq   #$1e, D0
00CA8A: 08120000                 btst    #$0, (A2)
00CA8E: 6702                     beq     $ca92
00CA90: 4440                     neg.w   D0
00CA92: 4EB900008256             jsr     $8256.l
00CA98: 3F3C000A                 move.w  #$a, -(A7)
00CA9C: 4EB80974                 jsr     $974.w
00CAA0: 544F                     addq.w  #2, A7
00CAA2: 51ED083B                 sf      ($83b,A5)
00CAA6: 3F3C0014                 move.w  #$14, -(A7)
00CAAA: 4EB80974                 jsr     $974.w
00CAAE: 544F                     addq.w  #2, A7
00CAB0: 2B4A012A                 move.l  A2, ($12a,A5)
00CAB4: 08ED0007013E             bset    #$7, ($13e,A5)
00CABA: 41D4                     lea     (A4), A0
00CABC: 43ED06F2                 lea     ($6f2,A5), A1
00CAC0: 3E3C000A                 move.w  #$a, D7
00CAC4: 4EB9000108AA             jsr     $108aa.l
00CACA: 6714                     beq     $cae0
00CACC: 3B4006F0                 move.w  D0, ($6f0,A5)
00CAD0: 2F3C0000CD64             move.l  #$cd64, -(A7)
00CAD6: 3F3C0007                 move.w  #$7, -(A7)
00CADA: 4EB80A8A                 jsr     $a8a.w
00CADE: 5C4F                     addq.w  #6, A7
00CAE0: 41D3                     lea     (A3), A0
00CAE2: 43ED0736                 lea     ($736,A5), A1
00CAE6: 7E0C                     moveq   #$c, D7
00CAE8: 4EB9000108A4             jsr     $108a4.l
00CAEE: 6714                     beq     $cb04
00CAF0: 3B400734                 move.w  D0, ($734,A5)
00CAF4: 2F3C0000CD76             move.l  #$cd76, -(A7)
00CAFA: 3F3C0007                 move.w  #$7, -(A7)
00CAFE: 4EB80A8A                 jsr     $a8a.w
00CB02: 5C4F                     addq.w  #6, A7
00CB04: 204A                     movea.l A2, A0
00CB06: 4EBA08F8                 jsr     ($8f8,PC) ; ($d400)
00CB0A: 08EA0000003D             bset    #$0, ($3d,A2)
00CB10: 357C0009003E             move.w  #$9, ($3e,A2)
00CB16: 3F2A0022                 move.w  ($22,A2), -(A7)
00CB1A: 4EB80B8A                 jsr     $b8a.w
00CB1E: 544F                     addq.w  #2, A7
00CB20: 640C                     bcc     $cb2e
00CB22: 3F3C0001                 move.w  #$1, -(A7)
00CB26: 4EB80974                 jsr     $974.w
00CB2A: 544F                     addq.w  #2, A7
00CB2C: 60E8                     bra     $cb16
00CB2E: 4EB900008276             jsr     $8276.l
00CB34: 4EB900014604             jsr     $14604.l
00CB3A: 50ED06EB                 st      ($6eb,A5)
00CB3E: 48790000C636             pea     $c636.l
00CB44: 4EB80B7E                 jsr     $b7e.w
00CB48: 584F                     addq.w  #4, A7
00CB4A: 3F3C0035                 move.w  #$35, -(A7)
00CB4E: 4EB80A80                 jsr     $a80.w
00CB52: 544F                     addq.w  #2, A7
00CB54: 4A2D06EC                 tst.b   ($6ec,A5)
00CB58: 6E16                     bgt     $cb70
00CB5A: 7022                     moveq   #$22, D0
00CB5C: 08120000                 btst    #$0, (A2)
00CB60: 6702                     beq     $cb64
00CB62: 4440                     neg.w   D0
00CB64: 4EB900008256             jsr     $8256.l
00CB6A: 4EB900008276             jsr     $8276.l
00CB70: 7000                     moveq   #$0, D0
00CB72: 102D06EC                 move.b  ($6ec,A5), D0
00CB76: 6F1C                     ble     $cb94
00CB78: 5340                     subq.w  #1, D0
00CB7A: 303B03200086             move.w  ($86,PC,D0.w*2), D0
00CB80: 08120000                 btst    #$0, (A2)
00CB84: 6702                     beq     $cb88
00CB86: 4440                     neg.w   D0
00CB88: 4EB900008256             jsr     $8256.l
00CB8E: 4EB900008276             jsr     $8276.l
00CB94: 41FA0072                 lea     ($72,PC) ; ($cc08), A0
00CB98: 6602                     bne     $cb9c
00CB9A: 5C48                     addq.w  #6, A0
00CB9C: 302D39CA                 move.w  ($39ca,A5), D0
00CBA0: 322D3A4A                 move.w  ($3a4a,A5), D1
00CBA4: 08120000                 btst    #$0, (A2)
00CBA8: 6702                     beq     $cbac
00CBAA: C141                     exg     D0, D1
00CBAC: 9041                     sub.w   D1, D0
00CBAE: 6E04                     bgt     $cbb4
00CBB0: 7000                     moveq   #$0, D0
00CBB2: 6008                     bra     $cbbc
00CBB4: 5340                     subq.w  #1, D0
00CBB6: 02400001                 andi.w  #$1, D0
00CBBA: 5240                     addq.w  #1, D0
00CBBC: 30300200                 move.w  (A0,D0.w*2), D0
00CBC0: 7401                     moveq   #$1, D2
00CBC2: 08120000                 btst    #$0, (A2)
00CBC6: 6704                     beq     $cbcc
00CBC8: E158                     rol.w   #8, D0
00CBCA: 6002                     bra     $cbce
00CBCC: 4842                     swap    D2
00CBCE: 3B4006C4                 move.w  D0, ($6c4,A5)
00CBD2: 41ED06E0                 lea     ($6e0,A5), A0
00CBD6: 4A302000                 tst.b   (A0,D2.w)
00CBDA: 670C                     beq     $cbe8
00CBDC: 1BBC0004212006C4         move.b  #$4, ($6c4,A5,D2.w)
00CBE4: 51F02000                 sf      (A0,D2.w)
00CBE8: 3F3C002B                 move.w  #$2b, -(A7)
00CBEC: 4EB80AEE                 jsr     $aee.w
00CBF0: 544F                     addq.w  #2, A7
00CBF2: 2F0A                     move.l  A2, -(A7)
00CBF4: 3F3C002C                 move.w  #$2c, -(A7)
00CBF8: 4EB80AEE                 jsr     $aee.w
00CBFC: 5C4F                     addq.w  #6, A7
00CBFE: 6000FD04                 bra     $c904

; Code interval begins at 0x00cc30
00CC30: 4EB90002C6FE             jsr     $2c6fe.l
00CC36: 41ED06C2                 lea     ($6c2,A5), A0
00CC3A: 7003                     moveq   #$3, D0
00CC3C: 7201                     moveq   #$1, D1
00CC3E: 342D39CA                 move.w  ($39ca,A5), D2
00CC42: 362D3A4A                 move.w  ($3a4a,A5), D3
00CC46: 02020001                 andi.b  #$1, D2
00CC4A: 02030001                 andi.b  #$1, D3
00CC4E: 08120000                 btst    #$0, (A2)
00CC52: 6702                     beq     $cc56
00CC54: C141                     exg     D0, D1
00CC56: D002                     add.b   D2, D0
00CC58: D203                     add.b   D3, D1
00CC5A: 10C0                     move.b  D0, (A0)+
00CC5C: 10C1                     move.b  D1, (A0)+
00CC5E: 302D39CA                 move.w  ($39ca,A5), D0
00CC62: 906D3A4A                 sub.w   ($3a4a,A5), D0
00CC66: 1B4006E0                 move.b  D0, ($6e0,A5)
00CC6A: 4400                     neg.b   D0
00CC6C: 1B4006E1                 move.b  D0, ($6e1,A5)
00CC70: 4A32016200660016         tst.b   ([$66,A2],$16)
00CC78: 670E                     beq     $cc88
00CC7A: 51ED033B                 sf      ($33b,A5)
00CC7E: 3F3C0088                 move.w  #$88, -(A7)
00CC82: 4EB81886                 jsr     $1886.w
00CC86: 548F                     addq.l  #2, A7
00CC88: 701F                     moveq   #$1f, D0
00CC8A: 08120000                 btst    #$0, (A2)
00CC8E: 6602                     bne     $cc92
00CC90: 4440                     neg.w   D0
00CC92: 4EB900008256             jsr     $8256.l
00CC98: 3F3C003C                 move.w  #$3c, -(A7)
00CC9C: 4EB80974                 jsr     $974.w
00CCA0: 544F                     addq.w  #2, A7
00CCA2: 2B4A012A                 move.l  A2, ($12a,A5)
00CCA6: 08ED0007013E             bset    #$7, ($13e,A5)
00CCAC: 41D4                     lea     (A4), A0
00CCAE: 43ED06F2                 lea     ($6f2,A5), A1
00CCB2: 7E0C                     moveq   #$c, D7
00CCB4: 4EB9000108A4             jsr     $108a4.l
00CCBA: 6714                     beq     $ccd0
00CCBC: 3B4006F0                 move.w  D0, ($6f0,A5)
00CCC0: 2F3C0000CD64             move.l  #$cd64, -(A7)
00CCC6: 3F3C0007                 move.w  #$7, -(A7)
00CCCA: 4EB80A8A                 jsr     $a8a.w
00CCCE: 5C4F                     addq.w  #6, A7
00CCD0: 41D3                     lea     (A3), A0
00CCD2: 43ED0736                 lea     ($736,A5), A1
00CCD6: 7E0A                     moveq   #$a, D7
00CCD8: 4EB9000108AA             jsr     $108aa.l
00CCDE: 6714                     beq     $ccf4
00CCE0: 3B400734                 move.w  D0, ($734,A5)
00CCE4: 2F3C0000CD76             move.l  #$cd76, -(A7)
00CCEA: 3F3C0007                 move.w  #$7, -(A7)
00CCEE: 4EB80A8A                 jsr     $a8a.w
00CCF2: 5C4F                     addq.w  #6, A7
00CCF4: 204A                     movea.l A2, A0
00CCF6: 4EBA0708                 jsr     ($708,PC) ; ($d400)
00CCFA: 08EA0000003D             bset    #$0, ($3d,A2)
00CD00: 357C000B003E             move.w  #$b, ($3e,A2)
00CD06: 3F2A0022                 move.w  ($22,A2), -(A7)
00CD0A: 4EB80B8A                 jsr     $b8a.w
00CD0E: 544F                     addq.w  #2, A7
00CD10: 640C                     bcc     $cd1e
00CD12: 3F3C0001                 move.w  #$1, -(A7)
00CD16: 4EB80974                 jsr     $974.w
00CD1A: 544F                     addq.w  #2, A7
00CD1C: 60E8                     bra     $cd06
00CD1E: 4EB900008276             jsr     $8276.l
00CD24: 3233016200660002         move.w  ([$66,A3],$2), D1
00CD2C: 02410001                 andi.w  #$1, D1
00CD30: 323B1320002E             move.w  ($2e,PC,D1.w*2), D1
00CD36: 7022                     moveq   #$22, D0
00CD38: 08120000                 btst    #$0, (A2)
00CD3C: 6604                     bne     $cd42
00CD3E: 4440                     neg.w   D0
00CD40: E159                     rol.w   #8, D1
00CD42: 3B4106C4                 move.w  D1, ($6c4,A5)
00CD46: 4EB900008256             jsr     $8256.l
00CD4C: 4EB900008276             jsr     $8276.l
00CD52: 3F3C002B                 move.w  #$2b, -(A7)
00CD56: 4EB80AEE                 jsr     $aee.w
00CD5A: 544F                     addq.w  #2, A7
00CD5C: 6000FBA6                 bra     $c904

; Code interval begins at 0x00cdc4
00CDC4: 51ED06EC                 sf      ($6ec,A5)
00CDC8: 7200                     moveq   #$0, D1
00CDCA: 302A002C                 move.w  ($2c,A2), D0
00CDCE: 0C400003                 cmpi.w  #$3, D0
00CDD2: 6604                     bne     $cdd8
00CDD4: 7201                     moveq   #$1, D1
00CDD6: 6012                     bra     $cdea
00CDD8: 0C400006                 cmpi.w  #$6, D0
00CDDC: 6604                     bne     $cde2
00CDDE: 7202                     moveq   #$2, D1
00CDE0: 6008                     bra     $cdea
00CDE2: 0C400009                 cmpi.w  #$9, D0
00CDE6: 6602                     bne     $cdea
00CDE8: 7203                     moveq   #$3, D1
00CDEA: 1B4106EC                 move.b  D1, ($6ec,A5)
00CDEE: 4E75                     rts

; Code interval begins at 0x00d3f6
00D3F6: 3F3C0001                 move.w  #$1, -(A7)
00D3FA: 4EB80974                 jsr     $974.w
00D3FE: 544F                     addq.w  #2, A7
00D400: 4A10                     tst.b   (A0)
00D402: 6BF2                     bmi     $d3f6
00D404: 4A68000A                 tst.w   ($a,A0)
00D408: 6EEC                     bgt     $d3f6
00D40A: 4E75                     rts
00D40C: 3F3C009E                 move.w  #$9e, -(A7)
00D410: 4EB81886                 jsr     $1886.w
00D414: 548F                     addq.l  #2, A7
00D416: 3F3C0089                 move.w  #$89, -(A7)
00D41A: 4EB81886                 jsr     $1886.w
00D41E: 548F                     addq.l  #2, A7
00D420: 4E75                     rts
00D422: 3F3C009E                 move.w  #$9e, -(A7)
00D426: 4EB81A4E                 jsr     $1a4e.w
00D42A: 548F                     addq.l  #2, A7
00D42C: 3F3C0089                 move.w  #$89, -(A7)
00D430: 4EB81A4E                 jsr     $1a4e.w
00D434: 548F                     addq.l  #2, A7
00D436: 4E75                     rts

; ROM DATA 0x00cc02..0x00cc08 exclusive: Drie persoonlijke-doelpunt-aankondigingen
; SHA256 9903f78bbe8832810304413b4f01f9b09933849d219a758bf6429b732a262773
00CC02: 001400150016                     dc.w $0014, $0015, $0016

; ROM DATA 0x00cc08..0x00cc14 exclusive: Reactiewoorden per scoreverschil
; SHA256 a83c6eb89f6f4403fb25c10d0157ce7420fc41b5142027232bca4fc5cb7e9b4e
00CC08: 020502030406040504030406         dc.w $0205, $0203, $0406, $0405, $0403, $0406

; ROM DATA 0x00cd60..0x00cd64 exclusive: Eigen-doelpuntreacties per scorepariteit
; SHA256 ad92b28d8da84f5203a45f1e117276ef4a78209a93fb317193ca2cc5464cb9d3
00CD60: 02030205                         dc.w $0203, $0205
