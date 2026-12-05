01C714: 08D2 0007           bset    #$7, (A2)
01C718: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01C71E: 426A 005A           clr.w   ($5a,A2)
01C722: 0C2E 0040 0003      cmpi.b  #$40, ($3,A6)
01C728: 6E00 050C           bgt     $1cc36
01C72C: 426E 0026           clr.w   ($26,A6)
01C730: E9ED 0041 3B48      bfextu  ($3b48,A5) {1:1}, D0; (2+)
01C736: E9D2 11C1           bfextu  (A2) {7:1}, D1; (2+)
01C73A: 9240                sub.w   D0, D1
01C73C: 6604                bne     $1c742
01C73E: 426E 0024           clr.w   ($24,A6)
01C742: 4A6E 0024           tst.w   ($24,A6)
01C746: 6712                beq     $1c75a
01C748: 4A2E 0033           tst.b   ($33,A6)
01C74C: 660C                bne     $1c75a
01C74E: 102D E860           move.b  (-$17a0,A5), D0
01C752: B02A 0047           cmp.b   ($47,A2), D0
01C756: 6200 086E           bhi     $1cfc6
01C75A: 4A6D FC48           tst.w   (-$3b8,A5)
01C75E: 660A                bne     $1c76a
01C760: 257C 0002 26F2 00F6 move.l  #$226f2, ($f6,A2)
01C768: 601A                bra     $1c784
01C76A: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01C770: 660A                bne     $1c77c
01C772: 257C 0002 26F2 00F6 move.l  #$226f2, ($f6,A2)
01C77A: 6008                bra     $1c784
01C77C: 257C 0002 26F2 00F6 move.l  #$226f2, ($f6,A2)
01C784: 4A6D FC48           tst.w   (-$3b8,A5)
01C788: 660A                bne     $1c794
01C78A: 257C 0002 1F34 00E6 move.l  #$21f34, ($e6,A2)
01C792: 601A                bra     $1c7ae
01C794: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01C79A: 660A                bne     $1c7a6
01C79C: 257C 0002 1F44 00E6 move.l  #$21f44, ($e6,A2)
01C7A4: 6008                bra     $1c7ae
01C7A6: 257C 0002 1F44 00E6 move.l  #$21f44, ($e6,A2)
01C7AE: 4A6E 0024           tst.w   ($24,A6)
01C7B2: 6632                bne     $1c7e6
01C7B4: 426A 000A           clr.w   ($a,A2)
01C7B8: 4A6D FC48           tst.w   (-$3b8,A5)
01C7BC: 660A                bne     $1c7c8
01C7BE: 257C 0002 18AC 00E6 move.l  #$218ac, ($e6,A2)
01C7C6: 601A                bra     $1c7e2
01C7C8: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01C7CE: 660A                bne     $1c7da
01C7D0: 257C 0002 18BC 00E6 move.l  #$218bc, ($e6,A2)
01C7D8: 6008                bra     $1c7e2
01C7DA: 257C 0002 18CC 00E6 move.l  #$218cc, ($e6,A2)
01C7E2: 6000 0030           bra     $1c814
01C7E6: 41FA 5FF4           lea     ($5ff4,PC) ; ($227dc), A0
01C7EA: 41E8 000A           lea     ($a,A0), A0
01C7EE: 302E 0012           move.w  ($12,A6), D0
01C7F2: 3570 0200 000A      move.w  (A0,D0.w*2), ($a,A2)
01C7F8: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
01C7FE: 4EB8 4580           jsr     $4580.w
01C802: 4EB8 4716           jsr     $4716.w
01C806: 203C 0000 03D5      move.l  #$3d5, D0
01C80C: 4EB9 0000 3220      jsr     $3220.l
01C812: 6016                bra     $1c82a
01C814: 4A2E 0035           tst.b   ($35,A6)
01C818: 6710                beq     $1c82a
01C81A: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01C820: 257C 0001 C82A 00DE move.l  #$1c82a, ($de,A2)
01C828: 4E75                rts
01C82A: 082A 0006 0001      btst    #$6, ($1,A2)
01C830: 6704                beq     $1c836
01C832: 4EBA 61FA           jsr     ($61fa,PC) ; ($22a2e)
01C836: 4EBA 60AA           jsr     ($60aa,PC) ; ($228e2)
01C83A: 4EBA 4B6E           jsr     ($4b6e,PC) ; ($213aa)
01C83E: 6A2E                bpl     $1c86e
01C840: 4A2E 0037           tst.b   ($37,A6)
01C844: 671C                beq     $1c862
01C846: 3F3C 006F           move.w  #$6f, -(A7)
01C84A: 4EB8 1886           jsr     $1886.w
01C84E: 548F                addq.l  #2, A7
01C850: 422E 0032           clr.b   ($32,A6)
01C854: 4EBA 4DD8           jsr     ($4dd8,PC) ; ($2162e)
01C858: 257C 0001 CBD0 00DE move.l  #$1cbd0, ($de,A2)
01C860: 4E75                rts
01C862: 4EB9 0002 B22A      jsr     $2b22a.l
01C868: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01C86E: 302A 005E           move.w  ($5e,A2), D0
01C872: 322E 0026           move.w  ($26,A6), D1
01C876: 4EBA 6BD0           jsr     ($6bd0,PC) ; ($23448)
01C87A: 4EB9 0001 6F6E      jsr     $16f6e.l
01C880: 0C6E 0018 0012      cmpi.w  #$18, ($12,A6)
01C886: 6536                bcs     $1c8be
01C888: 4A2E 0035           tst.b   ($35,A6)
01C88C: 6710                beq     $1c89e
01C88E: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01C894: 257C 0001 C89E 00DE move.l  #$1c89e, ($de,A2)
01C89C: 4E75                rts
01C89E: 082A 0006 0001      btst    #$6, ($1,A2)
01C8A4: 6614                bne     $1c8ba
01C8A6: 426A 000A           clr.w   ($a,A2)
01C8AA: 357C 000C 00E2      move.w  #$c, ($e2,A2)
01C8B0: 257C 0001 C8BA 00DE move.l  #$1c8ba, ($de,A2)
01C8B8: 4E75                rts
01C8BA: 6000 00A8           bra     $1c964
01C8BE: 082A 0006 0001      btst    #$6, ($1,A2)
01C8C4: 6700 0090           beq     $1c956
01C8C8: 0C6D 0005 0090      cmpi.w  #$5, ($90,A5)
01C8CE: 6714                beq     $1c8e4
01C8D0: 4A6D 0090           tst.w   ($90,A5)
01C8D4: 670E                beq     $1c8e4
01C8D6: 08AA 0006 0001      bclr    #$6, ($1,A2)
01C8DC: 08AD 0007 3B48      bclr    #$7, ($3b48,A5)
01C8E2: 6072                bra     $1c956
01C8E4: 4A2E 0034           tst.b   ($34,A6)
01C8E8: 6626                bne     $1c910
01C8EA: 3F3C 006E           move.w  #$6e, -(A7)
01C8EE: 4EB8 1886           jsr     $1886.w
01C8F2: 548F                addq.l  #2, A7
01C8F4: 062E 0001 0034      addi.b  #$1, ($34,A6)
01C8FA: 426D 3B6A           clr.w   ($3b6a,A5)
01C8FE: 3F3C 001F           move.w  #$1f, -(A7)
01C902: 4EB8 09E4           jsr     $9e4.w
01C906: 544F                addq.w  #2, A7
01C908: 303C 0005           move.w  #$5, D0
01C90C: 4EB8 5514           jsr     $5514.w
01C910: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01C916: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01C91C: 302A 000A           move.w  ($a,A2), D0
01C920: 0640 0300           addi.w  #$300, D0
01C924: 3B40 3B52           move.w  D0, ($3b52,A5)
01C928: 3B6A 005E 3B68      move.w  ($5e,A2), ($3b68,A5)
01C92E: 302E 000A           move.w  ($a,A6), D0
01C932: 0600 0010           addi.b  #$10, D0
01C936: EA48                lsr.w   #5, D0
01C938: 3540 00EC           move.w  D0, ($ec,A2)
01C93C: 41FA 1DEE           lea     ($1dee,PC) ; ($1e72c), A0
01C940: 4EBA 3398           jsr     ($3398,PC) ; ($1fcda)
01C944: 4A6E 0024           tst.w   ($24,A6)
01C948: 660C                bne     $1c956
01C94A: 3F3C 006E           move.w  #$6e, -(A7)
01C94E: 4EB8 1886           jsr     $1886.w
01C952: 548F                addq.l  #2, A7
01C954: 600E                bra     $1c964
01C956: 526E 0012           addq.w  #1, ($12,A6)
01C95A: 257C 0001 C7AE 00DE move.l  #$1c7ae, ($de,A2)
01C962: 4E75                rts
