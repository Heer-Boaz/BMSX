020EE4: 6000 0034           bra     $20f1a
020EE8: 4A2A 005F           tst.b   ($5f,A2)
020EEC: 6B2C                bmi     $20f1a
020EEE: 4A6D FC48           tst.w   (-$3b8,A5)
020EF2: 660A                bne     $20efe
020EF4: 257C 0002 2284 00E6 move.l  #$22284, ($e6,A2)
020EFC: 601A                bra     $20f18
020EFE: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020F04: 660A                bne     $20f10
020F06: 257C 0002 2284 00E6 move.l  #$22284, ($e6,A2)
020F0E: 6008                bra     $20f18
020F10: 257C 0002 2284 00E6 move.l  #$22284, ($e6,A2)
020F18: 4E75                rts
020F1A: 4A6D FC48           tst.w   (-$3b8,A5)
020F1E: 660A                bne     $20f2a
020F20: 257C 0002 2294 00E6 move.l  #$22294, ($e6,A2)
020F28: 601A                bra     $20f44
020F2A: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020F30: 660A                bne     $20f3c
020F32: 257C 0002 2294 00E6 move.l  #$22294, ($e6,A2)
020F3A: 6008                bra     $20f44
020F3C: 257C 0002 2294 00E6 move.l  #$22294, ($e6,A2)
020F44: 4E75                rts
020F46: 4A2A 005F           tst.b   ($5f,A2)
020F4A: 6600 0012           bne     $20f5e
020F4E: 4A2A 00F1           tst.b   ($f1,A2)
020F52: 6A06                bpl     $20f5a
020F54: 6000 000E           bra     $20f64
