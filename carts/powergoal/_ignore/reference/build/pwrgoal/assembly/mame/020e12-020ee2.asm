020E12: 6000 005E           bra     $20e72
020E16: 4A2A 005F           tst.b   ($5f,A2)
020E1A: 6B56                bmi     $20e72
020E1C: 4A6D FC48           tst.w   (-$3b8,A5)
020E20: 660A                bne     $20e2c
020E22: 257C 0002 270C 00F6 move.l  #$2270c, ($f6,A2)
020E2A: 601A                bra     $20e46
020E2C: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020E32: 660A                bne     $20e3e
020E34: 257C 0002 270C 00F6 move.l  #$2270c, ($f6,A2)
020E3C: 6008                bra     $20e46
020E3E: 257C 0002 270C 00F6 move.l  #$2270c, ($f6,A2)
020E46: 4A6D FC48           tst.w   (-$3b8,A5)
020E4A: 660A                bne     $20e56
020E4C: 257C 0002 2254 00E6 move.l  #$22254, ($e6,A2)
020E54: 601A                bra     $20e70
020E56: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020E5C: 660A                bne     $20e68
020E5E: 257C 0002 2254 00E6 move.l  #$22254, ($e6,A2)
020E66: 6008                bra     $20e70
020E68: 257C 0002 2254 00E6 move.l  #$22254, ($e6,A2)
020E70: 4E75                rts
020E72: 4A6D FC48           tst.w   (-$3b8,A5)
020E76: 660A                bne     $20e82
020E78: 257C 0002 2716 00F6 move.l  #$22716, ($f6,A2)
020E80: 601A                bra     $20e9c
020E82: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020E88: 660A                bne     $20e94
020E8A: 257C 0002 2716 00F6 move.l  #$22716, ($f6,A2)
020E92: 6008                bra     $20e9c
020E94: 257C 0002 2716 00F6 move.l  #$22716, ($f6,A2)
020E9C: 4A6D FC48           tst.w   (-$3b8,A5)
020EA0: 660A                bne     $20eac
020EA2: 257C 0002 226C 00E6 move.l  #$2226c, ($e6,A2)
020EAA: 601A                bra     $20ec6
020EAC: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020EB2: 660A                bne     $20ebe
020EB4: 257C 0002 226C 00E6 move.l  #$2226c, ($e6,A2)
020EBC: 6008                bra     $20ec6
020EBE: 257C 0002 226C 00E6 move.l  #$2226c, ($e6,A2)
020EC6: 4E75                rts
020EC8: 0812 0000           btst    #$0, (A2)
020ECC: 6600 0078           bne     $20f46
020ED0: 0C2A 0080 005F      cmpi.b  #-$80, ($5f,A2)
020ED6: 6610                bne     $20ee8
020ED8: 4A2A 00F1           tst.b   ($f1,A2)
020EDC: 6A06                bpl     $20ee4
020EDE: 6000 000E           bra     $20eee
