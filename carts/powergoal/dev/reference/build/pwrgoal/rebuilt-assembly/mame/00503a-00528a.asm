00503A: 48E7 0140      movem.l D7/A1, -(A7)
00503E: 7E09           moveq   #$9, D7
005040: 4A51           tst.w   (A1)
005042: 6608           bne     $504c
005044: 337C FFFF 0086 move.w  #$ffff, ($86,A1)
00504A: 6016           bra     $5062
00504C: 4CA9 0003 0006 movem.w ($6,A1), D0-D1
005052: 9042           sub.w   D2, D0
005054: 9243           sub.w   D3, D1
005056: C1C0           muls.w  D0, D0
005058: C3C1           muls.w  D1, D1
00505A: D081           add.l   D1, D0
00505C: 4840           swap    D0
00505E: 3340 0086      move.w  D0, ($86,A1)
005062: 43E9 0100      lea     ($100,A1), A1
005066: 51CF FFD8      dbra    D7, $5040
00506A: 4CDF 0280      movem.l (A7)+, D7/A1
00506E: 4E75           rts
005070: 61C8           bsr     $503a
005072: 2F09           move.l  A1, -(A7)
005074: 70FF           moveq   #-$1, D0
005076: 2049           movea.l A1, A0
005078: 7208           moveq   #$8, D1
00507A: 4A51           tst.w   (A1)
00507C: 6F0C           ble     $508a
00507E: B069 0086      cmp.w   ($86,A1), D0
005082: 6306           bls     $508a
005084: 2049           movea.l A1, A0
005086: 3029 0086      move.w  ($86,A1), D0
00508A: 43E9 0100      lea     ($100,A1), A1
00508E: 51C9 FFEA      dbra    D1, $507a
005092: 4A50           tst.w   (A0)
005094: 225F           movea.l (A7)+, A1
005096: 4E75           rts
005098: 3B7C 0009 FC92 move.w  #$9, (-$36e,A5)
00509E: 48E7 0330      movem.l D6-D7/A2-A3, -(A7)
0050A2: 3E00           move.w  D0, D7
0050A4: 6194           bsr     $503a
0050A6: 7C00           moveq   #$0, D6
0050A8: 47ED FC66      lea     (-$39a,A5), A3
0050AC: 45D1           lea     (A1), A2
0050AE: 6002           bra     $50b2
0050B0: 43D2           lea     (A2), A1
0050B2: 41D2           lea     (A2), A0
0050B4: 70FF           moveq   #-$1, D0
0050B6: 322D FC92      move.w  (-$36e,A5), D1
0050BA: 4A51           tst.w   (A1)
0050BC: 6F0C           ble     $50ca
0050BE: B069 0086      cmp.w   ($86,A1), D0
0050C2: 6306           bls     $50ca
0050C4: 41D1           lea     (A1), A0
0050C6: 3029 0086      move.w  ($86,A1), D0
0050CA: 43E9 0100      lea     ($100,A1), A1
0050CE: 51C9 FFEA      dbra    D1, $50ba
0050D2: 4A50           tst.w   (A0)
0050D4: 6F04           ble     $50da
0050D6: 26C8           move.l  A0, (A3)+
0050D8: 5206           addq.b  #1, D6
0050DA: 72FF           moveq   #-$1, D1
0050DC: 3141 0086      move.w  D1, ($86,A0)
0050E0: 51CF FFCE      dbra    D7, $50b0
0050E4: 3006           move.w  D6, D0
0050E6: 3B40 FC92      move.w  D0, (-$36e,A5)
0050EA: 4CDF 0CC0      movem.l (A7)+, D6-D7/A2-A3
0050EE: 4E75           rts
0050F0: 4A6A 0078      tst.w   ($78,A2)
0050F4: 6B00 00BC      bmi     $51b2
0050F8: 0C6A 00C0 0080 cmpi.w  #$c0, ($80,A2)
0050FE: 6200 00B2      bhi     $51b2
005102: 206A 007A      movea.l ($7a,A2), A0
005106: 0828 0005 0001 btst    #$5, ($1,A0)
00510C: 6600 00A4      bne     $51b2
005110: 082A 0006 0001 btst    #$6, ($1,A2)
005116: 660A           bne     $5122
005118: 0828 0006 0001 btst    #$6, ($1,A0)
00511E: 6700 008E      beq     $51ae
005122: 0C6A 0080 0080 cmpi.w  #$80, ($80,A2)
005128: 6300 0012      bls     $513c
00512C: 0C6A 0014 0088 cmpi.w  #$14, ($88,A2)
005132: 637A           bls     $51ae
005134: 357C 0014 0088 move.w  #$14, ($88,A2)
00513A: 6072           bra     $51ae
00513C: 0C6A 0050 0080 cmpi.w  #$50, ($80,A2)
005142: 623A           bhi     $517e
005144: 302A 007E      move.w  ($7e,A2), D0
005148: 3200           move.w  D0, D1
00514A: 922A 005D      sub.b   ($5d,A2), D1
00514E: 0C01 0020      cmpi.b  #$20, D1
005152: 6408           bcc     $515c
005154: 0600 0020      addi.b  #$20, D0
005158: 9001           sub.b   D1, D0
00515A: 600C           bra     $5168
00515C: 0C01 00E0      cmpi.b  #-$20, D1
005160: 6306           bls     $5168
005162: 0400 0020      subi.b  #$20, D0
005166: 9001           sub.b   D1, D0
005168: 0600 0080      addi.b  #-$80, D0
00516C: 7254           moveq   #$54, D1
00516E: 926A 0080      sub.w   ($80,A2), D1
005172: 4EB8 2062      jsr     $2062.w
005176: D16A 0006      add.w   D0, ($6,A2)
00517A: D36A 0008      add.w   D1, ($8,A2)
00517E: 0C6A 0002 0088 cmpi.w  #$2, ($88,A2)
005184: 6306           bls     $518c
005186: 357C 0002 0088 move.w  #$2, ($88,A2)
00518C: 082A 0006 0001 btst    #$6, ($1,A2)
005192: 661A           bne     $51ae
005194: 3028 005C      move.w  ($5c,A0), D0
005198: 906A 005C      sub.w   ($5c,A2), D0
00519C: 0600 00B0      addi.b  #-$50, D0
0051A0: 0C00 0060      cmpi.b  #$60, D0
0051A4: 6204           bhi     $51aa
0051A6: 7003           moveq   #$3, D0
0051A8: 4E75           rts
0051AA: 7002           moveq   #$2, D0
0051AC: 4E75           rts
0051AE: 7001           moveq   #$1, D0
0051B0: 4E75           rts
0051B2: 7000           moveq   #$0, D0
0051B4: 4E75           rts
0051B6: 3240           movea.w D0, A1
0051B8: 4EBA 0060      jsr     ($60,PC) ; ($521a)
0051BC: 6758           beq     $5216
0051BE: 4A68 000A      tst.w   ($a,A0)
0051C2: 6652           bne     $5216
0051C4: 0828 0006 0001 btst    #$6, ($1,A0)
0051CA: 660A           bne     $51d6
0051CC: 6048           bra     $5216
0051CE: 3240           movea.w D0, A1
0051D0: 4EBA 0048      jsr     ($48,PC) ; ($521a)
0051D4: 6740           beq     $5216
0051D6: 0828 0005 0001 btst    #$5, ($1,A0)
0051DC: 6638           bne     $5216
0051DE: 3009           move.w  A1, D0
0051E0: 6B10           bmi     $51f2
0051E2: 322A 005E      move.w  ($5e,A2), D1
0051E6: 3141 005C      move.w  D1, ($5c,A0)
0051EA: 0601 0080      addi.b  #-$80, D1
0051EE: 3141 005E      move.w  D1, ($5e,A0)
0051F2: 0050 C000      ori.w   #$c000, (A0)
0051F6: 3228 003C      move.w  ($3c,A0), D1
0051FA: 0240 7FFF      andi.w  #$7fff, D0
0051FE: 01C1           bset    D0, D1
005200: 3141 003C      move.w  D1, ($3c,A0)
005204: 214A 0082      move.l  A2, ($82,A0)
005208: 3F28 0022      move.w  ($22,A0), -(A7)
00520C: 4EB8 0B8A      jsr     $b8a.w
005210: 544F           addq.w  #2, A7
005212: 70FF           moveq   #-$1, D0
005214: 4E75           rts
005216: 7000           moveq   #$0, D0
005218: 4E75           rts
00521A: 4A6A 0078      tst.w   ($78,A2)
00521E: 6B2C           bmi     $524c
005220: 3041           movea.w D1, A0
005222: 302A 007E      move.w  ($7e,A2), D0
005226: 906A 005E      sub.w   ($5e,A2), D0
00522A: 322A 0080      move.w  ($80,A2), D1
00522E: 4EB8 2062      jsr     $2062.w
005232: 9048           sub.w   A0, D0
005234: D042           add.w   D2, D0
005236: D442           add.w   D2, D2
005238: B042           cmp.w   D2, D0
00523A: 6210           bhi     $524c
00523C: D243           add.w   D3, D1
00523E: D643           add.w   D3, D3
005240: B243           cmp.w   D3, D1
005242: 6208           bhi     $524c
005244: 206A 007A      movea.l ($7a,A2), A0
005248: 70FF           moveq   #-$1, D0
00524A: 4E75           rts
00524C: 7000           moveq   #$0, D0
00524E: 4E75           rts
005250: 302D 3B52      move.w  ($3b52,A5), D0
005254: 906A 000A      sub.w   ($a,A2), D0
005258: 6B2C           bmi     $5286
00525A: B044           cmp.w   D4, D0
00525C: 6228           bhi     $5286
00525E: 3041           movea.w D1, A0
005260: 302A 0070      move.w  ($70,A2), D0
005264: 906A 005E      sub.w   ($5e,A2), D0
005268: 322A 0072      move.w  ($72,A2), D1
00526C: 4EB8 2062      jsr     $2062.w
005270: 9048           sub.w   A0, D0
005272: D042           add.w   D2, D0
005274: D442           add.w   D2, D2
005276: B042           cmp.w   D2, D0
005278: 620C           bhi     $5286
00527A: D243           add.w   D3, D1
00527C: D643           add.w   D3, D3
00527E: B243           cmp.w   D3, D1
005280: 6204           bhi     $5286
005282: 70FF           moveq   #-$1, D0
005284: 4E75           rts
005286: 7000           moveq   #$0, D0
005288: 4E75           rts
