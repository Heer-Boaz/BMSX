006B00: 7000           moveq   #$0, D0
006B02: B08A           cmp.l   A2, D0
006B04: 57EE 0038      seq     ($38,A6)
006B08: 6610           bne     $6b1a
006B0A: 4A6D 3B48      tst.w   ($3b48,A5)
006B0E: 6B06           bmi     $6b16
006B10: 45ED 3B48      lea     ($3b48,A5), A2
006B14: 6004           bra     $6b1a
006B16: 246D 1B8A      movea.l ($1b8a,A5), A2
006B1A: 50EE 0039      st      ($39,A6)
006B1E: 302A 0006      move.w  ($6,A2), D0
006B22: 906E 0006      sub.w   ($6,A6), D0
006B26: 56EE 003A      sne     ($3a,A6)
006B2A: 5BEE 0036      smi     ($36,A6)
006B2E: 302A 0008      move.w  ($8,A2), D0
006B32: 906E 0008      sub.w   ($8,A6), D0
006B36: 56EE 003B      sne     ($3b,A6)
006B3A: 5BEE 0037      smi     ($37,A6)
006B3E: 4A2D 083C      tst.b   ($83c,A5)
006B42: 6600 02BE      bne     $6e02
006B46: EDED 0008 013E bfffo   D0, ($13e,A5) {0:8}; (2+)
006B4C: 6706           beq     $6b54
006B4E: 4EFB 0521 FDF2 jmp     ([-$20e,PC,D0.w*4])
006B54: 3B7C 001E 0132 move.w  #$1e, ($132,A5)
006B5A: 7000           moveq   #$0, D0
006B5C: 4A2E 0038      tst.b   ($38,A6)
006B60: 6712           beq     $6b74
006B62: 4A6D 3B48      tst.w   ($3b48,A5)
006B66: 6B08           bmi     $6b70
006B68: 45ED 3B48      lea     ($3b48,A5), A2
006B6C: 200A           move.l  A2, D0
006B6E: 6004           bra     $6b74
006B70: 246D 1B8A      movea.l ($1b8a,A5), A2
006B74: 2B4A 012A      move.l  A2, ($12a,A5)
006B78: 3D6E 001C 001E move.w  ($1c,A6), ($1e,A6)
006B7E: B08A           cmp.l   A2, D0
006B80: 6608           bne     $6b8a
006B82: 3D6D 3B68 001C move.w  ($3b68,A5), ($1c,A6)
006B88: 6006           bra     $6b90
006B8A: 3D6A 005C 001C move.w  ($5c,A2), ($1c,A6)
006B90: 4EBA FDD0      jsr     (-$230,PC) ; ($6962)
006B94: 4A6E 003A      tst.w   ($3a,A6)
006B98: 56EE 0039      sne     ($39,A6)
006B9C: 4A2E 0039      tst.b   ($39,A6)
006BA0: 6700 0054      beq     $6bf6
006BA4: 41EE 0014      lea     ($14,A6), A0
006BA8: 43EE 003A      lea     ($3a,A6), A1
006BAC: 342A 0006      move.w  ($6,A2), D2
006BB0: 946E 0006      sub.w   ($6,A6), D2
006BB4: 3002           move.w  D2, D0
006BB6: 6A02           bpl     $6bba
006BB8: 4440           neg.w   D0
006BBA: 4EBA 0254      jsr     ($254,PC) ; ($6e10)
006BBE: 4A42           tst.w   D2
006BC0: 6A02           bpl     $6bc4
006BC2: 4440           neg.w   D0
006BC4: D06E 0018      add.w   ($18,A6), D0
006BC8: D16E 0006      add.w   D0, ($6,A6)
006BCC: 41EE 0016      lea     ($16,A6), A0
006BD0: 43EE 003B      lea     ($3b,A6), A1
006BD4: 362A 0008      move.w  ($8,A2), D3
006BD8: 966E 0008      sub.w   ($8,A6), D3
006BDC: 3003           move.w  D3, D0
006BDE: 6A02           bpl     $6be2
006BE0: 4440           neg.w   D0
006BE2: 4EBA 022C      jsr     ($22c,PC) ; ($6e10)
006BE6: 4A43           tst.w   D3
006BE8: 6A02           bpl     $6bec
006BEA: 4440           neg.w   D0
006BEC: D06E 001A      add.w   ($1a,A6), D0
006BF0: D16E 0008      add.w   D0, ($8,A6)
006BF4: 6006           bra     $6bfc
006BF6: 2D6A 0006 0006 move.l  ($6,A2), ($6,A6)
006BFC: 7E0C           moveq   #$c, D7
006BFE: 242E 000C      move.l  ($c,A6), D2
006C02: 262E 0010      move.l  ($10,A6), D3
006C06: 7000           moveq   #$0, D0
006C08: 302E 0014      move.w  ($14,A6), D0
006C0C: 670C           beq     $6c1a
006C0E: 322A 0006      move.w  ($6,A2), D1
006C12: B26E 0006      cmp.w   ($6,A6), D1
006C16: 6A02           bpl     $6c1a
006C18: 4440           neg.w   D0
006C1A: D06E 0018      add.w   ($18,A6), D0
006C1E: 48C0           ext.l   D0
006C20: EFA0           asl.l   D7, D0
006C22: D480           add.l   D0, D2
006C24: 4842           swap    D2
006C26: 7000           moveq   #$0, D0
006C28: 302E 0016      move.w  ($16,A6), D0
006C2C: 670C           beq     $6c3a
006C2E: 322A 0008      move.w  ($8,A2), D1
006C32: B26E 0008      cmp.w   ($8,A6), D1
006C36: 6A02           bpl     $6c3a
006C38: 4440           neg.w   D0
006C3A: D06E 001A      add.w   ($1a,A6), D0
006C3E: 48C0           ext.l   D0
006C40: EFA0           asl.l   D7, D0
006C42: D680           add.l   D0, D3
006C44: 4843           swap    D3
006C46: 7E00           moveq   #$0, D7
006C48: 7E70           moveq   #$70, D7
006C4A: 9E6D 0130      sub.w   ($130,A5), D7
006C4E: 323C 0100      move.w  #$100, D1
006C52: 926D FC2C      sub.w   (-$3d4,A5), D1
006C56: 631C           bls     $6c74
006C58: 3001           move.w  D1, D0
006C5A: C3C7           muls.w  D7, D1
006C5C: E081           asr.l   #8, D1
006C5E: D26D 0130      add.w   ($130,A5), D1
006C62: C1ED 012E      muls.w  ($12e,A5), D0
006C66: E080           asr.l   #8, D0
006C68: 906D 012E      sub.w   ($12e,A5), D0
006C6C: 4440           neg.w   D0
006C6E: 4841           swap    D1
006C70: 3200           move.w  D0, D1
006C72: 6006           bra     $6c7a
006C74: 222D 012E      move.l  ($12e,A5), D1
006C78: 4841           swap    D1
006C7A: 2002           move.l  D2, D0
006C7C: 4840           swap    D0
006C7E: 2D40 000C      move.l  D0, ($c,A6)
006C82: 2003           move.l  D3, D0
006C84: 4840           swap    D0
006C86: 2D40 0010      move.l  D0, ($10,A6)
006C8A: D441           add.w   D1, D2
006C8C: 4841           swap    D1
006C8E: D641           add.w   D1, D3
006C90: 946D FC54      sub.w   (-$3ac,A5), D2
006C94: 966D FC56      sub.w   (-$3aa,A5), D3
006C98: 41EE 000C      lea     ($c,A6), A0
006C9C: 302E 0006      move.w  ($6,A6), D0
006CA0: E840           asr.w   #4, D0
006CA2: B050           cmp.w   (A0), D0
006CA4: 670C           beq     $6cb2
006CA6: 6B06           bmi     $6cae
006CA8: 5242           addq.w  #1, D2
006CAA: 5250           addq.w  #1, (A0)
006CAC: 6004           bra     $6cb2
006CAE: 5342           subq.w  #1, D2
006CB0: 5350           subq.w  #1, (A0)
006CB2: 41EE 0010      lea     ($10,A6), A0
006CB6: 302E 0008      move.w  ($8,A6), D0
006CBA: E840           asr.w   #4, D0
006CBC: D06E 0034      add.w   ($34,A6), D0
006CC0: B050           cmp.w   (A0), D0
006CC2: 670C           beq     $6cd0
006CC4: 6B06           bmi     $6ccc
006CC6: 5243           addq.w  #1, D3
006CC8: 5250           addq.w  #1, (A0)
006CCA: 6004           bra     $6cd0
006CCC: 5343           subq.w  #1, D3
006CCE: 5350           subq.w  #1, (A0)
006CD0: 3002           move.w  D2, D0
006CD2: 6704           beq     $6cd8
006CD4: 5BEE 0036      smi     ($36,A6)
006CD8: 6F06           ble     $6ce0
006CDA: 4EB8 4C6E      jsr     $4c6e.w
006CDE: 6006           bra     $6ce6
006CE0: 4440           neg.w   D0
006CE2: 4EB8 4CAE      jsr     $4cae.w
006CE6: 3003           move.w  D3, D0
006CE8: 6704           beq     $6cee
006CEA: 5BEE 0037      smi     ($37,A6)
006CEE: 6F06           ble     $6cf6
006CF0: 4EB8 4BEE      jsr     $4bee.w
006CF4: 6006           bra     $6cfc
006CF6: 4440           neg.w   D0
006CF8: 4EB8 4C2E      jsr     $4c2e.w
006CFC: 4CAD 0003 FC54 movem.w (-$3ac,A5), D0-D1
006D02: 4A6D FC4A      tst.w   (-$3b6,A5)
006D06: 6708           beq     $6d10
006D08: D06D FC4C      add.w   (-$3b4,A5), D0
006D0C: D26D FC4E      add.w   (-$3b2,A5), D1
006D10: 3B40 8144      move.w  D0, (-$7ebc,A5)
006D14: 3B41 813C      move.w  D1, (-$7ec4,A5)
006D18: 4A2D 013F      tst.b   ($13f,A5)
006D1C: 6600 007C      bne     $6d9a
006D20: 302E 0024      move.w  ($24,A6), D0
006D24: 6726           beq     $6d4c
006D26: D16E 0020      add.w   D0, ($20,A6)
006D2A: 102E 0020      move.b  ($20,A6), D0
006D2E: 4880           ext.w   D0
006D30: 422E 0020      clr.b   ($20,A6)
006D34: D16D FC2A      add.w   D0, (-$3d6,A5)
006D38: 6C04           bge     $6d3e
006D3A: 426D FC2A      clr.w   (-$3d6,A5)
006D3E: 0C6D 00C0 FC2A cmpi.w  #$c0, (-$3d6,A5)
006D44: 6306           bls     $6d4c
006D46: 3B7C 00C0 FC2A move.w  #$c0, (-$3d6,A5)
006D4C: 302E 0026      move.w  ($26,A6), D0
006D50: 6748           beq     $6d9a
006D52: D16E 0022      add.w   D0, ($22,A6)
006D56: 102E 0022      move.b  ($22,A6), D0
006D5A: 4880           ext.w   D0
006D5C: 422E 0022      clr.b   ($22,A6)
006D60: D16D FC2C      add.w   D0, (-$3d4,A5)
006D64: 0C6D 0010 FC2C cmpi.w  #$10, (-$3d4,A5)
006D6A: 6406           bcc     $6d72
006D6C: 3B7C 0010 FC2C move.w  #$10, (-$3d4,A5)
006D72: 0C6D 0100 FC2C cmpi.w  #$100, (-$3d4,A5)
006D78: 6306           bls     $6d80
006D7A: 3B7C 0100 FC2C move.w  #$100, (-$3d4,A5)
006D80: 536E 0028      subq.w  #1, ($28,A6)
006D84: 6414           bcc     $6d9a
006D86: 426E 0028      clr.w   ($28,A6)
006D8A: 42AE 0024      clr.l   ($24,A6)
006D8E: 3B6D 0138 FC2A move.w  ($138,A5), (-$3d6,A5)
006D94: 3B6D 013A FC2C move.w  ($13a,A5), (-$3d4,A5)
006D9A: 302E 002E      move.w  ($2e,A6), D0
006D9E: 6712           beq     $6db2
006DA0: D16E 002A      add.w   D0, ($2a,A6)
006DA4: 102E 002A      move.b  ($2a,A6), D0
006DA8: 4880           ext.w   D0
006DAA: 422E 002A      clr.b   ($2a,A6)
006DAE: D16D 012E      add.w   D0, ($12e,A5)
006DB2: 302E 0030      move.w  ($30,A6), D0
006DB6: 6712           beq     $6dca
006DB8: D16E 002C      add.w   D0, ($2c,A6)
006DBC: 102E 002C      move.b  ($2c,A6), D0
006DC0: 4880           ext.w   D0
006DC2: 422E 002C      clr.b   ($2c,A6)
006DC6: D16D 0130      add.w   D0, ($130,A5)
006DCA: 536E 0032      subq.w  #1, ($32,A6)
006DCE: 640E           bcc     $6dde
006DD0: 426E 0032      clr.w   ($32,A6)
006DD4: 42AE 002E      clr.l   ($2e,A6)
006DD8: 2B6D 0134 012E move.l  ($134,A5), ($12e,A5)
006DDE: 4A6E 0039      tst.w   ($39,A6)
006DE2: 660A           bne     $6dee
006DE4: 41EA 0006      lea     ($6,A2), A0
006DE8: 43D6           lea     (A6), A1
006DEA: 22D8           move.l  (A0)+, (A1)+
006DEC: 32D8           move.w  (A0)+, (A1)+
006DEE: 4EB9 0000 8DEC jsr     $8dec.l
006DF4: 3F3C 0001      move.w  #$1, -(A7)
006DF8: 4EB8 0974      jsr     $974.w
006DFC: 544F           addq.w  #2, A7
006DFE: 6000 FD3E      bra     $6b3e
006E02: 3B6D FC54 8144 move.w  (-$3ac,A5), (-$7ebc,A5)
006E08: 3B6D FC56 813C move.w  (-$3aa,A5), (-$7ec4,A5)
006E0E: 60DE           bra     $6dee
006E10: 4A11           tst.b   (A1)
006E12: 6A2C           bpl     $6e40
006E14: 5450           addq.w  #2, (A0)
006E16: 3E2D 013C      move.w  ($13c,A5), D7
006E1A: BE50           cmp.w   (A0), D7
006E1C: 6C02           bge     $6e20
006E1E: 3087           move.w  D7, (A0)
006E20: 3810           move.w  (A0), D4
006E22: 48C4           ext.l   D4
006E24: 5244           addq.w  #1, D4
006E26: 3A04           move.w  D4, D5
006E28: 5404           addq.b  #2, D4
006E2A: 7E00           moveq   #$0, D7
006E2C: E44D           lsr.w   #2, D5
006E2E: 6404           bcc     $6e34
006E30: 7E02           moveq   #$2, D7
006E32: DE45           add.w   D5, D7
006E34: C8C5           mulu.w  D5, D4
006E36: D847           add.w   D7, D4
006E38: B044           cmp.w   D4, D0
006E3A: 6E1A           bgt     $6e56
006E3C: 4411           neg.b   (A1)
006E3E: 6016           bra     $6e56
006E40: 5540           subq.w  #2, D0
006E42: 6F0A           ble     $6e4e
006E44: 5550           subq.w  #2, (A0)
006E46: 6E0E           bgt     $6e56
006E48: 30BC 0002      move.w  #$2, (A0)
006E4C: 6008           bra     $6e56
006E4E: 51D1           sf      (A1)
006E50: 7000           moveq   #$0, D0
006E52: 3080           move.w  D0, (A0)
006E54: 4E75           rts
006E56: 3010           move.w  (A0), D0
006E58: 4E75           rts
006E5A: 3B7C 0000 0138 move.w  #$0, ($138,A5)
006E60: 3B7C 0100 013A move.w  #$100, ($13a,A5)
006E66: 6058           bra     $6ec0
006E68: 3B7C 0078 0138 move.w  #$78, ($138,A5)
006E6E: 3B7C 0030 013A move.w  #$30, ($13a,A5)
006E74: 604A           bra     $6ec0
006E76: 701E           moveq   #$1e, D0
006E78: 0C6D 0068 FC2A cmpi.w  #$68, (-$3d6,A5)
006E7E: 6614           bne     $6e94
006E80: 0C6D 0058 FC2C cmpi.w  #$58, (-$3d4,A5)
006E86: 660C           bne     $6e94
006E88: 5340           subq.w  #1, D0
006E8A: 6E08           bgt     $6e94
006E8C: 50ED 033E      st      ($33e,A5)
006E90: 4EF8 0B18      jmp     $b18.w
006E94: 3F3C 0001      move.w  #$1, -(A7)
006E98: 4EB8 0974      jsr     $974.w
006E9C: 544F           addq.w  #2, A7
006E9E: 60D8           bra     $6e78
006EA0: 3F3C 0036      move.w  #$36, -(A7)
006EA4: 4EB8 0A80      jsr     $a80.w
006EA8: 544F           addq.w  #2, A7
006EAA: 3B7C 0068 0138 move.w  #$68, ($138,A5)
006EB0: 3B7C 0058 013A move.w  #$58, ($13a,A5)
006EB6: 6008           bra     $6ec0
