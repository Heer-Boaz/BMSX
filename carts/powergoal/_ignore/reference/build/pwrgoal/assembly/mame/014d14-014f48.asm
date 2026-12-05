014D14: 302A 0028      move.w  ($28,A2), D0
014D18: 0240 000F      andi.w  #$f, D0
014D1C: 3200           move.w  D0, D1
014D1E: 0C40 000F      cmpi.w  #$f, D0
014D22: 6708           beq     $14d2c
014D24: 303B 02CE      move.w  (-$32,PC,D0.w*2), D0
014D28: 3540 005C      move.w  D0, ($5c,A2)
014D2C: 4E75           rts
014D2E: 082A 0006 0001 btst    #$6, ($1,A2)
014D34: 6600 00DE      bne     $14e14
014D38: 426A 0090      clr.w   ($90,A2)
014D3C: 426A 0094      clr.w   ($94,A2)
014D40: 082A 0004 002A btst    #$4, ($2a,A2)
014D46: 6700 0DD0      beq     $15b18
014D4A: 082A 0005 002A btst    #$5, ($2a,A2)
014D50: 6640           bne     $14d92
014D52: 4A6A 0078      tst.w   ($78,A2)
014D56: 6A3C           bpl     $14d94
014D58: 0C6A 0040 005C cmpi.w  #$40, ($5c,A2)
014D5E: 6700 15C6      beq     $16326
014D62: 0C6A 00C0 005C cmpi.w  #$c0, ($5c,A2)
014D68: 6700 15C2      beq     $1632c
014D6C: 0C6A 0020 005E cmpi.w  #$20, ($5e,A2)
014D72: 6F00 168A      ble     $163fe
014D76: 0C6A 00C0 005E cmpi.w  #$c0, ($5e,A2)
014D7C: 6C00 1680      bge     $163fe
014D80: 0C6A 0060 005E cmpi.w  #$60, ($5e,A2)
014D86: 6D0A           blt     $14d92
014D88: 0C6A 00A0 005E cmpi.w  #$a0, ($5e,A2)
014D8E: 6F00 166E      ble     $163fe
014D92: 4E75           rts
014D94: 4A6A 005C      tst.w   ($5c,A2)
014D98: 6708           beq     $14da2
014D9A: 0C6A 0080 005C cmpi.w  #$80, ($5c,A2)
014DA0: 661E           bne     $14dc0
014DA2: 0C6A 0100 0080 cmpi.w  #$100, ($80,A2)
014DA8: 6E4C           bgt     $14df6
014DAA: 4EB9 0000 1FBE jsr     $1fbe.l
014DB0: 302D E860      move.w  (-$17a0,A5), D0
014DB4: 0240 0001      andi.w  #$1, D0
014DB8: 6700 1388      beq     $16142
014DBC: 6000 131E      bra     $160dc
014DC0: 0C6A 0040 005C cmpi.w  #$40, ($5c,A2)
014DC6: 6700 155E      beq     $16326
014DCA: 0C6A 00C0 005C cmpi.w  #$c0, ($5c,A2)
014DD0: 6700 155A      beq     $1632c
014DD4: 0C6A 0020 005E cmpi.w  #$20, ($5e,A2)
014DDA: 6F28           ble     $14e04
014DDC: 0C6A 00C0 005E cmpi.w  #$c0, ($5e,A2)
014DE2: 6C20           bge     $14e04
014DE4: 0C6A 0060 005E cmpi.w  #$60, ($5e,A2)
014DEA: 6D26           blt     $14e12
014DEC: 0C6A 00A0 005E cmpi.w  #$a0, ($5e,A2)
014DF2: 6F10           ble     $14e04
014DF4: 4E75           rts
014DF6: 0C6A 01A0 0080 cmpi.w  #$1a0, ($80,A2)
014DFC: 6E00 0006      bgt     $14e04
014E00: 6000 13B0      bra     $161b2
014E04: 0C6A 0200 0080 cmpi.w  #$200, ($80,A2)
014E0A: 6F00 125E      ble     $1606a
014E0E: 6000 15EE      bra     $163fe
014E12: 4E75           rts
014E14: 4A2A 0094      tst.b   ($94,A2)
014E18: 6622           bne     $14e3c
014E1A: 4A2A 0090      tst.b   ($90,A2)
014E1E: 6600 00F0      bne     $14f10
014E22: 426A 0092      clr.w   ($92,A2)
014E26: 082A 0004 0029 btst    #$4, ($29,A2)
014E2C: 6708           beq     $14e36
014E2E: 426A 0094      clr.w   ($94,A2)
014E32: 6000 00BE      bra     $14ef2
014E36: 356A 005C 008A move.w  ($5c,A2), ($8a,A2)
014E3C: 356A 008A 005C move.w  ($8a,A2), ($5c,A2)
014E42: 522A 0094      addq.b  #1, ($94,A2)
014E46: 0C2A 0005 0094 cmpi.b  #$5, ($94,A2)
014E4C: 6E12           bgt     $14e60
014E4E: 082A 0004 002B btst    #$4, ($2b,A2)
014E54: 6602           bne     $14e58
014E56: 4E75           rts
014E58: 426A 0094      clr.w   ($94,A2)
014E5C: 6000 0B76      bra     $159d4
014E60: 47FA 0B6A      lea     ($b6a,PC) ; ($159cc), A3
014E64: 49FA 0C92      lea     ($c92,PC) ; ($15af8), A4
014E68: 426A 00A4      clr.w   ($a4,A2)
014E6C: 3C1C           move.w  (A4)+, D6
014E6E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
014E74: 357C 0008 0088 move.w  #$8, ($88,A2)
014E7A: 357C 0008 0004 move.w  #$8, ($4,A2)
014E80: 6100 20AE      bsr     $16f30
014E84: 3A2A 00A4      move.w  ($a4,A2), D5
014E88: 4EBA 24DE      jsr     ($24de,PC) ; ($17368)
014E8C: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
014E92: 51CE 000A      dbra    D6, $14e9e
014E96: 506A 00A4      addq.w  #8, ($a4,A2)
014E9A: 3C1C           move.w  (A4)+, D6
014E9C: 6B38           bmi     $14ed6
014E9E: 4A2A 0092      tst.b   ($92,A2)
014EA2: 6626           bne     $14eca
014EA4: 082A 0004 002B btst    #$4, ($2b,A2)
014EAA: 670A           beq     $14eb6
014EAC: 08EA 0000 0092 bset    #$0, ($92,A2)
014EB2: 6000 0016      bra     $14eca
014EB6: 0C2A 000A 0094 cmpi.b  #$a, ($94,A2)
014EBC: 6D08           blt     $14ec6
014EBE: 08EA 0001 0092 bset    #$1, ($92,A2)
014EC4: 6004           bra     $14eca
014EC6: 522A 0094      addq.b  #1, ($94,A2)
014ECA: 3F3C 0001      move.w  #$1, -(A7)
014ECE: 4EB8 0974      jsr     $974.w
014ED2: 544F           addq.w  #2, A7
014ED4: 609E           bra     $14e74
014ED6: 426A 0088      clr.w   ($88,A2)
014EDA: 3F3C 0001      move.w  #$1, -(A7)
014EDE: 4EB8 0974      jsr     $974.w
014EE2: 544F           addq.w  #2, A7
014EE4: 082A 0001 0092 btst    #$1, ($92,A2)
014EEA: 6600 0B08      bne     $159f4
014EEE: 6000 0AFA      bra     $159ea
014EF2: 4A2A 0090      tst.b   ($90,A2)
014EF6: 6618           bne     $14f10
014EF8: 426A 008E      clr.w   ($8e,A2)
014EFC: 082A 0005 0029 btst    #$5, ($29,A2)
014F02: 6706           beq     $14f0a
014F04: 426A 0090      clr.w   ($90,A2)
014F08: 4E75           rts
014F0A: 356A 005C 008A move.w  ($5c,A2), ($8a,A2)
014F10: 356A 008A 005C move.w  ($8a,A2), ($5c,A2)
014F16: 522A 0090      addq.b  #1, ($90,A2)
014F1A: 0C2A 0005 0090 cmpi.b  #$5, ($90,A2)
014F20: 6E26           bgt     $14f48
014F22: 082A 0005 002B btst    #$5, ($2b,A2)
014F28: 6602           bne     $14f2c
014F2A: 4E75           rts
014F2C: 426A 0090      clr.w   ($90,A2)
014F30: 102A 005F      move.b  ($5f,A2), D0
014F34: 902A 005D      sub.b   ($5d,A2), D0
014F38: 0600 00A0      addi.b  #-$60, D0
014F3C: 0C00 0040      cmpi.b  #$40, D0
014F40: 6300 0A1A      bls     $1595c
014F44: 6000 084A      bra     $15790
