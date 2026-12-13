02C2BE: 7E03           moveq   #$3, D7
02C2C0: 6012           bra     $2c2d4
02C2C2: 7E05           moveq   #$5, D7
02C2C4: 600E           bra     $2c2d4
02C2C6: 7E06           moveq   #$6, D7
02C2C8: 600A           bra     $2c2d4
02C2CA: 7E09           moveq   #$9, D7
02C2CC: 6006           bra     $2c2d4
02C2CE: 7E0A           moveq   #$a, D7
02C2D0: 6002           bra     $2c2d4
02C2D2: 7E0C           moveq   #$c, D7
02C2D4: 4A6A 0024      tst.w   ($24,A2)
02C2D8: 6B00 022E      bmi     $2c508
02C2DC: 4A2A 0018      tst.b   ($18,A2)
02C2E0: 6736           beq     $2c318
02C2E2: 6000 0100      bra     $2c3e4
02C2E6: 7E07           moveq   #$7, D7
02C2E8: 600A           bra     $2c2f4
02C2EA: 7E0B           moveq   #$b, D7
02C2EC: 6006           bra     $2c2f4
02C2EE: 7E0D           moveq   #$d, D7
02C2F0: 6002           bra     $2c2f4
02C2F2: 7E0E           moveq   #$e, D7
02C2F4: 4A6A 0024      tst.w   ($24,A2)
02C2F8: 6B00 020E      bmi     $2c508
02C2FC: 4A2A 0018      tst.b   ($18,A2)
02C300: 6716           beq     $2c318
02C302: 6000 00E0      bra     $2c3e4
02C306: 7E0F           moveq   #$f, D7
02C308: 4A6A 0024      tst.w   ($24,A2)
02C30C: 6B00 01FA      bmi     $2c508
02C310: 4A2A 0018      tst.b   ($18,A2)
02C314: 6600 00CE      bne     $2c3e4
02C318: 4A2D 3B48      tst.b   ($3b48,A5)
02C31C: 6A76           bpl     $2c394
02C31E: 302A 0050      move.w  ($50,A2), D0
02C322: 7203           moveq   #$3, D1
02C324: 0107           btst    D0, D7
02C326: 660A           bne     $2c332
02C328: 5240           addq.w  #1, D0
02C32A: 0240 0003      andi.w  #$3, D0
02C32E: 51C9 FFF4      dbra    D1, $2c324
02C332: 3540 0050      move.w  D0, ($50,A2)
02C336: EF48           lsl.w   #7, D0
02C338: 41F5 0120 3C48 lea     ($3c48,A5,D0.w), A0
02C33E: 4A68 0006      tst.w   ($6,A0)
02C342: 6B28           bmi     $2c36c
02C344: 2668 0008      movea.l ($8,A0), A3
02C348: B7ED 1B8A      cmpa.l  ($1b8a,A5), A3
02C34C: 660C           bne     $2c35a
02C34E: 4A2B 0001      tst.b   ($1,A3)
02C352: 6A2C           bpl     $2c380
02C354: 4EBA 01A2      jsr     ($1a2,PC) ; ($2c4f8)
02C358: 602A           bra     $2c384
02C35A: 317C FFFF 0006 move.w  #$ffff, ($6,A0)
02C360: 377C FFFF 006E move.w  #$ffff, ($6e,A3)
02C366: 08AB 0007 0001 bclr    #$7, ($1,A3)
02C36C: 266D 1B8A      movea.l ($1b8a,A5), A3
02C370: 302B 006E      move.w  ($6e,A3), D0
02C374: 6B0A           bmi     $2c380
02C376: 206B 006A      movea.l ($6a,A3), A0
02C37A: 3568 0004 0050 move.w  ($4,A0), ($50,A2)
02C380: 4EBA 0156      jsr     ($156,PC) ; ($2c4d8)
02C384: 302A 0050      move.w  ($50,A2), D0
02C388: 5240           addq.w  #1, D0
02C38A: 0240 0003      andi.w  #$3, D0
02C38E: 7202           moveq   #$2, D1
02C390: 6000 00CE      bra     $2c460
02C394: 302A 0050      move.w  ($50,A2), D0
02C398: 7203           moveq   #$3, D1
02C39A: 5240           addq.w  #1, D0
02C39C: 0240 0003      andi.w  #$3, D0
02C3A0: 0107           btst    D0, D7
02C3A2: 6608           bne     $2c3ac
02C3A4: 51C9 FFF4      dbra    D1, $2c39a
02C3A8: 6000 015E      bra     $2c508
02C3AC: 3200           move.w  D0, D1
02C3AE: EF49           lsl.w   #7, D1
02C3B0: 41F5 1120 3C48 lea     ($3c48,A5,D1.w), A0
02C3B6: 4A68 0006      tst.w   ($6,A0)
02C3BA: 6B16           bmi     $2c3d2
02C3BC: 2668 0008      movea.l ($8,A0), A3
02C3C0: 317C FFFF 0006 move.w  #$ffff, ($6,A0)
02C3C6: 377C FFFF 006E move.w  #$ffff, ($6e,A3)
02C3CC: 08AB 0007 0001 bclr    #$7, ($1,A3)
02C3D2: 266A 003C      movea.l ($3c,A2), A3
02C3D6: 4EBA 0106      jsr     ($106,PC) ; ($2c4de)
02C3DA: 5240           addq.w  #1, D0
02C3DC: 0240 0003      andi.w  #$3, D0
02C3E0: 7202           moveq   #$2, D1
02C3E2: 607C           bra     $2c460
02C3E4: 0C6D 0003 0090 cmpi.w  #$3, ($90,A5)
02C3EA: 6606           bne     $2c3f2
02C3EC: 4A6D 06D6      tst.w   ($6d6,A5)
02C3F0: 6618           bne     $2c40a
02C3F2: 082D 0006 F7B5 btst    #$6, (-$84b,A5)
02C3F8: 6760           beq     $2c45a
02C3FA: 266A 004C      movea.l ($4c,A2), A3
02C3FE: D6FC 0A00      adda.w  #$a00, A3
02C402: 0C6B 0580 0072 cmpi.w  #$580, ($72,A3)
02C408: 6250           bhi     $2c45a
02C40A: 302A 0050      move.w  ($50,A2), D0
02C40E: 7203           moveq   #$3, D1
02C410: 0107           btst    D0, D7
02C412: 660A           bne     $2c41e
02C414: 5240           addq.w  #1, D0
02C416: 0240 0003      andi.w  #$3, D0
02C41A: 51C9 FFF4      dbra    D1, $2c410
02C41E: 3540 0050      move.w  D0, ($50,A2)
02C422: EF48           lsl.w   #7, D0
02C424: 41F5 0120 3C48 lea     ($3c48,A5,D0.w), A0
02C42A: 4A68 0006      tst.w   ($6,A0)
02C42E: 6B10           bmi     $2c440
02C430: 2668 0008      movea.l ($8,A0), A3
02C434: 377C FFFF 006E move.w  #$ffff, ($6e,A3)
02C43A: 08AB 0007 0001 bclr    #$7, ($1,A3)
02C440: 266A 004C      movea.l ($4c,A2), A3
02C444: D6FC 0A00      adda.w  #$a00, A3
02C448: 4EBA 008E      jsr     ($8e,PC) ; ($2c4d8)
02C44C: 302A 0050      move.w  ($50,A2), D0
02C450: 5240           addq.w  #1, D0
02C452: 0240 0003      andi.w  #$3, D0
02C456: 7202           moveq   #$2, D1
02C458: 6006           bra     $2c460
02C45A: 302A 0050      move.w  ($50,A2), D0
02C45E: 7203           moveq   #$3, D1
02C460: 0107           btst    D0, D7
02C462: 6766           beq     $2c4ca
02C464: 3400           move.w  D0, D2
02C466: EF4A           lsl.w   #7, D2
02C468: 41F5 2120 3C48 lea     ($3c48,A5,D2.w), A0
02C46E: 4A68 0006      tst.w   ($6,A0)
02C472: 6B34           bmi     $2c4a8
02C474: 2668 0008      movea.l ($8,A0), A3
02C478: 3428 0004      move.w  ($4,A0), D2
02C47C: B46B 006E      cmp.w   ($6e,A3), D2
02C480: 6620           bne     $2c4a2
02C482: 4A2B 0001      tst.b   ($1,A3)
02C486: 6A0E           bpl     $2c496
02C488: 4A68 002C      tst.w   ($2c,A0)
02C48C: 6A38           bpl     $2c4c6
02C48E: 0C6B 01E0 0072 cmpi.w  #$1e0, ($72,A3)
02C494: 6330           bls     $2c4c6
02C496: 377C FFFF 006E move.w  #$ffff, ($6e,A3)
02C49C: 08AB 0007 0001 bclr    #$7, ($1,A3)
02C4A2: 317C FFFF 0006 move.w  #$ffff, ($6,A0)
02C4A8: 47EA 003C      lea     ($3c,A2), A3
02C4AC: 7603           moveq   #$3, D3
02C4AE: 4A33 0152 006E tst.b   ([A3],$6e)
02C4B4: 6B08           bmi     $2c4be
02C4B6: 588B           addq.l  #4, A3
02C4B8: 51CB FFF4      dbra    D3, $2c4ae
02C4BC: 600C           bra     $2c4ca
02C4BE: 2653           movea.l (A3), A3
02C4C0: 4EBA 0016      jsr     ($16,PC) ; ($2c4d8)
02C4C4: 6004           bra     $2c4ca
02C4C6: 4EBA 0030      jsr     ($30,PC) ; ($2c4f8)
02C4CA: 5240           addq.w  #1, D0
02C4CC: 0240 0003      andi.w  #$3, D0
02C4D0: 51C9 FF8E      dbra    D1, $2c460
02C4D4: 6000 0032      bra     $2c508
02C4D8: 08EB 0007 0001 bset    #$7, ($1,A3)
02C4DE: 214B 0008      move.l  A3, ($8,A0)
02C4E2: 316B 0024 0006 move.w  ($24,A3), ($6,A0)
02C4E8: 3768 0004 006E move.w  ($4,A0), ($6e,A3)
02C4EE: 2748 006A      move.l  A0, ($6a,A3)
02C4F2: 317C 0024 002C move.w  #$24, ($2c,A0)
02C4F8: 2750 0028      move.l  (A0), ($28,A3)
02C4FC: 4A68 002C      tst.w   ($2c,A0)
02C500: 6B04           bmi     $2c506
02C502: 5368 002C      subq.w  #1, ($2c,A0)
02C506: 4E75           rts
