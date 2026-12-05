00CC14: 0812 0000           btst    #$0, (A2)
00CC18: 56ED 1B9E           sne     ($1b9e,A5)
00CC1C: 41ED 39C8           lea     ($39c8,A5), A0
00CC20: 43ED 3A48           lea     ($3a48,A5), A1
00CC24: 0812 0000           btst    #$0, (A2)
00CC28: 6602                bne     $cc2c
00CC2A: C149                exg     A0, A1
00CC2C: 5268 0002           addq.w  #1, ($2,A0)
00CC30: 4EB9 0002 C6FE      jsr     $2c6fe.l
00CC36: 41ED 06C2           lea     ($6c2,A5), A0
00CC3A: 7003                moveq   #$3, D0
00CC3C: 7201                moveq   #$1, D1
00CC3E: 342D 39CA           move.w  ($39ca,A5), D2
00CC42: 362D 3A4A           move.w  ($3a4a,A5), D3
00CC46: 0202 0001           andi.b  #$1, D2
00CC4A: 0203 0001           andi.b  #$1, D3
00CC4E: 0812 0000           btst    #$0, (A2)
00CC52: 6702                beq     $cc56
00CC54: C141                exg     D0, D1
00CC56: D002                add.b   D2, D0
00CC58: D203                add.b   D3, D1
00CC5A: 10C0                move.b  D0, (A0)+
00CC5C: 10C1                move.b  D1, (A0)+
00CC5E: 302D 39CA           move.w  ($39ca,A5), D0
00CC62: 906D 3A4A           sub.w   ($3a4a,A5), D0
00CC66: 1B40 06E0           move.b  D0, ($6e0,A5)
00CC6A: 4400                neg.b   D0
00CC6C: 1B40 06E1           move.b  D0, ($6e1,A5)
00CC70: 4A32 0162 0066 0016 tst.b   ([$66,A2],$16)
00CC78: 670E                beq     $cc88
00CC7A: 51ED 033B           sf      ($33b,A5)
00CC7E: 3F3C 0088           move.w  #$88, -(A7)
00CC82: 4EB8 1886           jsr     $1886.w
00CC86: 548F                addq.l  #2, A7
00CC88: 701F                moveq   #$1f, D0
00CC8A: 0812 0000           btst    #$0, (A2)
00CC8E: 6602                bne     $cc92
00CC90: 4440                neg.w   D0
00CC92: 4EB9 0000 8256      jsr     $8256.l
00CC98: 3F3C 003C           move.w  #$3c, -(A7)
00CC9C: 4EB8 0974           jsr     $974.w
00CCA0: 544F                addq.w  #2, A7
00CCA2: 2B4A 012A           move.l  A2, ($12a,A5)
00CCA6: 08ED 0007 013E      bset    #$7, ($13e,A5)
00CCAC: 41D4                lea     (A4), A0
00CCAE: 43ED 06F2           lea     ($6f2,A5), A1
00CCB2: 7E0C                moveq   #$c, D7
00CCB4: 4EB9 0001 08A4      jsr     $108a4.l
00CCBA: 6714                beq     $ccd0
00CCBC: 3B40 06F0           move.w  D0, ($6f0,A5)
00CCC0: 2F3C 0000 CD64      move.l  #$cd64, -(A7)
00CCC6: 3F3C 0007           move.w  #$7, -(A7)
00CCCA: 4EB8 0A8A           jsr     $a8a.w
00CCCE: 5C4F                addq.w  #6, A7
00CCD0: 41D3                lea     (A3), A0
00CCD2: 43ED 0736           lea     ($736,A5), A1
00CCD6: 7E0A                moveq   #$a, D7
00CCD8: 4EB9 0001 08AA      jsr     $108aa.l
00CCDE: 6714                beq     $ccf4
00CCE0: 3B40 0734           move.w  D0, ($734,A5)
00CCE4: 2F3C 0000 CD76      move.l  #$cd76, -(A7)
00CCEA: 3F3C 0007           move.w  #$7, -(A7)
00CCEE: 4EB8 0A8A           jsr     $a8a.w
00CCF2: 5C4F                addq.w  #6, A7
00CCF4: 204A                movea.l A2, A0
00CCF6: 4EBA 0708           jsr     ($708,PC) ; ($d400)
00CCFA: 08EA 0000 003D      bset    #$0, ($3d,A2)
00CD00: 357C 000B 003E      move.w  #$b, ($3e,A2)
00CD06: 3F2A 0022           move.w  ($22,A2), -(A7)
00CD0A: 4EB8 0B8A           jsr     $b8a.w
00CD0E: 544F                addq.w  #2, A7
00CD10: 640C                bcc     $cd1e
00CD12: 3F3C 0001           move.w  #$1, -(A7)
00CD16: 4EB8 0974           jsr     $974.w
00CD1A: 544F                addq.w  #2, A7
00CD1C: 60E8                bra     $cd06
00CD1E: 4EB9 0000 8276      jsr     $8276.l
00CD24: 3233 0162 0066 0002 move.w  ([$66,A3],$2), D1
00CD2C: 0241 0001           andi.w  #$1, D1
00CD30: 323B 1320 002E      move.w  ($2e,PC,D1.w*2), D1
00CD36: 7022                moveq   #$22, D0
00CD38: 0812 0000           btst    #$0, (A2)
00CD3C: 6604                bne     $cd42
00CD3E: 4440                neg.w   D0
00CD40: E159                rol.w   #8, D1
00CD42: 3B41 06C4           move.w  D1, ($6c4,A5)
00CD46: 4EB9 0000 8256      jsr     $8256.l
00CD4C: 4EB9 0000 8276      jsr     $8276.l
00CD52: 3F3C 002B           move.w  #$2b, -(A7)
00CD56: 4EB8 0AEE           jsr     $aee.w
00CD5A: 544F                addq.w  #2, A7
00CD5C: 6000 FBA6           bra     $c904
