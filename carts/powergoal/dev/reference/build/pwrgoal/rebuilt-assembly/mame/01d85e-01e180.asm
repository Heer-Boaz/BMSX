01D85E: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01D864: 426A 005A           clr.w   ($5a,A2)
01D868: 0892 0005           bclr    #$5, (A2)
01D86C: 0892 0007           bclr    #$7, (A2)
01D870: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01D876: 906A 0006           sub.w   ($6,A2), D0
01D87A: 926A 0008           sub.w   ($8,A2), D1
01D87E: 4EB8 4DCE           jsr     $4dce.w
01D882: 3D40 000A           move.w  D0, ($a,A6)
01D886: 3540 005E           move.w  D0, ($5e,A2)
01D88A: 0600 0010           addi.b  #$10, D0
01D88E: EA48                lsr.w   #5, D0
01D890: 3540 00EC           move.w  D0, ($ec,A2)
01D894: 4A6D FC48           tst.w   (-$3b8,A5)
01D898: 660A                bne     $1d8a4
01D89A: 257C 0002 1930 00E6 move.l  #$21930, ($e6,A2)
01D8A2: 601A                bra     $1d8be
01D8A4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01D8AA: 660A                bne     $1d8b6
01D8AC: 257C 0002 195C 00E6 move.l  #$2195c, ($e6,A2)
01D8B4: 6008                bra     $1d8be
01D8B6: 257C 0002 1988 00E6 move.l  #$21988, ($e6,A2)
01D8BE: 4EBA 5022           jsr     ($5022,PC) ; ($228e2)
01D8C2: 4A6D 0090           tst.w   ($90,A5)
01D8C6: 6710                beq     $1d8d8
01D8C8: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01D8CE: 257C 0001 D8D8 00DE move.l  #$1d8d8, ($de,A2)
01D8D6: 4E75                rts
01D8D8: 4EBA 3AD0           jsr     ($3ad0,PC) ; ($213aa)
01D8DC: 6A0C                bpl     $1d8ea
01D8DE: 4EB9 0002 B22A      jsr     $2b22a.l
01D8E4: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01D8EA: 4A2E 0035           tst.b   ($35,A6)
01D8EE: 6710                beq     $1d900
01D8F0: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01D8F6: 257C 0001 D900 00DE move.l  #$1d900, ($de,A2)
01D8FE: 4E75                rts
01D900: 082A 0006 0001      btst    #$6, ($1,A2)
01D906: 6700 015A           beq     $1da62
01D90A: 257C 0001 D914 00DE move.l  #$1d914, ($de,A2)
01D912: 4E75                rts
01D914: 4A6D 0090           tst.w   ($90,A5)
01D918: 6754                beq     $1d96e
01D91A: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01D920: 426A 005A           clr.w   ($5a,A2)
01D924: 4A6D FC48           tst.w   (-$3b8,A5)
01D928: 660A                bne     $1d934
01D92A: 257C 0002 18AC 00E6 move.l  #$218ac, ($e6,A2)
01D932: 601A                bra     $1d94e
01D934: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01D93A: 660A                bne     $1d946
01D93C: 257C 0002 18BC 00E6 move.l  #$218bc, ($e6,A2)
01D944: 6008                bra     $1d94e
01D946: 257C 0002 18CC 00E6 move.l  #$218cc, ($e6,A2)
01D94E: 4EBA 4F92           jsr     ($4f92,PC) ; ($228e2)
01D952: 08AA 0006 0001      bclr    #$6, ($1,A2)
01D958: 08AD 0007 3B48      bclr    #$7, ($3b48,A5)
01D95E: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01D964: 257C 0001 D96E 00DE move.l  #$1d96e, ($de,A2)
01D96C: 4E75                rts
01D96E: 3F3C 001F           move.w  #$1f, -(A7)
01D972: 4EB8 09E4           jsr     $9e4.w
01D976: 544F                addq.w  #2, A7
01D978: 303C 0005           move.w  #$5, D0
01D97C: 4EB8 5514           jsr     $5514.w
01D980: 426A 000A           clr.w   ($a,A2)
01D984: 302A 0006           move.w  ($6,A2), D0
01D988: 4EBA 527C           jsr     ($527c,PC) ; ($22c06)
01D98C: 6A76                bpl     $1da04
01D98E: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01D994: 426A 005A           clr.w   ($5a,A2)
01D998: 4A6D FC48           tst.w   (-$3b8,A5)
01D99C: 660A                bne     $1d9a8
01D99E: 257C 0002 1F24 00E6 move.l  #$21f24, ($e6,A2)
01D9A6: 601A                bra     $1d9c2
01D9A8: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01D9AE: 660A                bne     $1d9ba
01D9B0: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01D9B8: 6008                bra     $1d9c2
01D9BA: 257C 0002 1F2C 00E6 move.l  #$21f2c, ($e6,A2)
01D9C2: 4A6D FC48           tst.w   (-$3b8,A5)
01D9C6: 660A                bne     $1d9d2
01D9C8: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01D9D0: 601A                bra     $1d9ec
01D9D2: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01D9D8: 660A                bne     $1d9e4
01D9DA: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01D9E2: 6008                bra     $1d9ec
01D9E4: 257C 0002 26F0 00F6 move.l  #$226f0, ($f6,A2)
01D9EC: 4EBA 5040           jsr     ($5040,PC) ; ($22a2e)
01D9F0: 4EBA 4EF0           jsr     ($4ef0,PC) ; ($228e2)
01D9F4: 257C 0001 CACE 00DE move.l  #$1cace, ($de,A2)
01D9FC: 157C 0002 00DE      move.b  #$2, ($de,A2)
01DA02: 4E75                rts
01DA04: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01DA0A: 426A 005A           clr.w   ($5a,A2)
01DA0E: 4EBA 3688           jsr     ($3688,PC) ; ($21098)
01DA12: 426A 0004           clr.w   ($4,A2)
01DA16: 4EBA 5044           jsr     ($5044,PC) ; ($22a5c)
01DA1A: 4EBA 4F7A           jsr     ($4f7a,PC) ; ($22996)
01DA1E: 6B32                bmi     $1da52
01DA20: 426D 3B6A           clr.w   ($3b6a,A5)
01DA24: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01DA2A: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01DA30: 302A 000A           move.w  ($a,A2), D0
01DA34: 0640 0040           addi.w  #$40, D0
01DA38: 3B40 3B52           move.w  D0, ($3b52,A5)
01DA3C: 302A 00EC           move.w  ($ec,A2), D0
01DA40: 41FA 0CEA           lea     ($cea,PC) ; ($1e72c), A0
01DA44: 4EBA 2294           jsr     ($2294,PC) ; ($1fcda)
01DA48: 257C 0001 DA12 00DE move.l  #$1da12, ($de,A2)
01DA50: 4E75                rts
01DA52: 257C 0001 E60A 00DE move.l  #$1e60a, ($de,A2)
01DA5A: 157C 000D 00DE      move.b  #$d, ($de,A2)
01DA60: 4E75                rts
01DA62: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DA68: 4EBA 50C8           jsr     ($50c8,PC) ; ($22b32)
01DA6C: 6A10                bpl     $1da7e
01DA6E: 357C 0009 00E2      move.w  #$9, ($e2,A2)
01DA74: 257C 0001 DA7E 00DE move.l  #$1da7e, ($de,A2)
01DA7C: 4E75                rts
01DA7E: 082D 0007 3B48      btst    #$7, ($3b48,A5)
01DA84: 6710                beq     $1da96
01DA86: 357C 0006 00E2      move.w  #$6, ($e2,A2)
01DA8C: 257C 0001 DA96 00DE move.l  #$1da96, ($de,A2)
01DA94: 4E75                rts
01DA96: 302A 005E           move.w  ($5e,A2), D0
01DA9A: 322A 0040           move.w  ($40,A2), D1
01DA9E: 4EBA 59A8           jsr     ($59a8,PC) ; ($23448)
01DAA2: 257C 0001 D870 00DE move.l  #$1d870, ($de,A2)
01DAAA: 4E75                rts
01DAAC: 0892 0007           bclr    #$7, (A2)
01DAB0: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01DAB6: 426A 005A           clr.w   ($5a,A2)
01DABA: 0892 0005           bclr    #$5, (A2)
01DABE: 266D 1B8A           movea.l ($1b8a,A5), A3
01DAC2: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DAC8: 906A 0006           sub.w   ($6,A2), D0
01DACC: 926A 0008           sub.w   ($8,A2), D1
01DAD0: 4EB8 4DCE           jsr     $4dce.w
01DAD4: 3D40 000A           move.w  D0, ($a,A6)
01DAD8: 0600 0010           addi.b  #$10, D0
01DADC: EA48                lsr.w   #5, D0
01DADE: 3540 00EC           move.w  D0, ($ec,A2)
01DAE2: 102D 8115           move.b  (-$7eeb,A5), D0
01DAE6: 0200 0007           andi.b  #$7, D0
01DAEA: 6620                bne     $1db0c
01DAEC: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DAF2: 906A 0006           sub.w   ($6,A2), D0
01DAF6: 926A 0008           sub.w   ($8,A2), D1
01DAFA: 4EB8 4DCE           jsr     $4dce.w
01DAFE: 3D40 000A           move.w  D0, ($a,A6)
01DB02: 0600 0010           addi.b  #$10, D0
01DB06: EA48                lsr.w   #5, D0
01DB08: 3540 00EC           move.w  D0, ($ec,A2)
01DB0C: 4A6D FC48           tst.w   (-$3b8,A5)
01DB10: 660A                bne     $1db1c
01DB12: 257C 0002 1930 00E6 move.l  #$21930, ($e6,A2)
01DB1A: 601A                bra     $1db36
01DB1C: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01DB22: 660A                bne     $1db2e
01DB24: 257C 0002 195C 00E6 move.l  #$2195c, ($e6,A2)
01DB2C: 6008                bra     $1db36
01DB2E: 257C 0002 1988 00E6 move.l  #$21988, ($e6,A2)
01DB36: 4EBA 4DAA           jsr     ($4daa,PC) ; ($228e2)
01DB3A: 4A6D 0090           tst.w   ($90,A5)
01DB3E: 6710                beq     $1db50
01DB40: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DB46: 257C 0001 DB50 00DE move.l  #$1db50, ($de,A2)
01DB4E: 4E75                rts
01DB50: 082D 0005 3B48      btst    #$5, ($3b48,A5)
01DB56: 6710                beq     $1db68
01DB58: 357C 000C 00E2      move.w  #$c, ($e2,A2)
01DB5E: 257C 0001 DB68 00DE move.l  #$1db68, ($de,A2)
01DB66: 4E75                rts
01DB68: 082D 0004 3B48      btst    #$4, ($3b48,A5)
01DB6E: 6738                beq     $1dba8
01DB70: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DB76: 4EBA 508E           jsr     ($508e,PC) ; ($22c06)
01DB7A: 6B2C                bmi     $1dba8
01DB7C: 4EBA 536C           jsr     ($536c,PC) ; ($22eea)
01DB80: 0C2E 0048 0003      cmpi.b  #$48, ($3,A6)
01DB86: 6610                bne     $1db98
01DB88: 357C 000A 00E2      move.w  #$a, ($e2,A2)
01DB8E: 257C 0001 DB98 00DE move.l  #$1db98, ($de,A2)
01DB96: 4E75                rts
01DB98: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01DB9E: 257C 0001 DBA8 00DE move.l  #$1dba8, ($de,A2)
01DBA6: 4E75                rts
01DBA8: 266D 1B8A           movea.l ($1b8a,A5), A3
01DBAC: 082B 0006 0001      btst    #$6, ($1,A3)
01DBB2: 6610                bne     $1dbc4
01DBB4: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DBBA: 257C 0001 DBC4 00DE move.l  #$1dbc4, ($de,A2)
01DBC2: 4E75                rts
01DBC4: 4A6D 0090           tst.w   ($90,A5)
01DBC8: 6710                beq     $1dbda
01DBCA: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DBD0: 257C 0001 DBDA 00DE move.l  #$1dbda, ($de,A2)
01DBD8: 4E75                rts
01DBDA: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DBE0: 906A 0006           sub.w   ($6,A2), D0
01DBE4: 926A 0008           sub.w   ($8,A2), D1
01DBE8: 4EB8 4EA8           jsr     $4ea8.w
01DBEC: 3540 005E           move.w  D0, ($5e,A2)
01DBF0: 0C41 0080           cmpi.w  #$80, D1
01DBF4: 6C00 016C           bge     $1dd62
01DBF8: 257C 0001 DC02 00DE move.l  #$1dc02, ($de,A2)
01DC00: 4E75                rts
01DC02: 4A6D 0090           tst.w   ($90,A5)
01DC06: 6710                beq     $1dc18
01DC08: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DC0E: 257C 0001 DC18 00DE move.l  #$1dc18, ($de,A2)
01DC16: 4E75                rts
01DC18: 426A 0004           clr.w   ($4,A2)
01DC1C: 266D 1B8A           movea.l ($1b8a,A5), A3
01DC20: B5CB                cmpa.l  A3, A2
01DC22: 6622                bne     $1dc46
01DC24: 3F3C 001F           move.w  #$1f, -(A7)
01DC28: 4EB8 09E4           jsr     $9e4.w
01DC2C: 544F                addq.w  #2, A7
01DC2E: 303C 0005           move.w  #$5, D0
01DC32: 4EB8 5514           jsr     $5514.w
01DC36: 257C 0001 E600 00DE move.l  #$1e600, ($de,A2)
01DC3E: 157C 000D 00DE      move.b  #$d, ($de,A2)
01DC44: 4E75                rts
01DC46: E9D3 01C1           bfextu  (A3) {7:1}, D0; (2+)
01DC4A: E9D2 11C1           bfextu  (A2) {7:1}, D1; (2+)
01DC4E: 9240                sub.w   D0, D1
01DC50: 6610                bne     $1dc62
01DC52: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DC58: 257C 0001 DC62 00DE move.l  #$1dc62, ($de,A2)
01DC60: 4E75                rts
01DC62: 08AB 0006 0001      bclr    #$6, ($1,A3)
01DC68: 3F2B 0022           move.w  ($22,A3), -(A7)
01DC6C: 4EB8 09E4           jsr     $9e4.w
01DC70: 544F                addq.w  #2, A7
01DC72: 4EB9 0002 B22A      jsr     $2b22a.l
01DC78: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01DC7E: 08AD 0003 3B48      bclr    #$3, ($3b48,A5)
01DC84: 376A 0008 0008      move.w  ($8,A2), ($8,A3)
01DC8A: 376A 005E 005E      move.w  ($5e,A2), ($5e,A3)
01DC90: 062B 0080 005F      addi.b  #-$80, ($5f,A3)
01DC96: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01DC9C: 426A 005A           clr.w   ($5a,A2)
01DCA0: 4A6D FC48           tst.w   (-$3b8,A5)
01DCA4: 660A                bne     $1dcb0
01DCA6: 257C 0002 1F14 00E6 move.l  #$21f14, ($e6,A2)
01DCAE: 601A                bra     $1dcca
01DCB0: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01DCB6: 660A                bne     $1dcc2
01DCB8: 257C 0002 1F14 00E6 move.l  #$21f14, ($e6,A2)
01DCC0: 6008                bra     $1dcca
01DCC2: 257C 0002 1F14 00E6 move.l  #$21f14, ($e6,A2)
01DCCA: 422E 0034           clr.b   ($34,A6)
01DCCE: 4EBA 4C12           jsr     ($4c12,PC) ; ($228e2)
01DCD2: 6B52                bmi     $1dd26
01DCD4: 0C6A 0002 0058      cmpi.w  #$2, ($58,A2)
01DCDA: 6C04                bge     $1dce0
01DCDC: 4EBA 36A2           jsr     ($36a2,PC) ; ($21380)
01DCE0: 0C6A 0002 0058      cmpi.w  #$2, ($58,A2)
01DCE6: 6634                bne     $1dd1c
01DCE8: 4A2E 0034           tst.b   ($34,A6)
01DCEC: 662E                bne     $1dd1c
01DCEE: 08EB 0002 003D      bset    #$2, ($3d,A3)
01DCF4: 274A 0082           move.l  A2, ($82,A3)
01DCF8: 3F2B 0022           move.w  ($22,A3), -(A7)
01DCFC: 4EB8 0A36           jsr     $a36.w
01DD00: 544F                addq.w  #2, A7
01DD02: 3F2B 0022           move.w  ($22,A3), -(A7)
01DD06: 4EB8 0B8A           jsr     $b8a.w
01DD0A: 544F                addq.w  #2, A7
01DD0C: 3F3C 006C           move.w  #$6c, -(A7)
01DD10: 4EB8 1886           jsr     $1886.w
01DD14: 548F                addq.l  #2, A7
01DD16: 062E 0001 0034      addi.b  #$1, ($34,A6)
01DD1C: 257C 0001 DCCE 00DE move.l  #$1dcce, ($de,A2)
01DD24: 4E75                rts
01DD26: 0812 0000           btst    #$0, (A2)
01DD2A: 6708                beq     $1dd34
01DD2C: 08ED 0006 3B48      bset    #$6, ($3b48,A5)
01DD32: 6006                bra     $1dd3a
01DD34: 08AD 0006 3B48      bclr    #$6, ($3b48,A5)
01DD3A: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01DD40: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01DD46: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01DD4C: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01DD52: 257C 0001 D914 00DE move.l  #$1d914, ($de,A2)
01DD5A: 157C 0005 00DE      move.b  #$5, ($de,A2)
01DD60: 4E75                rts
01DD62: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DD68: 4EBA 4E74           jsr     ($4e74,PC) ; ($22bde)
01DD6C: 6A10                bpl     $1dd7e
01DD6E: 357C 0009 00E2      move.w  #$9, ($e2,A2)
01DD74: 257C 0001 DD7E 00DE move.l  #$1dd7e, ($de,A2)
01DD7C: 4E75                rts
01DD7E: 302A 005E           move.w  ($5e,A2), D0
01DD82: 322B 0042           move.w  ($42,A3), D1
01DD86: 5041                addq.w  #8, D1
01DD88: 4EBA 56BE           jsr     ($56be,PC) ; ($23448)
01DD8C: 257C 0001 DAE2 00DE move.l  #$1dae2, ($de,A2)
01DD94: 4E75                rts
01DD96: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01DD9C: 426A 005A           clr.w   ($5a,A2)
01DDA0: 0812 0000           btst    #$0, (A2)
01DDA4: 6730                beq     $1ddd6
01DDA6: 426A 005E           clr.w   ($5e,A2)
01DDAA: 4A6D FC48           tst.w   (-$3b8,A5)
01DDAE: 660A                bne     $1ddba
01DDB0: 257C 0002 1E94 00E6 move.l  #$21e94, ($e6,A2)
01DDB8: 601A                bra     $1ddd4
01DDBA: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01DDC0: 660A                bne     $1ddcc
01DDC2: 257C 0002 1E94 00E6 move.l  #$21e94, ($e6,A2)
01DDCA: 6008                bra     $1ddd4
01DDCC: 257C 0002 1ED4 00E6 move.l  #$21ed4, ($e6,A2)
01DDD4: 6030                bra     $1de06
01DDD6: 357C 0080 005E      move.w  #$80, ($5e,A2)
01DDDC: 4A6D FC48           tst.w   (-$3b8,A5)
01DDE0: 660A                bne     $1ddec
01DDE2: 257C 0002 1EB4 00E6 move.l  #$21eb4, ($e6,A2)
01DDEA: 601A                bra     $1de06
01DDEC: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01DDF2: 660A                bne     $1ddfe
01DDF4: 257C 0002 1EB4 00E6 move.l  #$21eb4, ($e6,A2)
01DDFC: 6008                bra     $1de06
01DDFE: 257C 0002 1EF4 00E6 move.l  #$21ef4, ($e6,A2)
01DE06: 302A 005E           move.w  ($5e,A2), D0
01DE0A: 0600 0010           addi.b  #$10, D0
01DE0E: EA48                lsr.w   #5, D0
01DE10: 3540 00EC           move.w  D0, ($ec,A2)
01DE14: 4EBA 4ACC           jsr     ($4acc,PC) ; ($228e2)
01DE18: 6B0A                bmi     $1de24
01DE1A: 257C 0001 DDA0 00DE move.l  #$1dda0, ($de,A2)
01DE22: 4E75                rts
01DE24: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DE2A: 257C 0001 DE34 00DE move.l  #$1de34, ($de,A2)
01DE32: 4E75                rts
01DE34: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01DE3A: 426A 005A           clr.w   ($5a,A2)
01DE3E: 0892 0005           bclr    #$5, (A2)
01DE42: 0892 0007           bclr    #$7, (A2)
01DE46: 4A6D FC48           tst.w   (-$3b8,A5)
01DE4A: 660A                bne     $1de56
01DE4C: 257C 0002 1930 00E6 move.l  #$21930, ($e6,A2)
01DE54: 601A                bra     $1de70
01DE56: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01DE5C: 660A                bne     $1de68
01DE5E: 257C 0002 195C 00E6 move.l  #$2195c, ($e6,A2)
01DE66: 6008                bra     $1de70
01DE68: 257C 0002 1988 00E6 move.l  #$21988, ($e6,A2)
01DE70: 302A 005E           move.w  ($5e,A2), D0
01DE74: 0600 0010           addi.b  #$10, D0
01DE78: EA48                lsr.w   #5, D0
01DE7A: 3540 00EC           move.w  D0, ($ec,A2)
01DE7E: 4EBA 4A62           jsr     ($4a62,PC) ; ($228e2)
01DE82: 4EBA 3526           jsr     ($3526,PC) ; ($213aa)
01DE86: 6A0C                bpl     $1de94
01DE88: 4EB9 0002 B22A      jsr     $2b22a.l
01DE8E: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01DE94: 4A2E 0035           tst.b   ($35,A6)
01DE98: 6710                beq     $1deaa
01DE9A: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01DEA0: 257C 0001 DEAA 00DE move.l  #$1deaa, ($de,A2)
01DEA8: 4E75                rts
01DEAA: 082D 0004 3B48      btst    #$4, ($3b48,A5)
01DEB0: 6728                beq     $1deda
01DEB2: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DEB8: 4EBA 4D4C           jsr     ($4d4c,PC) ; ($22c06)
01DEBC: 6B1C                bmi     $1deda
01DEBE: 4EBA 502A           jsr     ($502a,PC) ; ($22eea)
01DEC2: 0C2E 0048 0003      cmpi.b  #$48, ($3,A6)
01DEC8: 6768                beq     $1df32
01DECA: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01DED0: 257C 0001 DEDA 00DE move.l  #$1deda, ($de,A2)
01DED8: 4E75                rts
01DEDA: 082D 0005 3B48      btst    #$5, ($3b48,A5)
01DEE0: 6750                beq     $1df32
01DEE2: 4EBA 1BB4           jsr     ($1bb4,PC) ; ($1fa98)
01DEE6: 6B08                bmi     $1def0
01DEE8: 082D 0006 F7B5      btst    #$6, (-$84b,A5)
01DEEE: 6642                bne     $1df32
01DEF0: 0C6D 0020 3B6A      cmpi.w  #$20, ($3b6a,A5)
01DEF6: 6C3A                bge     $1df32
01DEF8: 4A6D 1B88           tst.w   ($1b88,A5)
01DEFC: 6A34                bpl     $1df32
01DEFE: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DF04: 4EBA 4CD8           jsr     ($4cd8,PC) ; ($22bde)
01DF08: 6B28                bmi     $1df32
01DF0A: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DF10: 906A 0006           sub.w   ($6,A2), D0
01DF14: 926A 0008           sub.w   ($8,A2), D1
01DF18: 4EB8 4EA8           jsr     $4ea8.w
01DF1C: 0C41 0600           cmpi.w  #$600, D1
01DF20: 6E10                bgt     $1df32
01DF22: 357C 0005 00E2      move.w  #$5, ($e2,A2)
01DF28: 257C 0001 DF32 00DE move.l  #$1df32, ($de,A2)
01DF30: 4E75                rts
01DF32: 082A 0006 0001      btst    #$6, ($1,A2)
01DF38: 6710                beq     $1df4a
01DF3A: 257C 0001 D914 00DE move.l  #$1d914, ($de,A2)
01DF42: 157C 0005 00DE      move.b  #$5, ($de,A2)
01DF48: 4E75                rts
01DF4A: 082D 0005 3B48      btst    #$5, ($3b48,A5)
01DF50: 6642                bne     $1df94
01DF52: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DF58: 4EBA 4C84           jsr     ($4c84,PC) ; ($22bde)
01DF5C: 6A08                bpl     $1df66
01DF5E: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DF64: 6036                bra     $1df9c
01DF66: 082D 0007 3B48      btst    #$7, ($3b48,A5)
01DF6C: 6716                beq     $1df84
01DF6E: E9ED 0041 3B48      bfextu  ($3b48,A5) {1:1}, D0; (2+)
01DF74: E9D2 11C1           bfextu  (A2) {7:1}, D1; (2+)
01DF78: 9240                sub.w   D0, D1
01DF7A: 6608                bne     $1df84
01DF7C: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01DF82: 6018                bra     $1df9c
01DF84: 357C 0005 00E2      move.w  #$5, ($e2,A2)
01DF8A: 257C 0001 DF94 00DE move.l  #$1df94, ($de,A2)
01DF92: 4E75                rts
01DF94: 302D 1B84           move.w  ($1b84,A5), D0
01DF98: 322D 1B86           move.w  ($1b86,A5), D1
01DF9C: 4EBA 4AE8           jsr     ($4ae8,PC) ; ($22a86)
01DFA0: 906A 0006           sub.w   ($6,A2), D0
01DFA4: 926A 0008           sub.w   ($8,A2), D1
01DFA8: 4EB8 4EA8           jsr     $4ea8.w
01DFAC: 3540 005E           move.w  D0, ($5e,A2)
01DFB0: 0C41 0040           cmpi.w  #$40, D1
01DFB4: 6E3E                bgt     $1dff4
01DFB6: 4EBA 1AE0           jsr     ($1ae0,PC) ; ($1fa98)
01DFBA: 6A10                bpl     $1dfcc
01DFBC: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DFC2: 257C 0001 DFCC 00DE move.l  #$1dfcc, ($de,A2)
01DFCA: 4E75                rts
01DFCC: 082D 0006 F7B5      btst    #$6, (-$84b,A5)
01DFD2: 6610                bne     $1dfe4
01DFD4: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01DFDA: 257C 0001 DFE4 00DE move.l  #$1dfe4, ($de,A2)
01DFE2: 4E75                rts
01DFE4: 357C 0014 00E2      move.w  #$14, ($e2,A2)
01DFEA: 257C 0001 DFF4 00DE move.l  #$1dff4, ($de,A2)
01DFF2: 4E75                rts
01DFF4: 322A 00FA           move.w  ($fa,A2), D1
01DFF8: 4EBA 544E           jsr     ($544e,PC) ; ($23448)
01DFFC: 257C 0001 DE46 00DE move.l  #$1de46, ($de,A2)
01E004: 4E75                rts
01E006: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E00C: 426A 005A           clr.w   ($5a,A2)
01E010: 0892 0005           bclr    #$5, (A2)
01E014: 0892 0007           bclr    #$7, (A2)
01E018: 4A6D FC48           tst.w   (-$3b8,A5)
01E01C: 660A                bne     $1e028
01E01E: 257C 0002 1894 00E6 move.l  #$21894, ($e6,A2)
01E026: 601A                bra     $1e042
01E028: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01E02E: 660A                bne     $1e03a
01E030: 257C 0002 189C 00E6 move.l  #$2189c, ($e6,A2)
01E038: 6008                bra     $1e042
01E03A: 257C 0002 18A4 00E6 move.l  #$218a4, ($e6,A2)
01E042: 302A 0070           move.w  ($70,A2), D0
01E046: 0600 0010           addi.b  #$10, D0
01E04A: EA48                lsr.w   #5, D0
01E04C: 3540 00EC           move.w  D0, ($ec,A2)
01E050: 4EBA 4890           jsr     ($4890,PC) ; ($228e2)
01E054: 4EBA 3354           jsr     ($3354,PC) ; ($213aa)
01E058: 6A0C                bpl     $1e066
01E05A: 4EB9 0002 B22A      jsr     $2b22a.l
01E060: 1B7C 00FF 015D      move.b  #$ff, ($15d,A5)
01E066: 4A2E 0035           tst.b   ($35,A6)
01E06A: 6710                beq     $1e07c
01E06C: 357C 0007 00E2      move.w  #$7, ($e2,A2)
01E072: 257C 0001 E07C 00DE move.l  #$1e07c, ($de,A2)
01E07A: 4E75                rts
01E07C: 082D 0004 3B48      btst    #$4, ($3b48,A5)
01E082: 673C                beq     $1e0c0
01E084: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E08A: 4EBA 4B7A           jsr     ($4b7a,PC) ; ($22c06)
01E08E: 6B00 00E6           bmi     $1e176
01E092: 302D 3B4E           move.w  ($3b4e,A5), D0
01E096: 6A02                bpl     $1e09a
01E098: 4440                neg.w   D0
01E09A: 0C40 1400           cmpi.w  #$1400, D0
01E09E: 6500 00D6           bcs     $1e176
01E0A2: 4EBA 4E46           jsr     ($4e46,PC) ; ($22eea)
01E0A6: 0C2E 0048 0003      cmpi.b  #$48, ($3,A6)
01E0AC: 6700 00C8           beq     $1e176
01E0B0: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01E0B6: 257C 0001 E0C0 00DE move.l  #$1e0c0, ($de,A2)
01E0BE: 4E75                rts
01E0C0: 082D 0005 3B48      btst    #$5, ($3b48,A5)
01E0C6: 6632                bne     $1e0fa
01E0C8: 082A 0006 0001      btst    #$6, ($1,A2)
01E0CE: 6710                beq     $1e0e0
01E0D0: 257C 0001 D914 00DE move.l  #$1d914, ($de,A2)
01E0D8: 157C 0005 00DE      move.b  #$5, ($de,A2)
01E0DE: 4E75                rts
01E0E0: 0C6D 0002 0090      cmpi.w  #$2, ($90,A5)
01E0E6: 6700 008E           beq     $1e176
01E0EA: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01E0F0: 257C 0001 E0FA 00DE move.l  #$1e0fa, ($de,A2)
01E0F8: 4E75                rts
01E0FA: 4EBA 4B20           jsr     ($4b20,PC) ; ($22c1c)
01E0FE: 48AE 0003 0006      movem.w D0-D1, ($6,A6)
01E104: 0C2E 00FF 0003      cmpi.b  #-$1, ($3,A6)
01E10A: 6728                beq     $1e134
01E10C: 0C2E 0010 0003      cmpi.b  #$10, ($3,A6)
01E112: 6D20                blt     $1e134
01E114: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E11A: 4EBA 4AEA           jsr     ($4aea,PC) ; ($22c06)
01E11E: 6B14                bmi     $1e134
01E120: 4EBA 50AC           jsr     ($50ac,PC) ; ($231ce)
01E124: 357C 0002 00E2      move.w  #$2, ($e2,A2)
01E12A: 257C 0001 E134 00DE move.l  #$1e134, ($de,A2)
01E132: 4E75                rts
01E134: 0C6D 0020 3B6A      cmpi.w  #$20, ($3b6a,A5)
01E13A: 6C3A                bge     $1e176
01E13C: 4A6D 1B88           tst.w   ($1b88,A5)
01E140: 6A34                bpl     $1e176
01E142: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E148: 4EBA 4A94           jsr     ($4a94,PC) ; ($22bde)
01E14C: 6B28                bmi     $1e176
01E14E: 4CAD 0003 3B4E      movem.w ($3b4e,A5), D0-D1
01E154: 906A 0006           sub.w   ($6,A2), D0
01E158: 926A 0008           sub.w   ($8,A2), D1
01E15C: 4EB8 4EA8           jsr     $4ea8.w
01E160: 0C41 0600           cmpi.w  #$600, D1
01E164: 6E10                bgt     $1e176
01E166: 357C 0005 00E2      move.w  #$5, ($e2,A2)
01E16C: 257C 0001 E176 00DE move.l  #$1e176, ($de,A2)
01E174: 4E75                rts
01E176: 257C 0001 E018 00DE move.l  #$1e018, ($de,A2)
01E17E: 4E75                rts
