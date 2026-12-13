01E74C: 082D 0001 8115      btst    #$1, (-$7eeb,A5)
01E752: 6600 008C           bne     $1e7e0
01E756: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E75C: 426A 005A           clr.w   ($5a,A2)
01E760: 4EBA 2356           jsr     ($2356,PC) ; ($20ab8)
01E764: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01E76A: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01E770: 302A 005E           move.w  ($5e,A2), D0
01E774: 0600 0010           addi.b  #$10, D0
01E778: EA48                lsr.w   #5, D0
01E77A: 3540 00EC           move.w  D0, ($ec,A2)
01E77E: 41FA FFAC           lea     (-$54,PC) ; ($1e72c), A0
01E782: 4EBA 1556           jsr     ($1556,PC) ; ($1fcda)
01E786: 4EBA 1310           jsr     ($1310,PC) ; ($1fa98)
01E78A: 6B38                bmi     $1e7c4
01E78C: 3B6A 005E 077A      move.w  ($5e,A2), ($77a,A5)
01E792: 026D 00FE 077A      andi.w  #$fe, ($77a,A5)
01E798: 0C6E 00B4 0014      cmpi.w  #$b4, ($14,A6)
01E79E: 6E24                bgt     $1e7c4
01E7A0: 4EBA 14DE           jsr     ($14de,PC) ; ($1fc80)
01E7A4: 4EBA 1480           jsr     ($1480,PC) ; ($1fc26)
01E7A8: 4EBA 1574           jsr     ($1574,PC) ; ($1fd1e)
01E7AC: 0C2E 0001 0034      cmpi.b  #$1, ($34,A6)
01E7B2: 6604                bne     $1e7b8
01E7B4: 6000 0232           bra     $1e9e8
01E7B8: 0C2E 0002 0034      cmpi.b  #$2, ($34,A6)
01E7BE: 6604                bne     $1e7c4
01E7C0: 6000 0354           bra     $1eb16
01E7C4: 046E 0001 0014      subi.w  #$1, ($14,A6)
01E7CA: 6700 034A           beq     $1eb16
01E7CE: 4EBA 428C           jsr     ($428c,PC) ; ($22a5c)
01E7D2: 4EBA 41C2           jsr     ($41c2,PC) ; ($22996)
01E7D6: 257C 0001 E760 00DE move.l  #$1e760, ($de,A2)
01E7DE: 4E75                rts
01E7E0: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E7E6: 426A 005A           clr.w   ($5a,A2)
01E7EA: 4EBA 237E           jsr     ($237e,PC) ; ($20b6a)
01E7EE: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01E7F4: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01E7FA: 302A 005E           move.w  ($5e,A2), D0
01E7FE: 0600 0010           addi.b  #$10, D0
01E802: EA48                lsr.w   #5, D0
01E804: 3540 00EC           move.w  D0, ($ec,A2)
01E808: 41FA FF22           lea     (-$de,PC) ; ($1e72c), A0
01E80C: 4EBA 14CC           jsr     ($14cc,PC) ; ($1fcda)
01E810: 4EBA 1286           jsr     ($1286,PC) ; ($1fa98)
01E814: 6B38                bmi     $1e84e
01E816: 3B6A 005E 077A      move.w  ($5e,A2), ($77a,A5)
01E81C: 026D 00FE 077A      andi.w  #$fe, ($77a,A5)
01E822: 0C6E 00B4 0014      cmpi.w  #$b4, ($14,A6)
01E828: 6E24                bgt     $1e84e
01E82A: 4EBA 1454           jsr     ($1454,PC) ; ($1fc80)
01E82E: 4EBA 13F6           jsr     ($13f6,PC) ; ($1fc26)
01E832: 4EBA 14EA           jsr     ($14ea,PC) ; ($1fd1e)
01E836: 0C2E 0001 0034      cmpi.b  #$1, ($34,A6)
01E83C: 6604                bne     $1e842
01E83E: 6000 01A8           bra     $1e9e8
01E842: 0C2E 0002 0034      cmpi.b  #$2, ($34,A6)
01E848: 6604                bne     $1e84e
01E84A: 6000 02CA           bra     $1eb16
01E84E: 046E 0001 0014      subi.w  #$1, ($14,A6)
01E854: 6700 02C0           beq     $1eb16
01E858: 4EBA 4202           jsr     ($4202,PC) ; ($22a5c)
01E85C: 4EBA 4138           jsr     ($4138,PC) ; ($22996)
01E860: 257C 0001 E7EA 00DE move.l  #$1e7ea, ($de,A2)
01E868: 4E75                rts
01E86A: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E870: 426A 005A           clr.w   ($5a,A2)
01E874: 4EBA 2458           jsr     ($2458,PC) ; ($20cce)
01E878: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01E87E: 303C 0080           move.w  #$80, D0
01E882: 0812 0000           btst    #$0, (A2)
01E886: 6602                bne     $1e88a
01E888: 4440                neg.w   D0
01E88A: D16D 3B4E           add.w   D0, ($3b4e,A5)
01E88E: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01E894: 302D 3B52           move.w  ($3b52,A5), D0
01E898: 0C40 0000           cmpi.w  #$0, D0
01E89C: 6E14                bgt     $1e8b2
01E89E: 202D 3B74           move.l  ($3b74,A5), D0
01E8A2: 4480                neg.l   D0
01E8A4: 2B40 3B74           move.l  D0, ($3b74,A5)
01E8A8: 3F3C 007E           move.w  #$7e, -(A7)
01E8AC: 4EB8 1886           jsr     $1886.w
01E8B0: 548F                addq.l  #2, A7
01E8B2: 302D 3B74           move.w  ($3b74,A5), D0
01E8B6: D16D 3B52           add.w   D0, ($3b52,A5)
01E8BA: 6A04                bpl     $1e8c0
01E8BC: 426D 3B52           clr.w   ($3b52,A5)
01E8C0: 046D 0001 3B74      subi.w  #$1, ($3b74,A5)
01E8C6: 4A6D 3B74           tst.w   ($3b74,A5)
01E8CA: 6612                bne     $1e8de
01E8CC: 3D7C 001E 0012      move.w  #$1e, ($12,A6)
01E8D2: 3F3C 001F           move.w  #$1f, -(A7)
01E8D6: 4EB8 09E4           jsr     $9e4.w
01E8DA: 544F                addq.w  #2, A7
01E8DC: 605E                bra     $1e93c
01E8DE: 0C6D 0100 3B52      cmpi.w  #$100, ($3b52,A5)
01E8E4: 6D12                blt     $1e8f8
01E8E6: 3D7C 001E 0012      move.w  #$1e, ($12,A6)
01E8EC: 3F3C 001F           move.w  #$1f, -(A7)
01E8F0: 4EB8 09E4           jsr     $9e4.w
01E8F4: 544F                addq.w  #2, A7
01E8F6: 6044                bra     $1e93c
01E8F8: 4EBA 409C           jsr     ($409c,PC) ; ($22996)
01E8FC: 0C6E 000A 0014      cmpi.w  #$a, ($14,A6)
01E902: 6F06                ble     $1e90a
01E904: 046E 0001 0014      subi.w  #$1, ($14,A6)
01E90A: 4EBA 118C           jsr     ($118c,PC) ; ($1fa98)
01E90E: 6A0A                bpl     $1e91a
01E910: 257C 0001 E878 00DE move.l  #$1e878, ($de,A2)
01E918: 4E75                rts
01E91A: 3B6A 005E 077A      move.w  ($5e,A2), ($77a,A5)
01E920: 026D 00FE 077A      andi.w  #$fe, ($77a,A5)
01E926: 4EBA 1358           jsr     ($1358,PC) ; ($1fc80)
01E92A: 4EBA 12FA           jsr     ($12fa,PC) ; ($1fc26)
01E92E: 4EBA 13EE           jsr     ($13ee,PC) ; ($1fd1e)
01E932: 257C 0001 E878 00DE move.l  #$1e878, ($de,A2)
01E93A: 4E75                rts
01E93C: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01E942: 426A 005A           clr.w   ($5a,A2)
01E946: 4EBA 22D4           jsr     ($22d4,PC) ; ($20c1c)
01E94A: 426A 0004           clr.w   ($4,A2)
01E94E: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01E954: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01E95A: 302A 005E           move.w  ($5e,A2), D0
01E95E: 0600 0010           addi.b  #$10, D0
01E962: EA48                lsr.w   #5, D0
01E964: 3540 00EC           move.w  D0, ($ec,A2)
01E968: 41FA FDC2           lea     (-$23e,PC) ; ($1e72c), A0
01E96C: 4EBA 136C           jsr     ($136c,PC) ; ($1fcda)
01E970: 4A6E 0012           tst.w   ($12,A6)
01E974: 6614                bne     $1e98a
01E976: 3B7C FFF0 3B74      move.w  #$fff0, ($3b74,A5)
01E97C: 3F3C 001F           move.w  #$1f, -(A7)
01E980: 4EB8 0A36           jsr     $a36.w
01E984: 544F                addq.w  #2, A7
01E986: 6000 FEE2           bra     $1e86a
01E98A: 046E 0001 0012      subi.w  #$1, ($12,A6)
01E990: 4EBA 1106           jsr     ($1106,PC) ; ($1fa98)
01E994: 6B36                bmi     $1e9cc
01E996: 3B6A 005E 077A      move.w  ($5e,A2), ($77a,A5)
01E99C: 026D 00FE 077A      andi.w  #$fe, ($77a,A5)
01E9A2: 0C6E 00B4 0014      cmpi.w  #$b4, ($14,A6)
01E9A8: 6E22                bgt     $1e9cc
01E9AA: 4EBA 12D4           jsr     ($12d4,PC) ; ($1fc80)
01E9AE: 4EBA 1276           jsr     ($1276,PC) ; ($1fc26)
01E9B2: 4EBA 136A           jsr     ($136a,PC) ; ($1fd1e)
01E9B6: 0C2E 0001 0034      cmpi.b  #$1, ($34,A6)
01E9BC: 6602                bne     $1e9c0
01E9BE: 6028                bra     $1e9e8
01E9C0: 0C2E 0002 0034      cmpi.b  #$2, ($34,A6)
01E9C6: 6604                bne     $1e9cc
01E9C8: 6000 014C           bra     $1eb16
01E9CC: 046E 0001 0014      subi.w  #$1, ($14,A6)
01E9D2: 6700 0014           beq     $1e9e8
01E9D6: 4EBA 4084           jsr     ($4084,PC) ; ($22a5c)
01E9DA: 4EBA 3FBA           jsr     ($3fba,PC) ; ($22996)
01E9DE: 257C 0001 E93C 00DE move.l  #$1e93c, ($de,A2)
01E9E6: 4E75                rts
01E9E8: 08AD 0003 3B48      bclr    #$3, ($3b48,A5)
01E9EE: 4EBA 10A8           jsr     ($10a8,PC) ; ($1fa98)
01E9F2: 6A16                bpl     $1ea0a
01E9F4: 4EB9 0003 0460      jsr     $30460.l
01E9FA: 0C41 1300           cmpi.w  #$1300, D1
01E9FE: 6E00 0116           bgt     $1eb16
01EA02: 3540 005E           move.w  D0, ($5e,A2)
01EA06: 3D41 002C           move.w  D1, ($2c,A6)
01EA0A: 302A 005E           move.w  ($5e,A2), D0
01EA0E: 3B40 3B68           move.w  D0, ($3b68,A5)
01EA12: 0600 0010           addi.b  #$10, D0
01EA16: EA48                lsr.w   #5, D0
01EA18: 3540 00EC           move.w  D0, ($ec,A2)
01EA1C: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01EA22: 426A 005A           clr.w   ($5a,A2)
01EA26: 422E 0034           clr.b   ($34,A6)
01EA2A: 08D2 0005           bset    #$5, (A2)
01EA2E: 4EBA 1312           jsr     ($1312,PC) ; ($1fd42)
01EA32: 0C6A 0004 0058      cmpi.w  #$4, ($58,A2)
01EA38: 6406                bcc     $1ea40
01EA3A: 3B7C 0100 3B52      move.w  #$100, ($3b52,A5)
01EA40: 4A2E 0034           tst.b   ($34,A6)
01EA44: 6600 003E           bne     $1ea84
01EA48: 0C6A 0004 0058      cmpi.w  #$4, ($58,A2)
01EA4E: 6600 0034           bne     $1ea84
01EA52: 4EBA 0F24           jsr     ($f24,PC) ; ($1f978)
01EA56: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01EA5C: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01EA62: 0812 0000           btst    #$0, (A2)
01EA66: 6708                beq     $1ea70
01EA68: 066D 0030 3B4E      addi.w  #$30, ($3b4e,A5)
01EA6E: 6006                bra     $1ea76
01EA70: 046D 0030 3B4E      subi.w  #$30, ($3b4e,A5)
01EA76: 422D 015D           clr.b   ($15d,A5)
01EA7A: 426D 0090           clr.w   ($90,A5)
01EA7E: 062E 0001 0034      addi.b  #$1, ($34,A6)
01EA84: 4EBA 3FD6           jsr     ($3fd6,PC) ; ($22a5c)
01EA88: 4EBA 3F0C           jsr     ($3f0c,PC) ; ($22996)
01EA8C: 6A0A                bpl     $1ea98
01EA8E: 257C 0001 EAB0 00DE move.l  #$1eab0, ($de,A2)
01EA96: 4E75                rts
01EA98: 302A 005E           move.w  ($5e,A2), D0
01EA9C: 322A 0040           move.w  ($40,A2), D1
01EAA0: E449                lsr.w   #2, D1
01EAA2: 4EBA 49A4           jsr     ($49a4,PC) ; ($23448)
01EAA6: 257C 0001 EA2A 00DE move.l  #$1ea2a, ($de,A2)
01EAAE: 4E75                rts
01EAB0: 0892 0005           bclr    #$5, (A2)
01EAB4: 426E 0012           clr.w   ($12,A6)
01EAB8: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01EABE: 426A 005A           clr.w   ($5a,A2)
01EAC2: 4A6D FC48           tst.w   (-$3b8,A5)
01EAC6: 660A                bne     $1ead2
01EAC8: 257C 0002 1894 00E6 move.l  #$21894, ($e6,A2)
01EAD0: 601A                bra     $1eaec
01EAD2: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01EAD8: 660A                bne     $1eae4
01EADA: 257C 0002 189C 00E6 move.l  #$2189c, ($e6,A2)
01EAE2: 6008                bra     $1eaec
01EAE4: 257C 0002 18A4 00E6 move.l  #$218a4, ($e6,A2)
01EAEC: 4EBA 3DF4           jsr     ($3df4,PC) ; ($228e2)
01EAF0: 0C6E 003C 0012      cmpi.w  #$3c, ($12,A6)
01EAF6: 620E                bhi     $1eb06
01EAF8: 526E 0012           addq.w  #1, ($12,A6)
01EAFC: 257C 0001 EAC2 00DE move.l  #$1eac2, ($de,A2)
01EB04: 4E75                rts
01EB06: 357C 000C 00E2      move.w  #$c, ($e2,A2)
01EB0C: 257C 0001 EB16 00DE move.l  #$1eb16, ($de,A2)
01EB14: 4E75                rts
01EB16: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
01EB1C: 426D 3B74           clr.w   ($3b74,A5)
01EB20: 4EBA 0F76           jsr     ($f76,PC) ; ($1fa98)
01EB24: 6A16                bpl     $1eb3c
01EB26: 4EB9 0003 0460      jsr     $30460.l
01EB2C: 0C41 1300           cmpi.w  #$1300, D1
01EB30: 6F00 FEB6           ble     $1e9e8
01EB34: 3540 005E           move.w  D0, ($5e,A2)
01EB38: 3D41 002C           move.w  D1, ($2c,A6)
01EB3C: 302A 005E           move.w  ($5e,A2), D0
01EB40: 3B40 3B68           move.w  D0, ($3b68,A5)
01EB44: 0600 0010           addi.b  #$10, D0
01EB48: EA48                lsr.w   #5, D0
01EB4A: 3540 00EC           move.w  D0, ($ec,A2)
01EB4E: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01EB54: 426A 005A           clr.w   ($5a,A2)
01EB58: 422E 0034           clr.b   ($34,A6)
01EB5C: 08D2 0005           bset    #$5, (A2)
01EB60: 4EBA 14C8           jsr     ($14c8,PC) ; ($2002a)
01EB64: 0C6A 0006 0058      cmpi.w  #$6, ($58,A2)
01EB6A: 6428                bcc     $1eb94
01EB6C: 41FA FBBE           lea     (-$442,PC) ; ($1e72c), A0
01EB70: 4EBA 1168           jsr     ($1168,PC) ; ($1fcda)
01EB74: 4A6D 3B52           tst.w   ($3b52,A5)
01EB78: 671A                beq     $1eb94
01EB7A: 6A06                bpl     $1eb82
01EB7C: 426D 3B52           clr.w   ($3b52,A5)
01EB80: 6012                bra     $1eb94
01EB82: 302D 3B52           move.w  ($3b52,A5), D0
01EB86: D06D 3B74           add.w   ($3b74,A5), D0
01EB8A: 3B40 3B52           move.w  D0, ($3b52,A5)
01EB8E: 046D 0001 3B74      subi.w  #$1, ($3b74,A5)
01EB94: 4A2E 0034           tst.b   ($34,A6)
01EB98: 6600 0024           bne     $1ebbe
01EB9C: 0C6A 0006 0058      cmpi.w  #$6, ($58,A2)
01EBA2: 6600 001A           bne     $1ebbe
01EBA6: 08AD 0003 3B48      bclr    #$3, ($3b48,A5)
01EBAC: 4EBA 0E1E           jsr     ($e1e,PC) ; ($1f9cc)
01EBB0: 422D 015D           clr.b   ($15d,A5)
01EBB4: 426D 0090           clr.w   ($90,A5)
01EBB8: 062E 0001 0034      addi.b  #$1, ($34,A6)
01EBBE: 4EBA 3E9C           jsr     ($3e9c,PC) ; ($22a5c)
01EBC2: 4EBA 3DD2           jsr     ($3dd2,PC) ; ($22996)
01EBC6: 6A0A                bpl     $1ebd2
01EBC8: 257C 0001 EC00 00DE move.l  #$1ec00, ($de,A2)
01EBD0: 4E75                rts
01EBD2: 0C6A 0003 0058      cmpi.w  #$3, ($58,A2)
01EBD8: 651C                bcs     $1ebf6
01EBDA: 0C6A 0006 0058      cmpi.w  #$6, ($58,A2)
01EBE0: 6308                bls     $1ebea
01EBE2: 0C6A 0008 0058      cmpi.w  #$8, ($58,A2)
01EBE8: 660C                bne     $1ebf6
01EBEA: 302A 005E           move.w  ($5e,A2), D0
01EBEE: 322A 0040           move.w  ($40,A2), D1
01EBF2: 4EBA 4854           jsr     ($4854,PC) ; ($23448)
01EBF6: 257C 0001 EB5C 00DE move.l  #$1eb5c, ($de,A2)
01EBFE: 4E75                rts
01EC00: 426E 0012           clr.w   ($12,A6)
01EC04: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01EC0A: 426A 005A           clr.w   ($5a,A2)
01EC0E: 4A6D FC48           tst.w   (-$3b8,A5)
01EC12: 660A                bne     $1ec1e
01EC14: 257C 0002 1894 00E6 move.l  #$21894, ($e6,A2)
01EC1C: 601A                bra     $1ec38
01EC1E: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01EC24: 660A                bne     $1ec30
01EC26: 257C 0002 189C 00E6 move.l  #$2189c, ($e6,A2)
01EC2E: 6008                bra     $1ec38
01EC30: 257C 0002 18A4 00E6 move.l  #$218a4, ($e6,A2)
01EC38: 4EBA 3CA8           jsr     ($3ca8,PC) ; ($228e2)
01EC3C: 0C6E 003C 0012      cmpi.w  #$3c, ($12,A6)
01EC42: 620E                bhi     $1ec52
01EC44: 526E 0012           addq.w  #1, ($12,A6)
01EC48: 257C 0001 EC0E 00DE move.l  #$1ec0e, ($de,A2)
01EC50: 4E75                rts
01EC52: 0892 0005           bclr    #$5, (A2)
01EC56: 357C 000C 00E2      move.w  #$c, ($e2,A2)
01EC5C: 257C 0001 EC66 00DE move.l  #$1ec66, ($de,A2)
01EC64: 4E75                rts
