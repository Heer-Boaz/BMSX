020D48: 6000 005E           bra     $20da8
020D4C: 4A2A 005F           tst.b   ($5f,A2)
020D50: 6B56                bmi     $20da8
020D52: 4A6D FC48           tst.w   (-$3b8,A5)
020D56: 660A                bne     $20d62
020D58: 257C 0002 26F8 00F6 move.l  #$226f8, ($f6,A2)
020D60: 601A                bra     $20d7c
020D62: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020D68: 660A                bne     $20d74
020D6A: 257C 0002 26F8 00F6 move.l  #$226f8, ($f6,A2)
020D72: 6008                bra     $20d7c
020D74: 257C 0002 26F8 00F6 move.l  #$226f8, ($f6,A2)
020D7C: 4A6D FC48           tst.w   (-$3b8,A5)
020D80: 660A                bne     $20d8c
020D82: 257C 0002 2224 00E6 move.l  #$22224, ($e6,A2)
020D8A: 601A                bra     $20da6
020D8C: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020D92: 660A                bne     $20d9e
020D94: 257C 0002 2224 00E6 move.l  #$22224, ($e6,A2)
020D9C: 6008                bra     $20da6
020D9E: 257C 0002 2224 00E6 move.l  #$22224, ($e6,A2)
020DA6: 4E75                rts
020DA8: 4A6D FC48           tst.w   (-$3b8,A5)
020DAC: 660A                bne     $20db8
020DAE: 257C 0002 2702 00F6 move.l  #$22702, ($f6,A2)
020DB6: 601A                bra     $20dd2
020DB8: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020DBE: 660A                bne     $20dca
020DC0: 257C 0002 2702 00F6 move.l  #$22702, ($f6,A2)
020DC8: 6008                bra     $20dd2
020DCA: 257C 0002 2702 00F6 move.l  #$22702, ($f6,A2)
020DD2: 4A6D FC48           tst.w   (-$3b8,A5)
020DD6: 660A                bne     $20de2
020DD8: 257C 0002 223C 00E6 move.l  #$2223c, ($e6,A2)
020DE0: 601A                bra     $20dfc
020DE2: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020DE8: 660A                bne     $20df4
020DEA: 257C 0002 223C 00E6 move.l  #$2223c, ($e6,A2)
020DF2: 6008                bra     $20dfc
020DF4: 257C 0002 223C 00E6 move.l  #$2223c, ($e6,A2)
020DFC: 4E75                rts
020DFE: 4A2A 005F           tst.b   ($5f,A2)
020E02: 6600 0012           bne     $20e16
020E06: 4A2A 00F1           tst.b   ($f1,A2)
020E0A: 6A06                bpl     $20e12
020E0C: 6000 000E           bra     $20e1c
