01FC26: 0812 0000           btst    #$0, (A2)
01FC2A: 672A                beq     $1fc56
01FC2C: 4A2A 005F           tst.b   ($5f,A2)
01FC30: 6B12                bmi     $1fc44
01FC32: 0C2A 0040 005F      cmpi.b  #$40, ($5f,A2)
01FC38: 6F08                ble     $1fc42
01FC3A: 157C 0040 005F      move.b  #$40, ($5f,A2)
01FC40: 4E75                rts
01FC42: 4E75                rts
01FC44: 0C2A 00C0 005F      cmpi.b  #-$40, ($5f,A2)
01FC4A: 6C08                bge     $1fc54
01FC4C: 157C 00C0 005F      move.b  #$c0, ($5f,A2)
01FC52: 4E75                rts
01FC54: 4E75                rts
01FC56: 4A2A 005F           tst.b   ($5f,A2)
01FC5A: 6B12                bmi     $1fc6e
01FC5C: 0C2A 0040 005F      cmpi.b  #$40, ($5f,A2)
01FC62: 6C08                bge     $1fc6c
01FC64: 157C 0040 005F      move.b  #$40, ($5f,A2)
01FC6A: 4E75                rts
01FC6C: 4E75                rts
01FC6E: 0C2A 00C0 005F      cmpi.b  #-$40, ($5f,A2)
01FC74: 6F08                ble     $1fc7e
01FC76: 157C 00C0 005F      move.b  #$c0, ($5f,A2)
01FC7C: 4E75                rts
01FC7E: 4E75                rts
01FC80: 082A 0000 0028      btst    #$0, ($28,A2)
01FC86: 6612                bne     $1fc9a
01FC88: 0812 0000           btst    #$0, (A2)
01FC8C: 6706                beq     $1fc94
01FC8E: 303C 0010           move.w  #$10, D0
01FC92: 6004                bra     $1fc98
01FC94: 303C 0070           move.w  #$70, D0
01FC98: 603A                bra     $1fcd4
01FC9A: 082A 0001 0028      btst    #$1, ($28,A2)
01FCA0: 6612                bne     $1fcb4
01FCA2: 0812 0000           btst    #$0, (A2)
01FCA6: 6706                beq     $1fcae
01FCA8: 303C 00F0           move.w  #$f0, D0
01FCAC: 6004                bra     $1fcb2
01FCAE: 303C 0090           move.w  #$90, D0
01FCB2: 6020                bra     $1fcd4
01FCB4: 082A 0002 0028      btst    #$2, ($28,A2)
01FCBA: 6606                bne     $1fcc2
01FCBC: 303C 0000           move.w  #$0, D0
01FCC0: 6012                bra     $1fcd4
01FCC2: 082A 0003 0028      btst    #$3, ($28,A2)
01FCC8: 6606                bne     $1fcd0
01FCCA: 303C 0080           move.w  #$80, D0
01FCCE: 6004                bra     $1fcd4
01FCD0: 302A 005E           move.w  ($5e,A2), D0
01FCD4: 4EBA FDA2           jsr     (-$25e,PC) ; ($1fa78)
01FCD8: 4E75                rts
01FCDA: 3B6A 0006 3B4E      move.w  ($6,A2), ($3b4e,A5)
01FCE0: 3B6A 0008 3B50      move.w  ($8,A2), ($3b50,A5)
01FCE6: 322A 00EC           move.w  ($ec,A2), D1
01FCEA: 0241 0007           andi.w  #$7, D1
01FCEE: 3030 1400           move.w  (A0,D1.w*4), D0
01FCF2: 3230 1402           move.w  ($2,A0,D1.w*4), D1
01FCF6: D16D 3B4E           add.w   D0, ($3b4e,A5)
01FCFA: D36D 3B50           add.w   D1, ($3b50,A5)
01FCFE: 302D 3B4E           move.w  ($3b4e,A5), D0
01FD02: 3200                move.w  D0, D1
01FD04: 6A02                bpl     $1fd08
01FD06: 4441                neg.w   D1
01FD08: 0C41 1C00           cmpi.w  #$1c00, D1
01FD0C: 6304                bls     $1fd12
01FD0E: 323C 1C00           move.w  #$1c00, D1
01FD12: 4A40                tst.w   D0
01FD14: 6A06                bpl     $1fd1c
01FD16: 4441                neg.w   D1
01FD18: 3B41 3B4E           move.w  D1, ($3b4e,A5)
01FD1C: 4E75                rts
01FD1E: 082A 0004 0028      btst    #$4, ($28,A2)
01FD24: 670C                beq     $1fd32
01FD26: 082A 0005 0028      btst    #$5, ($28,A2)
01FD2C: 6700 000C           beq     $1fd3a
01FD30: 4E75                rts
01FD32: 1D7C 0001 0034      move.b  #$1, ($34,A6)
01FD38: 4E75                rts
01FD3A: 1D7C 0002 0034      move.b  #$2, ($34,A6)
01FD40: 4E75                rts
01FD42: 302A 00EC           move.w  ($ec,A2), D0
01FD46: 0240 0007           andi.w  #$7, D0
01FD4A: 41FA 02BE           lea     ($2be,PC) ; ($2000a), A0
01FD4E: 2070 0400           movea.l (A0,D0.w*4), A0
01FD52: 4ED0                jmp     (A0)
01FD54: 4A6D FC48           tst.w   (-$3b8,A5)
01FD58: 660A                bne     $1fd64
01FD5A: 257C 0002 1B04 00E6 move.l  #$21b04, ($e6,A2)
01FD62: 601A                bra     $1fd7e
01FD64: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FD6A: 660A                bne     $1fd76
01FD6C: 257C 0002 1B04 00E6 move.l  #$21b04, ($e6,A2)
01FD74: 6008                bra     $1fd7e
01FD76: 257C 0002 1BAC 00E6 move.l  #$21bac, ($e6,A2)
01FD7E: 4A6D FC48           tst.w   (-$3b8,A5)
01FD82: 660A                bne     $1fd8e
01FD84: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
01FD8C: 601A                bra     $1fda8
01FD8E: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FD94: 660A                bne     $1fda0
01FD96: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
01FD9E: 6008                bra     $1fda8
01FDA0: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
01FDA8: 4E75                rts
01FDAA: 4A6D FC48           tst.w   (-$3b8,A5)
01FDAE: 660A                bne     $1fdba
01FDB0: 257C 0002 1B20 00E6 move.l  #$21b20, ($e6,A2)
01FDB8: 601A                bra     $1fdd4
01FDBA: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FDC0: 660A                bne     $1fdcc
01FDC2: 257C 0002 1B20 00E6 move.l  #$21b20, ($e6,A2)
01FDCA: 6008                bra     $1fdd4
01FDCC: 257C 0002 1BC8 00E6 move.l  #$21bc8, ($e6,A2)
01FDD4: 4A6D FC48           tst.w   (-$3b8,A5)
01FDD8: 660A                bne     $1fde4
01FDDA: 257C 0002 2630 00F6 move.l  #$22630, ($f6,A2)
01FDE2: 601A                bra     $1fdfe
01FDE4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FDEA: 660A                bne     $1fdf6
01FDEC: 257C 0002 2630 00F6 move.l  #$22630, ($f6,A2)
01FDF4: 6008                bra     $1fdfe
01FDF6: 257C 0002 2630 00F6 move.l  #$22630, ($f6,A2)
01FDFE: 4E75                rts
01FE00: 4A6D FC48           tst.w   (-$3b8,A5)
01FE04: 660A                bne     $1fe10
01FE06: 257C 0002 1B3C 00E6 move.l  #$21b3c, ($e6,A2)
01FE0E: 601A                bra     $1fe2a
01FE10: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FE16: 660A                bne     $1fe22
01FE18: 257C 0002 1B3C 00E6 move.l  #$21b3c, ($e6,A2)
01FE20: 6008                bra     $1fe2a
01FE22: 257C 0002 1BE4 00E6 move.l  #$21be4, ($e6,A2)
01FE2A: 4A6D FC48           tst.w   (-$3b8,A5)
01FE2E: 660A                bne     $1fe3a
01FE30: 257C 0002 263C 00F6 move.l  #$2263c, ($f6,A2)
01FE38: 601A                bra     $1fe54
01FE3A: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FE40: 660A                bne     $1fe4c
01FE42: 257C 0002 263C 00F6 move.l  #$2263c, ($f6,A2)
01FE4A: 6008                bra     $1fe54
01FE4C: 257C 0002 263C 00F6 move.l  #$2263c, ($f6,A2)
01FE54: 4E75                rts
01FE56: 4A6D FC48           tst.w   (-$3b8,A5)
01FE5A: 660A                bne     $1fe66
01FE5C: 257C 0002 1B58 00E6 move.l  #$21b58, ($e6,A2)
01FE64: 601A                bra     $1fe80
01FE66: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FE6C: 660A                bne     $1fe78
01FE6E: 257C 0002 1B58 00E6 move.l  #$21b58, ($e6,A2)
01FE76: 6008                bra     $1fe80
01FE78: 257C 0002 1C00 00E6 move.l  #$21c00, ($e6,A2)
01FE80: 4A6D FC48           tst.w   (-$3b8,A5)
01FE84: 660A                bne     $1fe90
01FE86: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FE8E: 601A                bra     $1feaa
01FE90: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FE96: 660A                bne     $1fea2
01FE98: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FEA0: 6008                bra     $1feaa
01FEA2: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FEAA: 4E75                rts
01FEAC: 4A6D FC48           tst.w   (-$3b8,A5)
01FEB0: 660A                bne     $1febc
01FEB2: 257C 0002 1B74 00E6 move.l  #$21b74, ($e6,A2)
01FEBA: 601A                bra     $1fed6
01FEBC: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FEC2: 660A                bne     $1fece
01FEC4: 257C 0002 1B74 00E6 move.l  #$21b74, ($e6,A2)
01FECC: 6008                bra     $1fed6
01FECE: 257C 0002 1C1C 00E6 move.l  #$21c1c, ($e6,A2)
01FED6: 4A6D FC48           tst.w   (-$3b8,A5)
01FEDA: 660A                bne     $1fee6
01FEDC: 257C 0002 2654 00F6 move.l  #$22654, ($f6,A2)
01FEE4: 601A                bra     $1ff00
01FEE6: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FEEC: 660A                bne     $1fef8
01FEEE: 257C 0002 2654 00F6 move.l  #$22654, ($f6,A2)
01FEF6: 6008                bra     $1ff00
01FEF8: 257C 0002 2654 00F6 move.l  #$22654, ($f6,A2)
01FF00: 4E75                rts
01FF02: 4A6D FC48           tst.w   (-$3b8,A5)
01FF06: 660A                bne     $1ff12
01FF08: 257C 0002 1B90 00E6 move.l  #$21b90, ($e6,A2)
01FF10: 601A                bra     $1ff2c
01FF12: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FF18: 660A                bne     $1ff24
01FF1A: 257C 0002 1B90 00E6 move.l  #$21b90, ($e6,A2)
01FF22: 6008                bra     $1ff2c
01FF24: 257C 0002 1C38 00E6 move.l  #$21c38, ($e6,A2)
01FF2C: 4A6D FC48           tst.w   (-$3b8,A5)
01FF30: 660A                bne     $1ff3c
01FF32: 257C 0002 2660 00F6 move.l  #$22660, ($f6,A2)
01FF3A: 601A                bra     $1ff56
01FF3C: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FF42: 660A                bne     $1ff4e
01FF44: 257C 0002 2660 00F6 move.l  #$22660, ($f6,A2)
01FF4C: 6008                bra     $1ff56
01FF4E: 257C 0002 2660 00F6 move.l  #$22660, ($f6,A2)
01FF56: 4E75                rts
01FF58: 0812 0000           btst    #$0, (A2)
01FF5C: 6656                bne     $1ffb4
01FF5E: 4A6D FC48           tst.w   (-$3b8,A5)
01FF62: 660A                bne     $1ff6e
01FF64: 257C 0002 1B58 00E6 move.l  #$21b58, ($e6,A2)
01FF6C: 601A                bra     $1ff88
01FF6E: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FF74: 660A                bne     $1ff80
01FF76: 257C 0002 1B58 00E6 move.l  #$21b58, ($e6,A2)
01FF7E: 6008                bra     $1ff88
01FF80: 257C 0002 1C00 00E6 move.l  #$21c00, ($e6,A2)
01FF88: 4A6D FC48           tst.w   (-$3b8,A5)
01FF8C: 660A                bne     $1ff98
01FF8E: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FF96: 601A                bra     $1ffb2
01FF98: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FF9E: 660A                bne     $1ffaa
01FFA0: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FFA8: 6008                bra     $1ffb2
01FFAA: 257C 0002 2648 00F6 move.l  #$22648, ($f6,A2)
01FFB2: 6054                bra     $20008
01FFB4: 4A6D FC48           tst.w   (-$3b8,A5)
01FFB8: 660A                bne     $1ffc4
01FFBA: 257C 0002 1B04 00E6 move.l  #$21b04, ($e6,A2)
01FFC2: 601A                bra     $1ffde
01FFC4: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FFCA: 660A                bne     $1ffd6
01FFCC: 257C 0002 1B04 00E6 move.l  #$21b04, ($e6,A2)
01FFD4: 6008                bra     $1ffde
01FFD6: 257C 0002 1BAC 00E6 move.l  #$21bac, ($e6,A2)
01FFDE: 4A6D FC48           tst.w   (-$3b8,A5)
01FFE2: 660A                bne     $1ffee
01FFE4: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
01FFEC: 601A                bra     $20008
01FFEE: 0C6D 0001 FC48      cmpi.w  #$1, (-$3b8,A5)
01FFF4: 660A                bne     $20000
01FFF6: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
01FFFE: 6008                bra     $20008
020000: 257C 0002 2624 00F6 move.l  #$22624, ($f6,A2)
020008: 4E75                rts
