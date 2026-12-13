00C904: 50ED 083B           st      ($83b,A5)
00C908: 302D 06D2           move.w  ($6d2,A5), D0
00C90C: 3F3C 0001           move.w  #$1, -(A7)
00C910: 4EB8 0974           jsr     $974.w
00C914: 544F                addq.w  #2, A7
00C916: B06D 06DE           cmp.w   ($6de,A5), D0
00C91A: 6EF0                bgt     $c90c
00C91C: 3F3C 0001           move.w  #$1, -(A7)
00C920: 4EB8 0974           jsr     $974.w
00C924: 544F                addq.w  #2, A7
00C926: 4A6D 06C4           tst.w   ($6c4,A5)
00C92A: 66F0                bne     $c91c
00C92C: 08AD 0007 2DC8      bclr    #$7, ($2dc8,A5)
00C932: 08AD 0000 2E05      bclr    #$0, ($2e05,A5)
00C938: 426D 2E06           clr.w   ($2e06,A5)
00C93C: 3F2D 2DEA           move.w  ($2dea,A5), -(A7)
00C940: 4EB8 0B8A           jsr     $b8a.w
00C944: 544F                addq.w  #2, A7
00C946: 08AD 0007 38C8      bclr    #$7, ($38c8,A5)
00C94C: 08AD 0000 3905      bclr    #$0, ($3905,A5)
00C952: 426D 3906           clr.w   ($3906,A5)
00C956: 3F2D 38EA           move.w  ($38ea,A5), -(A7)
00C95A: 4EB8 0B8A           jsr     $b8a.w
00C95E: 544F                addq.w  #2, A7
00C960: 302D 39CA           move.w  ($39ca,A5), D0
00C964: 906D 3A4A           sub.w   ($3a4a,A5), D0
00C968: 6708                beq     $c972
00C96A: 5DED 06E0           slt     ($6e0,A5)
00C96E: 5EED 06E1           sgt     ($6e1,A5)
00C972: 50ED 033B           st      ($33b,A5)
00C976: 246D 1B8A           movea.l ($1b8a,A5), A2
00C97A: 7009                moveq   #$9, D0
00C97C: 0812 0000           btst    #$0, (A2)
00C980: 6702                beq     $c984
00C982: 4440                neg.w   D0
00C984: 4EB9 0000 8256      jsr     $8256.l
00C98A: 3F3C 0050           move.w  #$50, -(A7)
00C98E: 4EB8 0974           jsr     $974.w
00C992: 544F                addq.w  #2, A7
00C994: 08ED 0001 3AC9      bset    #$1, ($3ac9,A5)
00C99A: 3F3C 0024           move.w  #$24, -(A7)
00C99E: 4EB8 0B8A           jsr     $b8a.w
00C9A2: 544F                addq.w  #2, A7
00C9A4: 4EB9 0000 8276      jsr     $8276.l
00C9AA: 3F2A 0022           move.w  ($22,A2), -(A7)
00C9AE: 4EB8 0B8A           jsr     $b8a.w
00C9B2: 544F                addq.w  #2, A7
00C9B4: 640C                bcc     $c9c2
00C9B6: 3F3C 0001           move.w  #$1, -(A7)
00C9BA: 4EB8 0974           jsr     $974.w
00C9BE: 544F                addq.w  #2, A7
00C9C0: 60E8                bra     $c9aa
00C9C2: 50ED 0836           st      ($836,A5)
00C9C6: 4EF8 0B18           jmp     $b18.w
00C9CA: 50ED 015D           st      ($15d,A5)
00C9CE: 426D 06DE           clr.w   ($6de,A5)
00C9D2: 426D 06D4           clr.w   ($6d4,A5)
00C9D6: 2B6D 06E0 06E2      move.l  ($6e0,A5), ($6e2,A5)
00C9DC: 246D 1B8A           movea.l ($1b8a,A5), A2
00C9E0: 4EB9 0002 B288      jsr     $2b288.l
00C9E6: 47ED 2EC8           lea     ($2ec8,A5), A3
00C9EA: 49ED 23C8           lea     ($23c8,A5), A4
00C9EE: 0812 0000           btst    #$0, (A2)
00C9F2: 57ED 1B9E           seq     ($1b9e,A5)
00C9F6: 6702                beq     $c9fa
00C9F8: C74C                exg     A3, A4
00C9FA: 0812 0000           btst    #$0, (A2)
00C9FE: 56C0                sne     D0
00CA00: 122D 3B4E           move.b  ($3b4e,A5), D1
00CA04: B300                eor.b   D1, D0
00CA06: 6A00 020C           bpl     $cc14
00CA0A: 206A 0066           movea.l ($66,A2), A0
00CA0E: 526A 002C           addq.w  #1, ($2c,A2)
00CA12: 5268 0002           addq.w  #1, ($2,A0)
00CA16: 226A 006A           movea.l ($6a,A2), A1
00CA1A: 2009                move.l  A1, D0
00CA1C: 6704                beq     $ca22
00CA1E: 5269 0012           addq.w  #1, ($12,A1)
00CA22: 4EB9 0002 C6FE      jsr     $2c6fe.l
00CA28: 4EBA 039A           jsr     ($39a,PC) ; ($cdc4)
00CA2C: 4A2D 06EC           tst.b   ($6ec,A5)
00CA30: 660A                bne     $ca3c
00CA32: 082D 0001 3B48      btst    #$1, ($3b48,A5)
00CA38: 56ED 06EC           sne     ($6ec,A5)
00CA3C: 082D 0000 3B48      btst    #$0, ($3b48,A5)
00CA42: 56ED 06ED           sne     ($6ed,A5)
00CA46: 670A                beq     $ca52
00CA48: 3F3C 001E           move.w  #$1e, -(A7)
00CA4C: 4EB8 0974           jsr     $974.w
00CA50: 544F                addq.w  #2, A7
00CA52: 41ED 06C2           lea     ($6c2,A5), A0
00CA56: 7001                moveq   #$1, D0
00CA58: 7203                moveq   #$3, D1
00CA5A: 342D 39CA           move.w  ($39ca,A5), D2
00CA5E: 362D 3A4A           move.w  ($3a4a,A5), D3
00CA62: 0202 0001           andi.b  #$1, D2
00CA66: 0203 0001           andi.b  #$1, D3
00CA6A: 0812 0000           btst    #$0, (A2)
00CA6E: 6702                beq     $ca72
00CA70: C141                exg     D0, D1
00CA72: D002                add.b   D2, D0
00CA74: D203                add.b   D3, D1
00CA76: 10C0                move.b  D0, (A0)+
00CA78: 10C1                move.b  D1, (A0)+
00CA7A: 3F3C 002A           move.w  #$2a, -(A7)
00CA7E: 4EB8 1886           jsr     $1886.w
00CA82: 548F                addq.l  #2, A7
00CA84: 4EBA 0986           jsr     ($986,PC) ; ($d40c)
00CA88: 701E                moveq   #$1e, D0
00CA8A: 0812 0000           btst    #$0, (A2)
00CA8E: 6702                beq     $ca92
00CA90: 4440                neg.w   D0
00CA92: 4EB9 0000 8256      jsr     $8256.l
00CA98: 3F3C 000A           move.w  #$a, -(A7)
00CA9C: 4EB8 0974           jsr     $974.w
00CAA0: 544F                addq.w  #2, A7
00CAA2: 51ED 083B           sf      ($83b,A5)
00CAA6: 3F3C 0014           move.w  #$14, -(A7)
00CAAA: 4EB8 0974           jsr     $974.w
00CAAE: 544F                addq.w  #2, A7
00CAB0: 2B4A 012A           move.l  A2, ($12a,A5)
00CAB4: 08ED 0007 013E      bset    #$7, ($13e,A5)
00CABA: 41D4                lea     (A4), A0
00CABC: 43ED 06F2           lea     ($6f2,A5), A1
00CAC0: 3E3C 000A           move.w  #$a, D7
00CAC4: 4EB9 0001 08AA      jsr     $108aa.l
00CACA: 6714                beq     $cae0
00CACC: 3B40 06F0           move.w  D0, ($6f0,A5)
00CAD0: 2F3C 0000 CD64      move.l  #$cd64, -(A7)
00CAD6: 3F3C 0007           move.w  #$7, -(A7)
00CADA: 4EB8 0A8A           jsr     $a8a.w
00CADE: 5C4F                addq.w  #6, A7
00CAE0: 41D3                lea     (A3), A0
00CAE2: 43ED 0736           lea     ($736,A5), A1
00CAE6: 7E0C                moveq   #$c, D7
00CAE8: 4EB9 0001 08A4      jsr     $108a4.l
00CAEE: 6714                beq     $cb04
00CAF0: 3B40 0734           move.w  D0, ($734,A5)
00CAF4: 2F3C 0000 CD76      move.l  #$cd76, -(A7)
00CAFA: 3F3C 0007           move.w  #$7, -(A7)
00CAFE: 4EB8 0A8A           jsr     $a8a.w
00CB02: 5C4F                addq.w  #6, A7
00CB04: 204A                movea.l A2, A0
00CB06: 4EBA 08F8           jsr     ($8f8,PC) ; ($d400)
00CB0A: 08EA 0000 003D      bset    #$0, ($3d,A2)
00CB10: 357C 0009 003E      move.w  #$9, ($3e,A2)
00CB16: 3F2A 0022           move.w  ($22,A2), -(A7)
00CB1A: 4EB8 0B8A           jsr     $b8a.w
00CB1E: 544F                addq.w  #2, A7
00CB20: 640C                bcc     $cb2e
00CB22: 3F3C 0001           move.w  #$1, -(A7)
00CB26: 4EB8 0974           jsr     $974.w
00CB2A: 544F                addq.w  #2, A7
00CB2C: 60E8                bra     $cb16
00CB2E: 4EB9 0000 8276      jsr     $8276.l
00CB34: 4EB9 0001 4604      jsr     $14604.l
00CB3A: 50ED 06EB           st      ($6eb,A5)
00CB3E: 4879 0000 C636      pea     $c636.l
00CB44: 4EB8 0B7E           jsr     $b7e.w
00CB48: 584F                addq.w  #4, A7
00CB4A: 3F3C 0035           move.w  #$35, -(A7)
00CB4E: 4EB8 0A80           jsr     $a80.w
00CB52: 544F                addq.w  #2, A7
00CB54: 4A2D 06EC           tst.b   ($6ec,A5)
00CB58: 6E16                bgt     $cb70
00CB5A: 7022                moveq   #$22, D0
00CB5C: 0812 0000           btst    #$0, (A2)
00CB60: 6702                beq     $cb64
00CB62: 4440                neg.w   D0
00CB64: 4EB9 0000 8256      jsr     $8256.l
00CB6A: 4EB9 0000 8276      jsr     $8276.l
00CB70: 7000                moveq   #$0, D0
00CB72: 102D 06EC           move.b  ($6ec,A5), D0
00CB76: 6F1C                ble     $cb94
00CB78: 5340                subq.w  #1, D0
00CB7A: 303B 0320 0086      move.w  ($86,PC,D0.w*2), D0
00CB80: 0812 0000           btst    #$0, (A2)
00CB84: 6702                beq     $cb88
00CB86: 4440                neg.w   D0
00CB88: 4EB9 0000 8256      jsr     $8256.l
00CB8E: 4EB9 0000 8276      jsr     $8276.l
00CB94: 41FA 0072           lea     ($72,PC) ; ($cc08), A0
00CB98: 6602                bne     $cb9c
00CB9A: 5C48                addq.w  #6, A0
00CB9C: 302D 39CA           move.w  ($39ca,A5), D0
00CBA0: 322D 3A4A           move.w  ($3a4a,A5), D1
00CBA4: 0812 0000           btst    #$0, (A2)
00CBA8: 6702                beq     $cbac
00CBAA: C141                exg     D0, D1
00CBAC: 9041                sub.w   D1, D0
00CBAE: 6E04                bgt     $cbb4
00CBB0: 7000                moveq   #$0, D0
00CBB2: 6008                bra     $cbbc
00CBB4: 5340                subq.w  #1, D0
00CBB6: 0240 0001           andi.w  #$1, D0
00CBBA: 5240                addq.w  #1, D0
00CBBC: 3030 0200           move.w  (A0,D0.w*2), D0
00CBC0: 7401                moveq   #$1, D2
00CBC2: 0812 0000           btst    #$0, (A2)
00CBC6: 6704                beq     $cbcc
00CBC8: E158                rol.w   #8, D0
00CBCA: 6002                bra     $cbce
00CBCC: 4842                swap    D2
00CBCE: 3B40 06C4           move.w  D0, ($6c4,A5)
00CBD2: 41ED 06E0           lea     ($6e0,A5), A0
00CBD6: 4A30 2000           tst.b   (A0,D2.w)
00CBDA: 670C                beq     $cbe8
00CBDC: 1BBC 0004 2120 06C4 move.b  #$4, ($6c4,A5,D2.w)
00CBE4: 51F0 2000           sf      (A0,D2.w)
00CBE8: 3F3C 002B           move.w  #$2b, -(A7)
00CBEC: 4EB8 0AEE           jsr     $aee.w
00CBF0: 544F                addq.w  #2, A7
00CBF2: 2F0A                move.l  A2, -(A7)
00CBF4: 3F3C 002C           move.w  #$2c, -(A7)
00CBF8: 4EB8 0AEE           jsr     $aee.w
00CBFC: 5C4F                addq.w  #6, A7
00CBFE: 6000 FD04           bra     $c904
