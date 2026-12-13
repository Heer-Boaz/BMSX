022BDE: 4A40           tst.w   D0
022BE0: 6A02           bpl     $22be4
022BE2: 4440           neg.w   D0
022BE4: 0C40 1864      cmpi.w  #$1864, D0
022BE8: 6516           bcs     $22c00
022BEA: 0C40 1C00      cmpi.w  #$1c00, D0
022BEE: 6210           bhi     $22c00
022BF0: 0C41 0C9C      cmpi.w  #$c9c, D1
022BF4: 6D0A           blt     $22c00
022BF6: 0C41 1364      cmpi.w  #$1364, D1
022BFA: 6E04           bgt     $22c00
022BFC: 7000           moveq   #$0, D0
022BFE: 4E75           rts
022C00: 7000           moveq   #$0, D0
022C02: 5340           subq.w  #1, D0
022C04: 4E75           rts
022C06: 4A40           tst.w   D0
022C08: 6A02           bpl     $22c0c
022C0A: 4440           neg.w   D0
022C0C: 0C40 1C00      cmpi.w  #$1c00, D0
022C10: 6204           bhi     $22c16
022C12: 7000           moveq   #$0, D0
022C14: 4E75           rts
022C16: 7000           moveq   #$0, D0
022C18: 5340           subq.w  #1, D0
022C1A: 4E75           rts
022C1C: 302D 1B84      move.w  ($1b84,A5), D0
022C20: 4EBA FFE4      jsr     (-$1c,PC) ; ($22c06)
022C24: 6B00 0108      bmi     $22d2e
022C28: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022C2E: 4EBA FFAE      jsr     (-$52,PC) ; ($22bde)
022C32: 6D02           blt     $22c36
022C34: 6014           bra     $22c4a
022C36: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022C3C: 1D7C 00FF 0003 move.b  #$ff, ($3,A6)
022C42: 3D6D 1B88 0004 move.w  ($1b88,A5), ($4,A6)
022C48: 4E75           rts
022C4A: E9ED 0041 3B48 bfextu  ($3b48,A5) {1:1}, D0; (2+)
022C50: E9D2 11C1      bfextu  (A2) {7:1}, D1; (2+)
022C54: 9240           sub.w   D0, D1
022C56: 660C           bne     $22c64
022C58: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022C5E: 422E 0003      clr.b   ($3,A6)
022C62: 4E75           rts
022C64: 342D 1B88      move.w  ($1b88,A5), D2
022C68: 5342           subq.w  #1, D2
022C6A: 670E           beq     $22c7a
022C6C: 3002           move.w  D2, D0
022C6E: 4EB8 4F84      jsr     $4f84.w
022C72: 0C40 03D0      cmpi.w  #$3d0, D0
022C76: 6C02           bge     $22c7a
022C78: 60EE           bra     $22c68
022C7A: 0C42 000C      cmpi.w  #$c, D2
022C7E: 6D44           blt     $22cc4
022C80: 3D42 0004      move.w  D2, ($4,A6)
022C84: 4442           neg.w   D2
022C86: D46D 1B88      add.w   ($1b88,A5), D2
022C8A: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022C90: 5342           subq.w  #1, D2
022C92: 4A2D 3BCA      tst.b   ($3bca,A5)
022C96: 6706           beq     $22c9e
022C98: 4EBA 014A      jsr     ($14a,PC) ; ($22de4)
022C9C: 600C           bra     $22caa
022C9E: 906D 3B6C      sub.w   ($3b6c,A5), D0
022CA2: 926D 3B70      sub.w   ($3b70,A5), D1
022CA6: 51CA FFF6      dbra    D2, $22c9e
022CAA: 48A7 C000      movem.w D0-D1, -(A7)
022CAE: 4EBA FF2E      jsr     (-$d2,PC) ; ($22bde)
022CB2: 6A04           bpl     $22cb8
022CB4: 584F           addq.w  #4, A7
022CB6: 600C           bra     $22cc4
022CB8: 4C9F 0003      movem.w (A7)+, D0-D1
022CBC: 1D7C 0002 0003 move.b  #$2, ($3,A6)
022CC2: 4E75           rts
022CC4: 342D 1B88      move.w  ($1b88,A5), D2
022CC8: 5342           subq.w  #1, D2
022CCA: 670E           beq     $22cda
022CCC: 3002           move.w  D2, D0
022CCE: 4EB8 4F84      jsr     $4f84.w
022CD2: 0C40 01C0      cmpi.w  #$1c0, D0
022CD6: 6C02           bge     $22cda
022CD8: 60EE           bra     $22cc8
022CDA: 3D42 0004      move.w  D2, ($4,A6)
022CDE: 4442           neg.w   D2
022CE0: D46D 1B88      add.w   ($1b88,A5), D2
022CE4: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022CEA: 5342           subq.w  #1, D2
022CEC: 4A2D 3BCA      tst.b   ($3bca,A5)
022CF0: 6706           beq     $22cf8
022CF2: 4EBA 00F0      jsr     ($f0,PC) ; ($22de4)
022CF6: 600C           bra     $22d04
022CF8: 906D 3B6C      sub.w   ($3b6c,A5), D0
022CFC: 926D 3B70      sub.w   ($3b70,A5), D1
022D00: 51CA FFF6      dbra    D2, $22cf8
022D04: 48A7 C000      movem.w D0-D1, -(A7)
022D08: 4EBA FED4      jsr     (-$12c,PC) ; ($22bde)
022D0C: 6D0C           blt     $22d1a
022D0E: 4C9F 0003      movem.w (A7)+, D0-D1
022D12: 1D7C 0001 0003 move.b  #$1, ($3,A6)
022D18: 6012           bra     $22d2c
022D1A: 584F           addq.w  #4, A7
022D1C: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022D22: 3D6D 1B88 0004 move.w  ($1b88,A5), ($4,A6)
022D28: 422E 0003      clr.b   ($3,A6)
022D2C: 4E75           rts
022D2E: 302D 3B4E      move.w  ($3b4e,A5), D0
022D32: 6A02           bpl     $22d36
022D34: 4440           neg.w   D0
022D36: 0C40 1C00      cmpi.w  #$1c00, D0
022D3A: 6F14           ble     $22d50
022D3C: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022D42: 1D7C 00FF 0003 move.b  #$ff, ($3,A6)
022D48: 3D6D 1B88 0004 move.w  ($1b88,A5), ($4,A6)
022D4E: 4E75           rts
022D50: 302D 1B86      move.w  ($1b86,A5), D0
022D54: 0C40 0BD4      cmpi.w  #$bd4, D0
022D58: 6C14           bge     $22d6e
022D5A: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022D60: 1D7C 00FF 0003 move.b  #$ff, ($3,A6)
022D66: 3D6D 1B88 0004 move.w  ($1b88,A5), ($4,A6)
022D6C: 4E75           rts
022D6E: 0C40 142C      cmpi.w  #$142c, D0
022D72: 6F14           ble     $22d88
022D74: 4CAD 0003 1B84 movem.w ($1b84,A5), D0-D1
022D7A: 1D7C 00FF 0003 move.b  #$ff, ($3,A6)
022D80: 3D6D 1B88 0004 move.w  ($1b88,A5), ($4,A6)
022D86: 4E75           rts
022D88: 4CAD 0006 1B84 movem.w ($1b84,A5), D1-D2
022D8E: 302D 1B88      move.w  ($1b88,A5), D0
022D92: 48E7 1000      movem.l D3, -(A7)
022D96: 4A2D 3BCA      tst.b   ($3bca,A5)
022D9A: 6706           beq     $22da2
022D9C: 4EBA 00BC      jsr     ($bc,PC) ; ($22e5a)
022DA0: 601A           bra     $22dbc
022DA2: 5340           subq.w  #1, D0
022DA4: 6716           beq     $22dbc
022DA6: 926D 3B6C      sub.w   ($3b6c,A5), D1
022DAA: 946D 3B70      sub.w   ($3b70,A5), D2
022DAE: 3601           move.w  D1, D3
022DB0: 6A02           bpl     $22db4
022DB2: 4443           neg.w   D3
022DB4: 0C43 1BD0      cmpi.w  #$1bd0, D3
022DB8: 6502           bcs     $22dbc
022DBA: 60E6           bra     $22da2
022DBC: 3D41 0016      move.w  D1, ($16,A6)
022DC0: 3D42 0018      move.w  D2, ($18,A6)
022DC4: 4CDF 0008      movem.l (A7)+, D3
022DC8: 3D40 001E      move.w  D0, ($1e,A6)
022DCC: 48E7 4000      movem.l D1, -(A7)
022DD0: 4EB8 4F84      jsr     $4f84.w
022DD4: 4CDF 0002      movem.l (A7)+, D1
022DD8: 3D40 001A      move.w  D0, ($1a,A6)
022DDC: 1D7C 0010 0003 move.b  #$10, ($3,A6)
022DE2: 4E75           rts
022DE4: 3800           move.w  D0, D4
022DE6: 3A01           move.w  D1, D5
022DE8: 362D 3B68      move.w  ($3b68,A5), D3
022DEC: 302D 1B88      move.w  ($1b88,A5), D0
022DF0: E448           lsr.w   #2, D0
022DF2: 4A2D 3BCA      tst.b   ($3bca,A5)
022DF6: 6A04           bpl     $22dfc
022DF8: 9600           sub.b   D0, D3
022DFA: 6002           bra     $22dfe
022DFC: D600           add.b   D0, D3
022DFE: 7C00           moveq   #$0, D6
022E00: 7000           moveq   #$0, D0
022E02: 1003           move.b  D3, D0
022E04: 4EB9 0000 201A jsr     $201a.l
022E0A: 48C0           ext.l   D0
022E0C: 0680 0000 0001 addi.l  #$1, D0
022E12: D080           add.l   D0, D0
022E14: E480           asr.l   #2, D0
022E16: C1ED 3B6A      muls.w  ($3b6a,A5), D0
022E1A: D080           add.l   D0, D0
022E1C: D080           add.l   D0, D0
022E1E: 4840           swap    D0
022E20: 9840           sub.w   D0, D4
022E22: 48C1           ext.l   D1
022E24: 0681 0000 0001 addi.l  #$1, D1
022E2A: D281           add.l   D1, D1
022E2C: E481           asr.l   #2, D1
022E2E: C3ED 3B6A      muls.w  ($3b6a,A5), D1
022E32: D281           add.l   D1, D1
022E34: D281           add.l   D1, D1
022E36: 4841           swap    D1
022E38: 9A41           sub.w   D1, D5
022E3A: 5246           addq.w  #1, D6
022E3C: 0246 0003      andi.w  #$3, D6
022E40: 4A46           tst.w   D6
022E42: 660C           bne     $22e50
022E44: 4A2D 3BCA      tst.b   ($3bca,A5)
022E48: 6A04           bpl     $22e4e
022E4A: 5203           addq.b  #1, D3
022E4C: 6002           bra     $22e50
022E4E: 5303           subq.b  #1, D3
022E50: 51CA FFAE      dbra    D2, $22e00
022E54: 3004           move.w  D4, D0
022E56: 3205           move.w  D5, D1
022E58: 4E75           rts
022E5A: 3801           move.w  D1, D4
022E5C: 3A02           move.w  D2, D5
022E5E: 362D 3B68      move.w  ($3b68,A5), D3
022E62: 3400           move.w  D0, D2
022E64: E448           lsr.w   #2, D0
022E66: 4A2D 3BCA      tst.b   ($3bca,A5)
022E6A: 6A04           bpl     $22e70
022E6C: 9600           sub.b   D0, D3
022E6E: 6002           bra     $22e72
022E70: D600           add.b   D0, D3
022E72: 7C00           moveq   #$0, D6
022E74: 7000           moveq   #$0, D0
022E76: 1003           move.b  D3, D0
022E78: 4EB9 0000 201A jsr     $201a.l
022E7E: 48C0           ext.l   D0
022E80: 0680 0000 0001 addi.l  #$1, D0
022E86: D080           add.l   D0, D0
022E88: E480           asr.l   #2, D0
022E8A: C1ED 3B6A      muls.w  ($3b6a,A5), D0
022E8E: D080           add.l   D0, D0
022E90: D080           add.l   D0, D0
022E92: 4840           swap    D0
022E94: 9840           sub.w   D0, D4
022E96: 48C1           ext.l   D1
022E98: 0681 0000 0001 addi.l  #$1, D1
022E9E: D281           add.l   D1, D1
022EA0: E481           asr.l   #2, D1
022EA2: C3ED 3B6A      muls.w  ($3b6a,A5), D1
022EA6: D281           add.l   D1, D1
022EA8: D281           add.l   D1, D1
022EAA: 4841           swap    D1
022EAC: 9A41           sub.w   D1, D5
022EAE: 3004           move.w  D4, D0
022EB0: 6A02           bpl     $22eb4
022EB2: 4440           neg.w   D0
022EB4: 0C40 1BD0      cmpi.w  #$1bd0, D0
022EB8: 6520           bcs     $22eda
022EBA: 5342           subq.w  #1, D2
022EBC: 6700 001C      beq     $22eda
022EC0: 5246           addq.w  #1, D6
022EC2: 0246 0003      andi.w  #$3, D6
022EC6: 4A46           tst.w   D6
022EC8: 660C           bne     $22ed6
022ECA: 4A2D 3BCA      tst.b   ($3bca,A5)
022ECE: 6A04           bpl     $22ed4
022ED0: 5203           addq.b  #1, D3
022ED2: 6002           bra     $22ed6
022ED4: 5303           subq.b  #1, D3
022ED6: 6000 FF9C      bra     $22e74
022EDA: 3002           move.w  D2, D0
022EDC: 3204           move.w  D4, D1
022EDE: 3405           move.w  D5, D2
022EE0: 4E75           rts
