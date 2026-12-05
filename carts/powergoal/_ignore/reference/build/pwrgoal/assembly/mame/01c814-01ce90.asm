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
01C964: 4A2E 0037           tst.b   ($37,A6)
01C968: 6716                beq     $1c980
01C96A: 3F3C 006F           move.w  #$6f, -(A7)
01C96E: 4EB8 1886           jsr     $1886.w
01C972: 548F                addq.l  #2, A7
01C974: 422E 0032           clr.b   ($32,A6)
01C978: 4EBA 4CB4           jsr     ($4cb4,PC) ; ($2162e)
01C97C: 6000 0252           bra     $1cbd0
01C980: 0892 0007           bclr    #$7, (A2)
01C984: 4A2E 0033           tst.b   ($33,A6)
01C988: 6600 0144           bne     $1cace
01C98C: 302A 0006           move.w  ($6,A2), D0
01C990: 6A02                bpl     $1c994
01C992: 4440                neg.w   D0
01C994: 0640 0100           addi.w  #$100, D0
01C998: 4EBA 626C           jsr     ($626c,PC) ; ($22c06)
01C99C: 6B00 0130           bmi     $1cace
01C9A0: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01C9A6: 426A 005A           clr.w   ($5a,A2)
01C9AA: 4A6D FC48           tst.w   (-$3b8,A5)
01C9AE: 660A                bne     $1c9ba
01C9B0: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01C9B8: 601A                bra     $1c9d4
01C9BA: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01C9C0: 660A                bne     $1c9cc
01C9C2: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01C9CA: 6008                bra     $1c9d4
01C9CC: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01C9D4: 4A6D FC48           tst.w   (-$3b8,A5)
01C9D8: 660A                bne     $1c9e4
01C9DA: 257C 0002 1F24 00E6 move.l  #$21f24, ($e6,A2)
01C9E2: 601A                bra     $1c9fe
01C9E4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01C9EA: 660A                bne     $1c9f6
01C9EC: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01C9F4: 6008                bra     $1c9fe
01C9F6: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01C9FE: 4A6E 0024           tst.w   ($24,A6)
01CA02: 6608                bne     $1ca0c
01CA04: 3D7C 0014 0012      move.w  #$14, ($12,A6)
01CA0A: 600E                bra     $1ca1a
01CA0C: 426E 0012           clr.w   ($12,A6)
01CA10: 3F3C 0074           move.w  #$74, -(A7)
01CA14: 4EB8 1886           jsr     $1886.w
01CA18: 548F                addq.l  #2, A7
01CA1A: 302A 00F0           move.w  ($f0,A2), D0
01CA1E: 0600 0080           addi.b  #-$80, D0
01CA22: 3540 005E           move.w  D0, ($5e,A2)
01CA26: 3D40 000A           move.w  D0, ($a,A6)
01CA2A: 0600 0010           addi.b  #$10, D0
01CA2E: EA48                lsr.w   #5, D0
01CA30: 3540 00EC           move.w  D0, ($ec,A2)
01CA34: 426D 3B6A           clr.w   ($3b6a,A5)
01CA38: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01CA3E: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01CA44: 302A 000A           move.w  ($a,A2), D0
01CA48: 0640 0100           addi.w  #$100, D0
01CA4C: 3B40 3B52           move.w  D0, ($3b52,A5)
01CA50: 302A 00EC           move.w  ($ec,A2), D0
01CA54: 41FA 1CD6           lea     ($1cd6,PC) ; ($1e72c), A0
01CA58: 4EBA 3280           jsr     ($3280,PC) ; ($1fcda)
01CA5C: 4EBA 5FD0           jsr     ($5fd0,PC) ; ($22a2e)
01CA60: 4EBA 5E80           jsr     ($5e80,PC) ; ($228e2)
01CA64: 302A 0006           move.w  ($6,A2), D0
01CA68: 6A02                bpl     $1ca6c
01CA6A: 4440                neg.w   D0
01CA6C: 0640 0100           addi.w  #$100, D0
01CA70: 4EBA 6194           jsr     ($6194,PC) ; ($22c06)
01CA74: 6B0C                bmi     $1ca82
01CA76: 302A 00F0           move.w  ($f0,A2), D0
01CA7A: 323C 0004           move.w  #$4, D1
01CA7E: 4EBA 69C8           jsr     ($69c8,PC) ; ($23448)
01CA82: 4A6E 0012           tst.w   ($12,A6)
01CA86: 6708                beq     $1ca90
01CA88: 046E 0001 0012      subi.w  #$1, ($12,A6)
01CA8E: 6002                bra     $1ca92
01CA90: 6018                bra     $1caaa
01CA92: 303C 0000           move.w  #$0, D0
01CA96: 4CAA 001C 0006      movem.w ($6,A2), D2-D4
01CA9C: 4EB8 52BE           jsr     $52be.w
01CAA0: 257C 0001 CA34 00DE move.l  #$1ca34, ($de,A2)
01CAA8: 4E75                rts
01CAAA: 4A2E 0037           tst.b   ($37,A6)
01CAAE: 670A                beq     $1caba
01CAB0: 257C 0001 CACE 00DE move.l  #$1cace, ($de,A2)
01CAB8: 4E75                rts
01CABA: 426A 000A           clr.w   ($a,A2)
01CABE: 257C 0001 E60A 00DE move.l  #$1e60a, ($de,A2)
01CAC6: 157C 000D 00DE      move.b  #$d, ($de,A2)
01CACC: 4E75                rts
01CACE: 0892 0007           bclr    #$7, (A2)
01CAD2: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CAD8: 426A 005A           clr.w   ($5a,A2)
01CADC: 4A6D FC48           tst.w   (-$3b8,A5)
01CAE0: 660A                bne     $1caec
01CAE2: 257C 0002 2780 00F6 move.l  #$22780, ($f6,A2)
01CAEA: 601A                bra     $1cb06
01CAEC: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01CAF2: 660A                bne     $1cafe
01CAF4: 257C 0002 2780 00F6 move.l  #$22780, ($f6,A2)
01CAFC: 6008                bra     $1cb06
01CAFE: 257C 0002 2780 00F6 move.l  #$22780, ($f6,A2)
01CB06: 4A6D FC48           tst.w   (-$3b8,A5)
01CB0A: 660A                bne     $1cb16
01CB0C: 257C 0002 19B4 00E6 move.l  #$219b4, ($e6,A2)
01CB14: 601A                bra     $1cb30
01CB16: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01CB1C: 660A                bne     $1cb28
01CB1E: 257C 0002 19E0 00E6 move.l  #$219e0, ($e6,A2)
01CB26: 6008                bra     $1cb30
01CB28: 257C 0002 1A0C 00E6 move.l  #$21a0c, ($e6,A2)
01CB30: 4A6E 0024           tst.w   ($24,A6)
01CB34: 670A                beq     $1cb40
01CB36: 3F3C 0074           move.w  #$74, -(A7)
01CB3A: 4EB8 1886           jsr     $1886.w
01CB3E: 548F                addq.l  #2, A7
01CB40: 3D7C 0014 0012      move.w  #$14, ($12,A6)
01CB46: 0812 0000           btst    #$0, (A2)
01CB4A: 6704                beq     $1cb50
01CB4C: 7000                moveq   #$0, D0
01CB4E: 6004                bra     $1cb54
01CB50: 303C 0080           move.w  #$80, D0
01CB54: 3540 005E           move.w  D0, ($5e,A2)
01CB58: 3D40 000A           move.w  D0, ($a,A6)
01CB5C: 0600 0010           addi.b  #$10, D0
01CB60: EA48                lsr.w   #5, D0
01CB62: 3540 00EC           move.w  D0, ($ec,A2)
01CB66: 426D 3B6A           clr.w   ($3b6a,A5)
01CB6A: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01CB70: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01CB76: 302A 000A           move.w  ($a,A2), D0
01CB7A: 0640 0100           addi.w  #$100, D0
01CB7E: 3B40 3B52           move.w  D0, ($3b52,A5)
01CB82: 302A 00EC           move.w  ($ec,A2), D0
01CB86: 41FA 1BA4           lea     ($1ba4,PC) ; ($1e72c), A0
01CB8A: 4EBA 314E           jsr     ($314e,PC) ; ($1fcda)
01CB8E: 4EBA 5E9E           jsr     ($5e9e,PC) ; ($22a2e)
01CB92: 4EBA 5D4E           jsr     ($5d4e,PC) ; ($228e2)
01CB96: 302A 005E           move.w  ($5e,A2), D0
01CB9A: 323C 0010           move.w  #$10, D1
01CB9E: 4EBA 68A8           jsr     ($68a8,PC) ; ($23448)
01CBA2: 4A6E 0012           tst.w   ($12,A6)
01CBA6: 6708                beq     $1cbb0
01CBA8: 046E 0001 0012      subi.w  #$1, ($12,A6)
01CBAE: 6002                bra     $1cbb2
01CBB0: 600A                bra     $1cbbc
01CBB2: 257C 0001 CB66 00DE move.l  #$1cb66, ($de,A2)
01CBBA: 4E75                rts
01CBBC: 426A 000A           clr.w   ($a,A2)
01CBC0: 257C 0001 E60A 00DE move.l  #$1e60a, ($de,A2)
01CBC8: 157C 000D 00DE      move.b  #$d, ($de,A2)
01CBCE: 4E75                rts
01CBD0: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CBD6: 426A 005A           clr.w   ($5a,A2)
01CBDA: 426E 0012           clr.w   ($12,A6)
01CBDE: 4EBA 3C20           jsr     ($3c20,PC) ; ($20800)
01CBE2: 4EBA 4B8C           jsr     ($4b8c,PC) ; ($21770)
01CBE6: 426A 000A           clr.w   ($a,A2)
01CBEA: 0C6E 001E 0012      cmpi.w  #$1e, ($12,A6)
01CBF0: 6C00 01A2           bge     $1cd94
01CBF4: 4EBA 5DA0           jsr     ($5da0,PC) ; ($22996)
01CBF8: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
01CBFE: 4EB8 4580           jsr     $4580.w
01CC02: 4EB8 4716           jsr     $4716.w
01CC06: 203C 0000 03D5      move.l  #$3d5, D0
01CC0C: 4EB9 0000 3220      jsr     $3220.l
01CC12: 302A 005E           move.w  ($5e,A2), D0
01CC16: 323C 0010           move.w  #$10, D1
01CC1A: 4EBA 682C           jsr     ($682c,PC) ; ($23448)
01CC1E: 4EB9 0001 6F6E      jsr     $16f6e.l
01CC24: 4EBA 4C4C           jsr     ($4c4c,PC) ; ($21872)
01CC28: 526E 0012           addq.w  #1, ($12,A6)
01CC2C: 257C 0001 CBEA 00DE move.l  #$1cbea, ($de,A2)
01CC34: 4E75                rts
01CC36: 0C6E 1480 0018      cmpi.w  #$1480, ($18,A6)
01CC3C: 6F14                ble     $1cc52
01CC3E: 4EBA 5CA2           jsr     ($5ca2,PC) ; ($228e2)
01CC42: 357C 000A 00E2      move.w  #$a, ($e2,A2)
01CC48: 257C 0001 CC52 00DE move.l  #$1cc52, ($de,A2)
01CC50: 4E75                rts
01CC52: 0C6E 0B80 0018      cmpi.w  #$b80, ($18,A6)
01CC58: 6C14                bge     $1cc6e
01CC5A: 4EBA 5C86           jsr     ($5c86,PC) ; ($228e2)
01CC5E: 357C 000A 00E2      move.w  #$a, ($e2,A2)
01CC64: 257C 0001 CC6E 00DE move.l  #$1cc6e, ($de,A2)
01CC6C: 4E75                rts
01CC6E: E9ED 0041 3B48      bfextu  ($3b48,A5) {1:1}, D0; (2+)
01CC74: E9D2 11C1           bfextu  (A2) {7:1}, D1; (2+)
01CC78: 9240                sub.w   D0, D1
01CC7A: 6614                bne     $1cc90
01CC7C: 4EBA 5C64           jsr     ($5c64,PC) ; ($228e2)
01CC80: 357C 000A 00E2      move.w  #$a, ($e2,A2)
01CC86: 257C 0001 CC90 00DE move.l  #$1cc90, ($de,A2)
01CC8E: 4E75                rts
01CC90: 0C2E 0042 0003      cmpi.b  #$42, ($3,A6)
01CC96: 6602                bne     $1cc9a
01CC98: 6006                bra     $1cca0
01CC9A: 3D6A 00FA 0026      move.w  ($fa,A2), ($26,A6)
01CCA0: 422E 0031           clr.b   ($31,A6)
01CCA4: 4EBA 2D88           jsr     ($2d88,PC) ; ($1fa2e)
01CCA8: 4EBA 5E88           jsr     ($5e88,PC) ; ($22b32)
01CCAC: 6A04                bpl     $1ccb2
01CCAE: 522E 0031           addq.b  #1, ($31,A6)
01CCB2: 302A 005E           move.w  ($5e,A2), D0
01CCB6: 0600 0010           addi.b  #$10, D0
01CCBA: EA48                lsr.w   #5, D0
01CCBC: 3540 00EC           move.w  D0, ($ec,A2)
01CCC0: 08D2 0007           bset    #$7, (A2)
01CCC4: 102D E860           move.b  (-$17a0,A5), D0
01CCC8: B02A 00FC           cmp.b   ($fc,A2), D0
01CCCC: 6200 023A           bhi     $1cf08
01CCD0: 4A2E 0031           tst.b   ($31,A6)
01CCD4: 6600 0232           bne     $1cf08
01CCD8: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CCDE: 426A 005A           clr.w   ($5a,A2)
01CCE2: 4EBA 362E           jsr     ($362e,PC) ; ($20312)
01CCE6: 4A2E 0036           tst.b   ($36,A6)
01CCEA: 671C                beq     $1cd08
01CCEC: 426A 000A           clr.w   ($a,A2)
01CCF0: 082D 0000 8115      btst    #$0, (-$7eeb,A5)
01CCF6: 670E                beq     $1cd06
01CCF8: 303C 0000           move.w  #$0, D0
01CCFC: 4CAA 001C 0006      movem.w ($6,A2), D2-D4
01CD02: 4EB8 52BE           jsr     $52be.w
01CD06: 6012                bra     $1cd1a
01CD08: 41FA 5B0C           lea     ($5b0c,PC) ; ($22816), A0
01CD0C: 41E8 000A           lea     ($a,A0), A0
01CD10: 302E 0012           move.w  ($12,A6), D0
01CD14: 3570 0200 000A      move.w  (A0,D0.w*2), ($a,A2)
01CD1A: 082A 0006 0001      btst    #$6, ($1,A2)
01CD20: 6704                beq     $1cd26
01CD22: 4EBA 5D38           jsr     ($5d38,PC) ; ($22a5c)
01CD26: 4EBA 5C6E           jsr     ($5c6e,PC) ; ($22996)
01CD2A: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
01CD30: 4EB8 4580           jsr     $4580.w
01CD34: 4EB8 4716           jsr     $4716.w
01CD38: 203C 0000 03D5      move.l  #$3d5, D0
01CD3E: 4EB9 0000 3220      jsr     $3220.l
01CD44: 4EBA 4688           jsr     ($4688,PC) ; ($213ce)
01CD48: 6A0C                bpl     $1cd56
01CD4A: 4EB9 0002 B22A      jsr     $2b22a.l
01CD50: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01CD56: 4EBA 4B1A           jsr     ($4b1a,PC) ; ($21872)
01CD5A: 302A 005E           move.w  ($5e,A2), D0
01CD5E: 322E 0026           move.w  ($26,A6), D1
01CD62: 4EBA 66E4           jsr     ($66e4,PC) ; ($23448)
01CD66: 4EB9 0001 6F6E      jsr     $16f6e.l
01CD6C: 0C6E 001E 0012      cmpi.w  #$1e, ($12,A6)
01CD72: 6500 0068           bcs     $1cddc
01CD76: 082A 0006 0001      btst    #$6, ($1,A2)
01CD7C: 660E                bne     $1cd8c
01CD7E: 426A 000A           clr.w   ($a,A2)
01CD82: 257C 0001 CD94 00DE move.l  #$1cd94, ($de,A2)
01CD8A: 4E75                rts
01CD8C: 0892 0007           bclr    #$7, (A2)
01CD90: 6000 011E           bra     $1ceb0
01CD94: 08D2 0007           bset    #$7, (A2)
01CD98: 3F3C 006D           move.w  #$6d, -(A7)
01CD9C: 4EB8 1886           jsr     $1886.w
01CDA0: 548F                addq.l  #2, A7
01CDA2: 426A 000A           clr.w   ($a,A2)
01CDA6: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CDAC: 426A 005A           clr.w   ($5a,A2)
01CDB0: 4EBA 4116           jsr     ($4116,PC) ; ($20ec8)
01CDB4: 426A 0004           clr.w   ($4,A2)
01CDB8: 4EBA 5BDC           jsr     ($5bdc,PC) ; ($22996)
01CDBC: 6B0A                bmi     $1cdc8
01CDBE: 257C 0001 CDB4 00DE move.l  #$1cdb4, ($de,A2)
01CDC6: 4E75                rts
01CDC8: 0892 0007           bclr    #$7, (A2)
01CDCC: 357C 0009 00E2      move.w  #$9, ($e2,A2)
01CDD2: 257C 0001 CDDC 00DE move.l  #$1cddc, ($de,A2)
01CDDA: 4E75                rts
01CDDC: 082A 0006 0001      btst    #$6, ($1,A2)
01CDE2: 6700 008E           beq     $1ce72
01CDE6: 0C6D 0005 0090      cmpi.w  #$5, ($90,A5)
01CDEC: 6714                beq     $1ce02
01CDEE: 4A6D 0090           tst.w   ($90,A5)
01CDF2: 670E                beq     $1ce02
01CDF4: 08AA 0006 0001      bclr    #$6, ($1,A2)
01CDFA: 08AD 0007 3B48      bclr    #$7, ($3b48,A5)
01CE00: 6070                bra     $1ce72
01CE02: 4A2E 0034           tst.b   ($34,A6)
01CE06: 6630                bne     $1ce38
01CE08: 3F3C 006E           move.w  #$6e, -(A7)
01CE0C: 4EB8 1886           jsr     $1886.w
01CE10: 548F                addq.l  #2, A7
01CE12: 3F3C 0089           move.w  #$89, -(A7)
01CE16: 4EB8 1886           jsr     $1886.w
01CE1A: 548F                addq.l  #2, A7
01CE1C: 062E 0001 0034      addi.b  #$1, ($34,A6)
01CE22: 426D 3B6A           clr.w   ($3b6a,A5)
01CE26: 3F3C 001F           move.w  #$1f, -(A7)
01CE2A: 4EB8 09E4           jsr     $9e4.w
01CE2E: 544F                addq.w  #2, A7
01CE30: 303C 0005           move.w  #$5, D0
01CE34: 4EB8 5514           jsr     $5514.w
01CE38: 41FA 0056           lea     ($56,PC) ; ($1ce90), A0
01CE3C: 4EBA 2E9C           jsr     ($2e9c,PC) ; ($1fcda)
01CE40: 302A 000A           move.w  ($a,A2), D0
01CE44: 0640 0080           addi.w  #$80, D0
01CE48: 3B40 3B52           move.w  D0, ($3b52,A5)
01CE4C: 3B6A 005E 3B68      move.w  ($5e,A2), ($3b68,A5)
01CE52: 302E 000A           move.w  ($a,A6), D0
01CE56: 5340                subq.w  #1, D0
01CE58: 0C40 007D           cmpi.w  #$7d, D0
01CE5C: 6206                bhi     $1ce64
01CE5E: 526D 3B50           addq.w  #1, ($3b50,A5)
01CE62: 6006                bra     $1ce6a
01CE64: 046D 0001 3B50      subi.w  #$1, ($3b50,A5)
01CE6A: 4A6E 0024           tst.w   ($24,A6)
01CE6E: 6602                bne     $1ce72
01CE70: 603E                bra     $1ceb0
01CE72: 0C6E 001E 0012      cmpi.w  #$1e, ($12,A6)
01CE78: 6C06                bge     $1ce80
01CE7A: 526E 0012           addq.w  #1, ($12,A6)
01CE7E: 6006                bra     $1ce86
01CE80: 3D7C 001E 0012      move.w  #$1e, ($12,A6)
01CE86: 257C 0001 CCE6 00DE move.l  #$1cce6, ($de,A2)
01CE8E: 4E75                rts
