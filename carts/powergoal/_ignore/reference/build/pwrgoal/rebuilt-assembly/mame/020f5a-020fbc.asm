020F5A: 6000 0034           bra     $20f90
020F5E: 4A2A 005F           tst.b   ($5f,A2)
020F62: 6B2C                bmi     $20f90
020F64: 4A6D FC48           tst.w   (-$3b8,A5)
020F68: 660A                bne     $20f74
020F6A: 257C 0002 22A4 00E6 move.l  #$222a4, ($e6,A2)
020F72: 601A                bra     $20f8e
020F74: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020F7A: 660A                bne     $20f86
020F7C: 257C 0002 22A4 00E6 move.l  #$222a4, ($e6,A2)
020F84: 6008                bra     $20f8e
020F86: 257C 0002 22A4 00E6 move.l  #$222a4, ($e6,A2)
020F8E: 4E75                rts
020F90: 4A6D FC48           tst.w   (-$3b8,A5)
020F94: 660A                bne     $20fa0
020F96: 257C 0002 22B4 00E6 move.l  #$222b4, ($e6,A2)
020F9E: 601A                bra     $20fba
020FA0: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
020FA6: 660A                bne     $20fb2
020FA8: 257C 0002 22B4 00E6 move.l  #$222b4, ($e6,A2)
020FB0: 6008                bra     $20fba
020FB2: 257C 0002 22B4 00E6 move.l  #$222b4, ($e6,A2)
020FBA: 4E75                rts
