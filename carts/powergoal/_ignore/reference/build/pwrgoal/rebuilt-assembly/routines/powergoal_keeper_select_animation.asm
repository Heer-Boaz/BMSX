; Keeperbody- en balreeksen kiezen
; C: logic/recovered_keeper_animation.c :: powergoal_keeper_select_animation
; Contract: reconstructed; source SHA256: d6f1539c7d0a95d56523b9040e9098544d30599316299160af1b231cb388845b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fd42, 0x02002a, 0x020312, 0x020800, 0x020ab8, 0x020b6a, 0x020c1c, 0x020cce, 0x020d2c, 0x020ec8, 0x021098
; De indirecte richtingsdoelen zijn handmatig geverifieerd en de bodies staan expliciet in de kaart. Afweerselector20800 schrijft+ec met ADD.B/LSR.W, gebruikt de lage drie indexbits en behoudt de oorspronkelijke f1-signbranch. Herstelselector20ec8 schrijft alleen+e6; de bestaande baloverlaypointer+f6 blijft ongewijzigd. Duikvangstselector20312 gebruikt het bestaande+ec-indexwoord en f1-teken, schrijft de daadwerkelijke richtingliteral naar+ec en kiest beide+e6/+f6-reeksen. Opstaanselector20d2c kiest eveneens body en baloverlay; de tests controleren hun geordende writes en complete geïnitialiseerde reeksen.
; Validation: build/pwrgoal/keeper-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fd42
01FD42: 302A00EC                 move.w  ($ec,A2), D0
01FD46: 02400007                 andi.w  #$7, D0
01FD4A: 41FA02BE                 lea     ($2be,PC) ; ($2000a), A0
01FD4E: 20700400                 movea.l (A0,D0.w*4), A0
01FD52: 4ED0                     jmp     (A0)
01FD54: 4A6DFC48                 tst.w   (-$3b8,A5)
01FD58: 660A                     bne     $1fd64
01FD5A: 257C00021B0400E6         move.l  #$21b04, ($e6,A2)
01FD62: 601A                     bra     $1fd7e
01FD64: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FD6A: 660A                     bne     $1fd76
01FD6C: 257C00021B0400E6         move.l  #$21b04, ($e6,A2)
01FD74: 6008                     bra     $1fd7e
01FD76: 257C00021BAC00E6         move.l  #$21bac, ($e6,A2)
01FD7E: 4A6DFC48                 tst.w   (-$3b8,A5)
01FD82: 660A                     bne     $1fd8e
01FD84: 257C0002262400F6         move.l  #$22624, ($f6,A2)
01FD8C: 601A                     bra     $1fda8
01FD8E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FD94: 660A                     bne     $1fda0
01FD96: 257C0002262400F6         move.l  #$22624, ($f6,A2)
01FD9E: 6008                     bra     $1fda8
01FDA0: 257C0002262400F6         move.l  #$22624, ($f6,A2)
01FDA8: 4E75                     rts
01FDAA: 4A6DFC48                 tst.w   (-$3b8,A5)
01FDAE: 660A                     bne     $1fdba
01FDB0: 257C00021B2000E6         move.l  #$21b20, ($e6,A2)
01FDB8: 601A                     bra     $1fdd4
01FDBA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FDC0: 660A                     bne     $1fdcc
01FDC2: 257C00021B2000E6         move.l  #$21b20, ($e6,A2)
01FDCA: 6008                     bra     $1fdd4
01FDCC: 257C00021BC800E6         move.l  #$21bc8, ($e6,A2)
01FDD4: 4A6DFC48                 tst.w   (-$3b8,A5)
01FDD8: 660A                     bne     $1fde4
01FDDA: 257C0002263000F6         move.l  #$22630, ($f6,A2)
01FDE2: 601A                     bra     $1fdfe
01FDE4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FDEA: 660A                     bne     $1fdf6
01FDEC: 257C0002263000F6         move.l  #$22630, ($f6,A2)
01FDF4: 6008                     bra     $1fdfe
01FDF6: 257C0002263000F6         move.l  #$22630, ($f6,A2)
01FDFE: 4E75                     rts
01FE00: 4A6DFC48                 tst.w   (-$3b8,A5)
01FE04: 660A                     bne     $1fe10
01FE06: 257C00021B3C00E6         move.l  #$21b3c, ($e6,A2)
01FE0E: 601A                     bra     $1fe2a
01FE10: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FE16: 660A                     bne     $1fe22
01FE18: 257C00021B3C00E6         move.l  #$21b3c, ($e6,A2)
01FE20: 6008                     bra     $1fe2a
01FE22: 257C00021BE400E6         move.l  #$21be4, ($e6,A2)
01FE2A: 4A6DFC48                 tst.w   (-$3b8,A5)
01FE2E: 660A                     bne     $1fe3a
01FE30: 257C0002263C00F6         move.l  #$2263c, ($f6,A2)
01FE38: 601A                     bra     $1fe54
01FE3A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FE40: 660A                     bne     $1fe4c
01FE42: 257C0002263C00F6         move.l  #$2263c, ($f6,A2)
01FE4A: 6008                     bra     $1fe54
01FE4C: 257C0002263C00F6         move.l  #$2263c, ($f6,A2)
01FE54: 4E75                     rts
01FE56: 4A6DFC48                 tst.w   (-$3b8,A5)
01FE5A: 660A                     bne     $1fe66
01FE5C: 257C00021B5800E6         move.l  #$21b58, ($e6,A2)
01FE64: 601A                     bra     $1fe80
01FE66: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FE6C: 660A                     bne     $1fe78
01FE6E: 257C00021B5800E6         move.l  #$21b58, ($e6,A2)
01FE76: 6008                     bra     $1fe80
01FE78: 257C00021C0000E6         move.l  #$21c00, ($e6,A2)
01FE80: 4A6DFC48                 tst.w   (-$3b8,A5)
01FE84: 660A                     bne     $1fe90
01FE86: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FE8E: 601A                     bra     $1feaa
01FE90: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FE96: 660A                     bne     $1fea2
01FE98: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FEA0: 6008                     bra     $1feaa
01FEA2: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FEAA: 4E75                     rts
01FEAC: 4A6DFC48                 tst.w   (-$3b8,A5)
01FEB0: 660A                     bne     $1febc
01FEB2: 257C00021B7400E6         move.l  #$21b74, ($e6,A2)
01FEBA: 601A                     bra     $1fed6
01FEBC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FEC2: 660A                     bne     $1fece
01FEC4: 257C00021B7400E6         move.l  #$21b74, ($e6,A2)
01FECC: 6008                     bra     $1fed6
01FECE: 257C00021C1C00E6         move.l  #$21c1c, ($e6,A2)
01FED6: 4A6DFC48                 tst.w   (-$3b8,A5)
01FEDA: 660A                     bne     $1fee6
01FEDC: 257C0002265400F6         move.l  #$22654, ($f6,A2)
01FEE4: 601A                     bra     $1ff00
01FEE6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FEEC: 660A                     bne     $1fef8
01FEEE: 257C0002265400F6         move.l  #$22654, ($f6,A2)
01FEF6: 6008                     bra     $1ff00
01FEF8: 257C0002265400F6         move.l  #$22654, ($f6,A2)
01FF00: 4E75                     rts
01FF02: 4A6DFC48                 tst.w   (-$3b8,A5)
01FF06: 660A                     bne     $1ff12
01FF08: 257C00021B9000E6         move.l  #$21b90, ($e6,A2)
01FF10: 601A                     bra     $1ff2c
01FF12: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FF18: 660A                     bne     $1ff24
01FF1A: 257C00021B9000E6         move.l  #$21b90, ($e6,A2)
01FF22: 6008                     bra     $1ff2c
01FF24: 257C00021C3800E6         move.l  #$21c38, ($e6,A2)
01FF2C: 4A6DFC48                 tst.w   (-$3b8,A5)
01FF30: 660A                     bne     $1ff3c
01FF32: 257C0002266000F6         move.l  #$22660, ($f6,A2)
01FF3A: 601A                     bra     $1ff56
01FF3C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FF42: 660A                     bne     $1ff4e
01FF44: 257C0002266000F6         move.l  #$22660, ($f6,A2)
01FF4C: 6008                     bra     $1ff56
01FF4E: 257C0002266000F6         move.l  #$22660, ($f6,A2)
01FF56: 4E75                     rts
01FF58: 08120000                 btst    #$0, (A2)
01FF5C: 6656                     bne     $1ffb4
01FF5E: 4A6DFC48                 tst.w   (-$3b8,A5)
01FF62: 660A                     bne     $1ff6e
01FF64: 257C00021B5800E6         move.l  #$21b58, ($e6,A2)
01FF6C: 601A                     bra     $1ff88
01FF6E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FF74: 660A                     bne     $1ff80
01FF76: 257C00021B5800E6         move.l  #$21b58, ($e6,A2)
01FF7E: 6008                     bra     $1ff88
01FF80: 257C00021C0000E6         move.l  #$21c00, ($e6,A2)
01FF88: 4A6DFC48                 tst.w   (-$3b8,A5)
01FF8C: 660A                     bne     $1ff98
01FF8E: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FF96: 601A                     bra     $1ffb2
01FF98: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FF9E: 660A                     bne     $1ffaa
01FFA0: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FFA8: 6008                     bra     $1ffb2
01FFAA: 257C0002264800F6         move.l  #$22648, ($f6,A2)
01FFB2: 6054                     bra     $20008
01FFB4: 4A6DFC48                 tst.w   (-$3b8,A5)
01FFB8: 660A                     bne     $1ffc4
01FFBA: 257C00021B0400E6         move.l  #$21b04, ($e6,A2)
01FFC2: 601A                     bra     $1ffde
01FFC4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FFCA: 660A                     bne     $1ffd6
01FFCC: 257C00021B0400E6         move.l  #$21b04, ($e6,A2)
01FFD4: 6008                     bra     $1ffde
01FFD6: 257C00021BAC00E6         move.l  #$21bac, ($e6,A2)
01FFDE: 4A6DFC48                 tst.w   (-$3b8,A5)
01FFE2: 660A                     bne     $1ffee
01FFE4: 257C0002262400F6         move.l  #$22624, ($f6,A2)
01FFEC: 601A                     bra     $20008
01FFEE: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01FFF4: 660A                     bne     $20000
01FFF6: 257C0002262400F6         move.l  #$22624, ($f6,A2)
01FFFE: 6008                     bra     $20008
020000: 257C0002262400F6         move.l  #$22624, ($f6,A2)
020008: 4E75                     rts

; Code interval begins at 0x02002a
02002A: 302A00EC                 move.w  ($ec,A2), D0
02002E: 02400007                 andi.w  #$7, D0
020032: 41FA02BE                 lea     ($2be,PC) ; ($202f2), A0
020036: 20700400                 movea.l (A0,D0.w*4), A0
02003A: 4ED0                     jmp     (A0)
02003C: 4A6DFC48                 tst.w   (-$3b8,A5)
020040: 660A                     bne     $2004c
020042: 257C00021C5400E6         move.l  #$21c54, ($e6,A2)
02004A: 601A                     bra     $20066
02004C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020052: 660A                     bne     $2005e
020054: 257C00021C5400E6         move.l  #$21c54, ($e6,A2)
02005C: 6008                     bra     $20066
02005E: 257C00021D7400E6         move.l  #$21d74, ($e6,A2)
020066: 4A6DFC48                 tst.w   (-$3b8,A5)
02006A: 660A                     bne     $20076
02006C: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
020074: 601A                     bra     $20090
020076: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02007C: 660A                     bne     $20088
02007E: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
020086: 6008                     bra     $20090
020088: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
020090: 4E75                     rts
020092: 4A6DFC48                 tst.w   (-$3b8,A5)
020096: 660A                     bne     $200a2
020098: 257C00021C8400E6         move.l  #$21c84, ($e6,A2)
0200A0: 601A                     bra     $200bc
0200A2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0200A8: 660A                     bne     $200b4
0200AA: 257C00021C8400E6         move.l  #$21c84, ($e6,A2)
0200B2: 6008                     bra     $200bc
0200B4: 257C00021DA400E6         move.l  #$21da4, ($e6,A2)
0200BC: 4A6DFC48                 tst.w   (-$3b8,A5)
0200C0: 660A                     bne     $200cc
0200C2: 257C0002268200F6         move.l  #$22682, ($f6,A2)
0200CA: 601A                     bra     $200e6
0200CC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0200D2: 660A                     bne     $200de
0200D4: 257C0002268200F6         move.l  #$22682, ($f6,A2)
0200DC: 6008                     bra     $200e6
0200DE: 257C0002268200F6         move.l  #$22682, ($f6,A2)
0200E6: 4E75                     rts
0200E8: 4A6DFC48                 tst.w   (-$3b8,A5)
0200EC: 660A                     bne     $200f8
0200EE: 257C00021CB400E6         move.l  #$21cb4, ($e6,A2)
0200F6: 601A                     bra     $20112
0200F8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0200FE: 660A                     bne     $2010a
020100: 257C00021CB400E6         move.l  #$21cb4, ($e6,A2)
020108: 6008                     bra     $20112
02010A: 257C00021DD400E6         move.l  #$21dd4, ($e6,A2)
020112: 4A6DFC48                 tst.w   (-$3b8,A5)
020116: 660A                     bne     $20122
020118: 257C0002269800F6         move.l  #$22698, ($f6,A2)
020120: 601A                     bra     $2013c
020122: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020128: 660A                     bne     $20134
02012A: 257C0002269800F6         move.l  #$22698, ($f6,A2)
020132: 6008                     bra     $2013c
020134: 257C0002269800F6         move.l  #$22698, ($f6,A2)
02013C: 4E75                     rts
02013E: 4A6DFC48                 tst.w   (-$3b8,A5)
020142: 660A                     bne     $2014e
020144: 257C00021CE400E6         move.l  #$21ce4, ($e6,A2)
02014C: 601A                     bra     $20168
02014E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020154: 660A                     bne     $20160
020156: 257C00021CE400E6         move.l  #$21ce4, ($e6,A2)
02015E: 6008                     bra     $20168
020160: 257C00021E0400E6         move.l  #$21e04, ($e6,A2)
020168: 4A6DFC48                 tst.w   (-$3b8,A5)
02016C: 660A                     bne     $20178
02016E: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
020176: 601A                     bra     $20192
020178: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02017E: 660A                     bne     $2018a
020180: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
020188: 6008                     bra     $20192
02018A: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
020192: 4E75                     rts
020194: 4A6DFC48                 tst.w   (-$3b8,A5)
020198: 660A                     bne     $201a4
02019A: 257C00021D1400E6         move.l  #$21d14, ($e6,A2)
0201A2: 601A                     bra     $201be
0201A4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0201AA: 660A                     bne     $201b6
0201AC: 257C00021D1400E6         move.l  #$21d14, ($e6,A2)
0201B4: 6008                     bra     $201be
0201B6: 257C00021E3400E6         move.l  #$21e34, ($e6,A2)
0201BE: 4A6DFC48                 tst.w   (-$3b8,A5)
0201C2: 660A                     bne     $201ce
0201C4: 257C000226C400F6         move.l  #$226c4, ($f6,A2)
0201CC: 601A                     bra     $201e8
0201CE: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0201D4: 660A                     bne     $201e0
0201D6: 257C000226C400F6         move.l  #$226c4, ($f6,A2)
0201DE: 6008                     bra     $201e8
0201E0: 257C000226C400F6         move.l  #$226c4, ($f6,A2)
0201E8: 4E75                     rts
0201EA: 4A6DFC48                 tst.w   (-$3b8,A5)
0201EE: 660A                     bne     $201fa
0201F0: 257C00021D4400E6         move.l  #$21d44, ($e6,A2)
0201F8: 601A                     bra     $20214
0201FA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020200: 660A                     bne     $2020c
020202: 257C00021D4400E6         move.l  #$21d44, ($e6,A2)
02020A: 6008                     bra     $20214
02020C: 257C00021E6400E6         move.l  #$21e64, ($e6,A2)
020214: 4A6DFC48                 tst.w   (-$3b8,A5)
020218: 660A                     bne     $20224
02021A: 257C000226DA00F6         move.l  #$226da, ($f6,A2)
020222: 601A                     bra     $2023e
020224: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02022A: 660A                     bne     $20236
02022C: 257C000226DA00F6         move.l  #$226da, ($f6,A2)
020234: 6008                     bra     $2023e
020236: 257C000226DA00F6         move.l  #$226da, ($f6,A2)
02023E: 4E75                     rts
020240: 08120000                 btst    #$0, (A2)
020244: 6656                     bne     $2029c
020246: 4A6DFC48                 tst.w   (-$3b8,A5)
02024A: 660A                     bne     $20256
02024C: 257C00021CE400E6         move.l  #$21ce4, ($e6,A2)
020254: 601A                     bra     $20270
020256: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02025C: 660A                     bne     $20268
02025E: 257C00021CE400E6         move.l  #$21ce4, ($e6,A2)
020266: 6008                     bra     $20270
020268: 257C00021E0400E6         move.l  #$21e04, ($e6,A2)
020270: 4A6DFC48                 tst.w   (-$3b8,A5)
020274: 660A                     bne     $20280
020276: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
02027E: 601A                     bra     $2029a
020280: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020286: 660A                     bne     $20292
020288: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
020290: 6008                     bra     $2029a
020292: 257C000226AE00F6         move.l  #$226ae, ($f6,A2)
02029A: 6054                     bra     $202f0
02029C: 4A6DFC48                 tst.w   (-$3b8,A5)
0202A0: 660A                     bne     $202ac
0202A2: 257C00021C5400E6         move.l  #$21c54, ($e6,A2)
0202AA: 601A                     bra     $202c6
0202AC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0202B2: 660A                     bne     $202be
0202B4: 257C00021C5400E6         move.l  #$21c54, ($e6,A2)
0202BC: 6008                     bra     $202c6
0202BE: 257C00021D7400E6         move.l  #$21d74, ($e6,A2)
0202C6: 4A6DFC48                 tst.w   (-$3b8,A5)
0202CA: 660A                     bne     $202d6
0202CC: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
0202D4: 601A                     bra     $202f0
0202D6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0202DC: 660A                     bne     $202e8
0202DE: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
0202E6: 6008                     bra     $202f0
0202E8: 257C0002266C00F6         move.l  #$2266c, ($f6,A2)
0202F0: 4E75                     rts

; Code interval begins at 0x020312
020312: 302A00EC                 move.w  ($ec,A2), D0
020316: 02400007                 andi.w  #$7, D0
02031A: 08120000                 btst    #$0, (A2)
02031E: 6706                     beq     $20326
020320: 41FA04BE                 lea     ($4be,PC) ; ($207e0), A0
020324: 6004                     bra     $2032a
020326: 41FA0498                 lea     ($498,PC) ; ($207c0), A0
02032A: 20700400                 movea.l (A0,D0.w*4), A0
02032E: 4ED0                     jmp     (A0)
020330: 4A6DFC48                 tst.w   (-$3b8,A5)
020334: 660A                     bne     $20340
020336: 257C0002272000F6         move.l  #$22720, ($f6,A2)
02033E: 601A                     bra     $2035a
020340: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020346: 660A                     bne     $20352
020348: 257C0002272000F6         move.l  #$22720, ($f6,A2)
020350: 6008                     bra     $2035a
020352: 257C0002272000F6         move.l  #$22720, ($f6,A2)
02035A: 4A6DFC48                 tst.w   (-$3b8,A5)
02035E: 660A                     bne     $2036a
020360: 257C00021FCC00E6         move.l  #$21fcc, ($e6,A2)
020368: 601A                     bra     $20384
02036A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020370: 660A                     bne     $2037c
020372: 257C00021FCC00E6         move.l  #$21fcc, ($e6,A2)
02037A: 6008                     bra     $20384
02037C: 257C000220BC00E6         move.l  #$220bc, ($e6,A2)
020384: 357C000100EC             move.w  #$1, ($ec,A2)
02038A: 4E75                     rts
02038C: 4A6DFC48                 tst.w   (-$3b8,A5)
020390: 660A                     bne     $2039c
020392: 257C0002272800F6         move.l  #$22728, ($f6,A2)
02039A: 601A                     bra     $203b6
02039C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0203A2: 660A                     bne     $203ae
0203A4: 257C0002272800F6         move.l  #$22728, ($f6,A2)
0203AC: 6008                     bra     $203b6
0203AE: 257C0002272800F6         move.l  #$22728, ($f6,A2)
0203B6: 4A6DFC48                 tst.w   (-$3b8,A5)
0203BA: 660A                     bne     $203c6
0203BC: 257C00021FE000E6         move.l  #$21fe0, ($e6,A2)
0203C4: 601A                     bra     $203e0
0203C6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0203CC: 660A                     bne     $203d8
0203CE: 257C00021FE000E6         move.l  #$21fe0, ($e6,A2)
0203D6: 6008                     bra     $203e0
0203D8: 257C000220D000E6         move.l  #$220d0, ($e6,A2)
0203E0: 357C000200EC             move.w  #$2, ($ec,A2)
0203E6: 4E75                     rts
0203E8: 4A6DFC48                 tst.w   (-$3b8,A5)
0203EC: 660A                     bne     $203f8
0203EE: 257C0002273000F6         move.l  #$22730, ($f6,A2)
0203F6: 601A                     bra     $20412
0203F8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0203FE: 660A                     bne     $2040a
020400: 257C0002273000F6         move.l  #$22730, ($f6,A2)
020408: 6008                     bra     $20412
02040A: 257C0002273000F6         move.l  #$22730, ($f6,A2)
020412: 4A6DFC48                 tst.w   (-$3b8,A5)
020416: 660A                     bne     $20422
020418: 257C00021FF400E6         move.l  #$21ff4, ($e6,A2)
020420: 601A                     bra     $2043c
020422: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020428: 660A                     bne     $20434
02042A: 257C00021FF400E6         move.l  #$21ff4, ($e6,A2)
020432: 6008                     bra     $2043c
020434: 257C000220E400E6         move.l  #$220e4, ($e6,A2)
02043C: 357C000300EC             move.w  #$3, ($ec,A2)
020442: 4E75                     rts
020444: 4A6DFC48                 tst.w   (-$3b8,A5)
020448: 660A                     bne     $20454
02044A: 257C0002273800F6         move.l  #$22738, ($f6,A2)
020452: 601A                     bra     $2046e
020454: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02045A: 660A                     bne     $20466
02045C: 257C0002273800F6         move.l  #$22738, ($f6,A2)
020464: 6008                     bra     $2046e
020466: 257C0002273800F6         move.l  #$22738, ($f6,A2)
02046E: 4A6DFC48                 tst.w   (-$3b8,A5)
020472: 660A                     bne     $2047e
020474: 257C0002200800E6         move.l  #$22008, ($e6,A2)
02047C: 601A                     bra     $20498
02047E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020484: 660A                     bne     $20490
020486: 257C0002200800E6         move.l  #$22008, ($e6,A2)
02048E: 6008                     bra     $20498
020490: 257C000220F800E6         move.l  #$220f8, ($e6,A2)
020498: 357C000500EC             move.w  #$5, ($ec,A2)
02049E: 4E75                     rts
0204A0: 4A6DFC48                 tst.w   (-$3b8,A5)
0204A4: 660A                     bne     $204b0
0204A6: 257C0002274000F6         move.l  #$22740, ($f6,A2)
0204AE: 601A                     bra     $204ca
0204B0: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0204B6: 660A                     bne     $204c2
0204B8: 257C0002274000F6         move.l  #$22740, ($f6,A2)
0204C0: 6008                     bra     $204ca
0204C2: 257C0002274000F6         move.l  #$22740, ($f6,A2)
0204CA: 4A6DFC48                 tst.w   (-$3b8,A5)
0204CE: 660A                     bne     $204da
0204D0: 257C0002201C00E6         move.l  #$2201c, ($e6,A2)
0204D8: 601A                     bra     $204f4
0204DA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0204E0: 660A                     bne     $204ec
0204E2: 257C0002201C00E6         move.l  #$2201c, ($e6,A2)
0204EA: 6008                     bra     $204f4
0204EC: 257C0002210C00E6         move.l  #$2210c, ($e6,A2)
0204F4: 357C000600EC             move.w  #$6, ($ec,A2)
0204FA: 4E75                     rts
0204FC: 4A6DFC48                 tst.w   (-$3b8,A5)
020500: 660A                     bne     $2050c
020502: 257C0002274800F6         move.l  #$22748, ($f6,A2)
02050A: 601A                     bra     $20526
02050C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020512: 660A                     bne     $2051e
020514: 257C0002274800F6         move.l  #$22748, ($f6,A2)
02051C: 6008                     bra     $20526
02051E: 257C0002274800F6         move.l  #$22748, ($f6,A2)
020526: 4A6DFC48                 tst.w   (-$3b8,A5)
02052A: 660A                     bne     $20536
02052C: 257C0002203000E6         move.l  #$22030, ($e6,A2)
020534: 601A                     bra     $20550
020536: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02053C: 660A                     bne     $20548
02053E: 257C0002203000E6         move.l  #$22030, ($e6,A2)
020546: 6008                     bra     $20550
020548: 257C0002212000E6         move.l  #$22120, ($e6,A2)
020550: 357C000700EC             move.w  #$7, ($ec,A2)
020556: 4E75                     rts
020558: 4A2A00F1                 tst.b   ($f1,A2)
02055C: 6A06                     bpl     $20564
02055E: 6000FDD0                 bra     $20330
020562: 6004                     bra     $20568
020564: 6000FF96                 bra     $204fc
020568: 4A2A00F1                 tst.b   ($f1,A2)
02056C: 6A06                     bpl     $20574
02056E: 6000FE78                 bra     $203e8
020572: 6004                     bra     $20578
020574: 6000FECE                 bra     $20444
020578: 4A6DFC48                 tst.w   (-$3b8,A5)
02057C: 660A                     bne     $20588
02057E: 257C0002275000F6         move.l  #$22750, ($f6,A2)
020586: 601A                     bra     $205a2
020588: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02058E: 660A                     bne     $2059a
020590: 257C0002275000F6         move.l  #$22750, ($f6,A2)
020598: 6008                     bra     $205a2
02059A: 257C0002275000F6         move.l  #$22750, ($f6,A2)
0205A2: 4A6DFC48                 tst.w   (-$3b8,A5)
0205A6: 660A                     bne     $205b2
0205A8: 257C0002204400E6         move.l  #$22044, ($e6,A2)
0205B0: 601A                     bra     $205cc
0205B2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0205B8: 660A                     bne     $205c4
0205BA: 257C0002204400E6         move.l  #$22044, ($e6,A2)
0205C2: 6008                     bra     $205cc
0205C4: 257C0002213400E6         move.l  #$22134, ($e6,A2)
0205CC: 357C000100EC             move.w  #$1, ($ec,A2)
0205D2: 4E75                     rts
0205D4: 4A6DFC48                 tst.w   (-$3b8,A5)
0205D8: 660A                     bne     $205e4
0205DA: 257C0002275800F6         move.l  #$22758, ($f6,A2)
0205E2: 601A                     bra     $205fe
0205E4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0205EA: 660A                     bne     $205f6
0205EC: 257C0002275800F6         move.l  #$22758, ($f6,A2)
0205F4: 6008                     bra     $205fe
0205F6: 257C0002275800F6         move.l  #$22758, ($f6,A2)
0205FE: 4A6DFC48                 tst.w   (-$3b8,A5)
020602: 660A                     bne     $2060e
020604: 257C0002205800E6         move.l  #$22058, ($e6,A2)
02060C: 601A                     bra     $20628
02060E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020614: 660A                     bne     $20620
020616: 257C0002205800E6         move.l  #$22058, ($e6,A2)
02061E: 6008                     bra     $20628
020620: 257C0002214800E6         move.l  #$22148, ($e6,A2)
020628: 357C000200EC             move.w  #$2, ($ec,A2)
02062E: 4E75                     rts
020630: 4A6DFC48                 tst.w   (-$3b8,A5)
020634: 660A                     bne     $20640
020636: 257C0002276000F6         move.l  #$22760, ($f6,A2)
02063E: 601A                     bra     $2065a
020640: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020646: 660A                     bne     $20652
020648: 257C0002276000F6         move.l  #$22760, ($f6,A2)
020650: 6008                     bra     $2065a
020652: 257C0002276000F6         move.l  #$22760, ($f6,A2)
02065A: 4A6DFC48                 tst.w   (-$3b8,A5)
02065E: 660A                     bne     $2066a
020660: 257C0002206C00E6         move.l  #$2206c, ($e6,A2)
020668: 601A                     bra     $20684
02066A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020670: 660A                     bne     $2067c
020672: 257C0002206C00E6         move.l  #$2206c, ($e6,A2)
02067A: 6008                     bra     $20684
02067C: 257C0002215C00E6         move.l  #$2215c, ($e6,A2)
020684: 357C000300EC             move.w  #$3, ($ec,A2)
02068A: 4E75                     rts
02068C: 4A6DFC48                 tst.w   (-$3b8,A5)
020690: 660A                     bne     $2069c
020692: 257C0002276800F6         move.l  #$22768, ($f6,A2)
02069A: 601A                     bra     $206b6
02069C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0206A2: 660A                     bne     $206ae
0206A4: 257C0002276800F6         move.l  #$22768, ($f6,A2)
0206AC: 6008                     bra     $206b6
0206AE: 257C0002276800F6         move.l  #$22768, ($f6,A2)
0206B6: 4A6DFC48                 tst.w   (-$3b8,A5)
0206BA: 660A                     bne     $206c6
0206BC: 257C0002208000E6         move.l  #$22080, ($e6,A2)
0206C4: 601A                     bra     $206e0
0206C6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0206CC: 660A                     bne     $206d8
0206CE: 257C0002208000E6         move.l  #$22080, ($e6,A2)
0206D6: 6008                     bra     $206e0
0206D8: 257C0002217000E6         move.l  #$22170, ($e6,A2)
0206E0: 357C000500EC             move.w  #$5, ($ec,A2)
0206E6: 4E75                     rts
0206E8: 4A6DFC48                 tst.w   (-$3b8,A5)
0206EC: 660A                     bne     $206f8
0206EE: 257C0002277000F6         move.l  #$22770, ($f6,A2)
0206F6: 601A                     bra     $20712
0206F8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0206FE: 660A                     bne     $2070a
020700: 257C0002277000F6         move.l  #$22770, ($f6,A2)
020708: 6008                     bra     $20712
02070A: 257C0002277000F6         move.l  #$22770, ($f6,A2)
020712: 4A6DFC48                 tst.w   (-$3b8,A5)
020716: 660A                     bne     $20722
020718: 257C0002209400E6         move.l  #$22094, ($e6,A2)
020720: 601A                     bra     $2073c
020722: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020728: 660A                     bne     $20734
02072A: 257C0002209400E6         move.l  #$22094, ($e6,A2)
020732: 6008                     bra     $2073c
020734: 257C0002218400E6         move.l  #$22184, ($e6,A2)
02073C: 357C000600EC             move.w  #$6, ($ec,A2)
020742: 4E75                     rts
020744: 4A6DFC48                 tst.w   (-$3b8,A5)
020748: 660A                     bne     $20754
02074A: 257C0002277800F6         move.l  #$22778, ($f6,A2)
020752: 601A                     bra     $2076e
020754: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02075A: 660A                     bne     $20766
02075C: 257C0002277800F6         move.l  #$22778, ($f6,A2)
020764: 6008                     bra     $2076e
020766: 257C0002277800F6         move.l  #$22778, ($f6,A2)
02076E: 4A6DFC48                 tst.w   (-$3b8,A5)
020772: 660A                     bne     $2077e
020774: 257C000220A800E6         move.l  #$220a8, ($e6,A2)
02077C: 601A                     bra     $20798
02077E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020784: 660A                     bne     $20790
020786: 257C000220A800E6         move.l  #$220a8, ($e6,A2)
02078E: 6008                     bra     $20798
020790: 257C0002219800E6         move.l  #$22198, ($e6,A2)
020798: 357C000700EC             move.w  #$7, ($ec,A2)
02079E: 4E75                     rts
0207A0: 4A2A00F1                 tst.b   ($f1,A2)
0207A4: 6A06                     bpl     $207ac
0207A6: 6000FDD0                 bra     $20578
0207AA: 6004                     bra     $207b0
0207AC: 6000FF96                 bra     $20744
0207B0: 4A2A00F1                 tst.b   ($f1,A2)
0207B4: 6A06                     bpl     $207bc
0207B6: 6000FE78                 bra     $20630
0207BA: 6004                     bra     $207c0
0207BC: 6000FECE                 bra     $2068c

; Code interval begins at 0x020800
020800: 302A005E                 move.w  ($5e,A2), D0
020804: 06000010                 addi.b  #$10, D0
020808: EA48                     lsr.w   #5, D0
02080A: 354000EC                 move.w  D0, ($ec,A2)
02080E: 02400007                 andi.w  #$7, D0
020812: 08120000                 btst    #$0, (A2)
020816: 6706                     beq     $2081e
020818: 41FA027E                 lea     ($27e,PC) ; ($20a98), A0
02081C: 6004                     bra     $20822
02081E: 41FA0258                 lea     ($258,PC) ; ($20a78), A0
020822: 20700400                 movea.l (A0,D0.w*4), A0
020826: 4ED0                     jmp     (A0)
020828: 4A6DFC48                 tst.w   (-$3b8,A5)
02082C: 660A                     bne     $20838
02082E: 257C00021FCC00E6         move.l  #$21fcc, ($e6,A2)
020836: 601A                     bra     $20852
020838: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02083E: 660A                     bne     $2084a
020840: 257C00021FCC00E6         move.l  #$21fcc, ($e6,A2)
020848: 6008                     bra     $20852
02084A: 257C000220BC00E6         move.l  #$220bc, ($e6,A2)
020852: 4E75                     rts
020854: 4A6DFC48                 tst.w   (-$3b8,A5)
020858: 660A                     bne     $20864
02085A: 257C000221AC00E6         move.l  #$221ac, ($e6,A2)
020862: 601A                     bra     $2087e
020864: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02086A: 660A                     bne     $20876
02086C: 257C000221AC00E6         move.l  #$221ac, ($e6,A2)
020874: 6008                     bra     $2087e
020876: 257C000221D400E6         move.l  #$221d4, ($e6,A2)
02087E: 4E75                     rts
020880: 4A6DFC48                 tst.w   (-$3b8,A5)
020884: 660A                     bne     $20890
020886: 257C00021FF400E6         move.l  #$21ff4, ($e6,A2)
02088E: 601A                     bra     $208aa
020890: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020896: 660A                     bne     $208a2
020898: 257C00021FF400E6         move.l  #$21ff4, ($e6,A2)
0208A0: 6008                     bra     $208aa
0208A2: 257C000220E400E6         move.l  #$220e4, ($e6,A2)
0208AA: 4E75                     rts
0208AC: 4A6DFC48                 tst.w   (-$3b8,A5)
0208B0: 660A                     bne     $208bc
0208B2: 257C0002200800E6         move.l  #$22008, ($e6,A2)
0208BA: 601A                     bra     $208d6
0208BC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0208C2: 660A                     bne     $208ce
0208C4: 257C0002200800E6         move.l  #$22008, ($e6,A2)
0208CC: 6008                     bra     $208d6
0208CE: 257C000220F800E6         move.l  #$220f8, ($e6,A2)
0208D6: 4E75                     rts
0208D8: 4A6DFC48                 tst.w   (-$3b8,A5)
0208DC: 660A                     bne     $208e8
0208DE: 257C000221C000E6         move.l  #$221c0, ($e6,A2)
0208E6: 601A                     bra     $20902
0208E8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0208EE: 660A                     bne     $208fa
0208F0: 257C000221C000E6         move.l  #$221c0, ($e6,A2)
0208F8: 6008                     bra     $20902
0208FA: 257C000221E800E6         move.l  #$221e8, ($e6,A2)
020902: 4E75                     rts
020904: 4A6DFC48                 tst.w   (-$3b8,A5)
020908: 660A                     bne     $20914
02090A: 257C0002203000E6         move.l  #$22030, ($e6,A2)
020912: 601A                     bra     $2092e
020914: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02091A: 660A                     bne     $20926
02091C: 257C0002203000E6         move.l  #$22030, ($e6,A2)
020924: 6008                     bra     $2092e
020926: 257C0002212000E6         move.l  #$22120, ($e6,A2)
02092E: 4E75                     rts
020930: 4A2A00F1                 tst.b   ($f1,A2)
020934: 6A06                     bpl     $2093c
020936: 6000FEF0                 bra     $20828
02093A: 6004                     bra     $20940
02093C: 6000FFC6                 bra     $20904
020940: 4A2A00F1                 tst.b   ($f1,A2)
020944: 6A06                     bpl     $2094c
020946: 6000FF38                 bra     $20880
02094A: 6004                     bra     $20950
02094C: 6000FF5E                 bra     $208ac
020950: 4A6DFC48                 tst.w   (-$3b8,A5)
020954: 660A                     bne     $20960
020956: 257C0002204400E6         move.l  #$22044, ($e6,A2)
02095E: 601A                     bra     $2097a
020960: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020966: 660A                     bne     $20972
020968: 257C0002204400E6         move.l  #$22044, ($e6,A2)
020970: 6008                     bra     $2097a
020972: 257C0002213400E6         move.l  #$22134, ($e6,A2)
02097A: 4E75                     rts
02097C: 4A6DFC48                 tst.w   (-$3b8,A5)
020980: 660A                     bne     $2098c
020982: 257C000221AC00E6         move.l  #$221ac, ($e6,A2)
02098A: 601A                     bra     $209a6
02098C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020992: 660A                     bne     $2099e
020994: 257C000221AC00E6         move.l  #$221ac, ($e6,A2)
02099C: 6008                     bra     $209a6
02099E: 257C000221FC00E6         move.l  #$221fc, ($e6,A2)
0209A6: 4E75                     rts
0209A8: 4A6DFC48                 tst.w   (-$3b8,A5)
0209AC: 660A                     bne     $209b8
0209AE: 257C0002206C00E6         move.l  #$2206c, ($e6,A2)
0209B6: 601A                     bra     $209d2
0209B8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0209BE: 660A                     bne     $209ca
0209C0: 257C0002206C00E6         move.l  #$2206c, ($e6,A2)
0209C8: 6008                     bra     $209d2
0209CA: 257C0002215C00E6         move.l  #$2215c, ($e6,A2)
0209D2: 4E75                     rts
0209D4: 4A6DFC48                 tst.w   (-$3b8,A5)
0209D8: 660A                     bne     $209e4
0209DA: 257C0002208000E6         move.l  #$22080, ($e6,A2)
0209E2: 601A                     bra     $209fe
0209E4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0209EA: 660A                     bne     $209f6
0209EC: 257C0002208000E6         move.l  #$22080, ($e6,A2)
0209F4: 6008                     bra     $209fe
0209F6: 257C0002217000E6         move.l  #$22170, ($e6,A2)
0209FE: 4E75                     rts
020A00: 4A6DFC48                 tst.w   (-$3b8,A5)
020A04: 660A                     bne     $20a10
020A06: 257C000221C000E6         move.l  #$221c0, ($e6,A2)
020A0E: 601A                     bra     $20a2a
020A10: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020A16: 660A                     bne     $20a22
020A18: 257C000221C000E6         move.l  #$221c0, ($e6,A2)
020A20: 6008                     bra     $20a2a
020A22: 257C0002221000E6         move.l  #$22210, ($e6,A2)
020A2A: 4E75                     rts
020A2C: 4A6DFC48                 tst.w   (-$3b8,A5)
020A30: 660A                     bne     $20a3c
020A32: 257C000220A800E6         move.l  #$220a8, ($e6,A2)
020A3A: 601A                     bra     $20a56
020A3C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020A42: 660A                     bne     $20a4e
020A44: 257C000220A800E6         move.l  #$220a8, ($e6,A2)
020A4C: 6008                     bra     $20a56
020A4E: 257C0002219800E6         move.l  #$22198, ($e6,A2)
020A56: 4E75                     rts
020A58: 4A2A00F1                 tst.b   ($f1,A2)
020A5C: 6A06                     bpl     $20a64
020A5E: 6000FEF0                 bra     $20950
020A62: 6004                     bra     $20a68
020A64: 6000FFC6                 bra     $20a2c
020A68: 4A2A00F1                 tst.b   ($f1,A2)
020A6C: 6A06                     bpl     $20a74
020A6E: 6000FF38                 bra     $209a8
020A72: 6004                     bra     $20a78
020A74: 6000FF5E                 bra     $209d4

; Code interval begins at 0x020ab8
020AB8: 08120000                 btst    #$0, (A2)
020ABC: 6756                     beq     $20b14
020ABE: 4A6DFC48                 tst.w   (-$3b8,A5)
020AC2: 660A                     bne     $20ace
020AC4: 257C0002235C00E6         move.l  #$2235c, ($e6,A2)
020ACC: 601A                     bra     $20ae8
020ACE: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020AD4: 660A                     bne     $20ae0
020AD6: 257C0002235C00E6         move.l  #$2235c, ($e6,A2)
020ADE: 6008                     bra     $20ae8
020AE0: 257C0002235C00E6         move.l  #$2235c, ($e6,A2)
020AE8: 4A6DFC48                 tst.w   (-$3b8,A5)
020AEC: 660A                     bne     $20af8
020AEE: 257C000225D000F6         move.l  #$225d0, ($f6,A2)
020AF6: 601A                     bra     $20b12
020AF8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020AFE: 660A                     bne     $20b0a
020B00: 257C000225D000F6         move.l  #$225d0, ($f6,A2)
020B08: 6008                     bra     $20b12
020B0A: 257C000225D000F6         move.l  #$225d0, ($f6,A2)
020B12: 4E75                     rts
020B14: 4A6DFC48                 tst.w   (-$3b8,A5)
020B18: 660A                     bne     $20b24
020B1A: 257C0002239400E6         move.l  #$22394, ($e6,A2)
020B22: 601A                     bra     $20b3e
020B24: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020B2A: 660A                     bne     $20b36
020B2C: 257C0002239400E6         move.l  #$22394, ($e6,A2)
020B34: 6008                     bra     $20b3e
020B36: 257C0002239400E6         move.l  #$22394, ($e6,A2)
020B3E: 4A6DFC48                 tst.w   (-$3b8,A5)
020B42: 660A                     bne     $20b4e
020B44: 257C000225EA00F6         move.l  #$225ea, ($f6,A2)
020B4C: 601A                     bra     $20b68
020B4E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020B54: 660A                     bne     $20b60
020B56: 257C000225EA00F6         move.l  #$225ea, ($f6,A2)
020B5E: 6008                     bra     $20b68
020B60: 257C000225EA00F6         move.l  #$225ea, ($f6,A2)
020B68: 4E75                     rts
020B6A: 08120000                 btst    #$0, (A2)
020B6E: 6756                     beq     $20bc6
020B70: 4A6DFC48                 tst.w   (-$3b8,A5)
020B74: 660A                     bne     $20b80
020B76: 257C000223CC00E6         move.l  #$223cc, ($e6,A2)
020B7E: 601A                     bra     $20b9a
020B80: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020B86: 660A                     bne     $20b92
020B88: 257C000223CC00E6         move.l  #$223cc, ($e6,A2)
020B90: 6008                     bra     $20b9a
020B92: 257C000223CC00E6         move.l  #$223cc, ($e6,A2)
020B9A: 4A6DFC48                 tst.w   (-$3b8,A5)
020B9E: 660A                     bne     $20baa
020BA0: 257C0002260400F6         move.l  #$22604, ($f6,A2)
020BA8: 601A                     bra     $20bc4
020BAA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020BB0: 660A                     bne     $20bbc
020BB2: 257C0002260400F6         move.l  #$22604, ($f6,A2)
020BBA: 6008                     bra     $20bc4
020BBC: 257C0002260400F6         move.l  #$22604, ($f6,A2)
020BC4: 4E75                     rts
020BC6: 4A6DFC48                 tst.w   (-$3b8,A5)
020BCA: 660A                     bne     $20bd6
020BCC: 257C000223EC00E6         move.l  #$223ec, ($e6,A2)
020BD4: 601A                     bra     $20bf0
020BD6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020BDC: 660A                     bne     $20be8
020BDE: 257C000223EC00E6         move.l  #$223ec, ($e6,A2)
020BE6: 6008                     bra     $20bf0
020BE8: 257C000223EC00E6         move.l  #$223ec, ($e6,A2)
020BF0: 4A6DFC48                 tst.w   (-$3b8,A5)
020BF4: 660A                     bne     $20c00
020BF6: 257C0002261200F6         move.l  #$22612, ($f6,A2)
020BFE: 601A                     bra     $20c1a
020C00: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020C06: 660A                     bne     $20c12
020C08: 257C0002261200F6         move.l  #$22612, ($f6,A2)
020C10: 6008                     bra     $20c1a
020C12: 257C0002261200F6         move.l  #$22612, ($f6,A2)
020C1A: 4E75                     rts
020C1C: 08120000                 btst    #$0, (A2)
020C20: 6756                     beq     $20c78
020C22: 4A6DFC48                 tst.w   (-$3b8,A5)
020C26: 660A                     bne     $20c32
020C28: 257C0002240C00E6         move.l  #$2240c, ($e6,A2)
020C30: 601A                     bra     $20c4c
020C32: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020C38: 660A                     bne     $20c44
020C3A: 257C0002240C00E6         move.l  #$2240c, ($e6,A2)
020C42: 6008                     bra     $20c4c
020C44: 257C0002240C00E6         move.l  #$2240c, ($e6,A2)
020C4C: 4A6DFC48                 tst.w   (-$3b8,A5)
020C50: 660A                     bne     $20c5c
020C52: 257C0002262000F6         move.l  #$22620, ($f6,A2)
020C5A: 601A                     bra     $20c76
020C5C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020C62: 660A                     bne     $20c6e
020C64: 257C0002262000F6         move.l  #$22620, ($f6,A2)
020C6C: 6008                     bra     $20c76
020C6E: 257C0002262000F6         move.l  #$22620, ($f6,A2)
020C76: 4E75                     rts
020C78: 4A6DFC48                 tst.w   (-$3b8,A5)
020C7C: 660A                     bne     $20c88
020C7E: 257C0002241400E6         move.l  #$22414, ($e6,A2)
020C86: 601A                     bra     $20ca2
020C88: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020C8E: 660A                     bne     $20c9a
020C90: 257C0002241400E6         move.l  #$22414, ($e6,A2)
020C98: 6008                     bra     $20ca2
020C9A: 257C0002241400E6         move.l  #$22414, ($e6,A2)
020CA2: 4A6DFC48                 tst.w   (-$3b8,A5)
020CA6: 660A                     bne     $20cb2
020CA8: 257C0002262200F6         move.l  #$22622, ($f6,A2)
020CB0: 601A                     bra     $20ccc
020CB2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020CB8: 660A                     bne     $20cc4
020CBA: 257C0002262200F6         move.l  #$22622, ($f6,A2)
020CC2: 6008                     bra     $20ccc
020CC4: 257C0002262200F6         move.l  #$22622, ($f6,A2)
020CCC: 4E75                     rts
020CCE: 08120000                 btst    #$0, (A2)
020CD2: 662C                     bne     $20d00
020CD4: 4A6DFC48                 tst.w   (-$3b8,A5)
020CD8: 660A                     bne     $20ce4
020CDA: 257C0002242C00E6         move.l  #$2242c, ($e6,A2)
020CE2: 601A                     bra     $20cfe
020CE4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020CEA: 660A                     bne     $20cf6
020CEC: 257C0002242C00E6         move.l  #$2242c, ($e6,A2)
020CF4: 6008                     bra     $20cfe
020CF6: 257C0002242C00E6         move.l  #$2242c, ($e6,A2)
020CFE: 4E75                     rts
020D00: 4A6DFC48                 tst.w   (-$3b8,A5)
020D04: 660A                     bne     $20d10
020D06: 257C0002241C00E6         move.l  #$2241c, ($e6,A2)
020D0E: 601A                     bra     $20d2a
020D10: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020D16: 660A                     bne     $20d22
020D18: 257C0002241C00E6         move.l  #$2241c, ($e6,A2)
020D20: 6008                     bra     $20d2a
020D22: 257C0002241C00E6         move.l  #$2241c, ($e6,A2)
020D2A: 4E75                     rts
020D2C: 08120000                 btst    #$0, (A2)
020D30: 660000CC                 bne     $20dfe
020D34: 0C2A0080005F             cmpi.b  #-$80, ($5f,A2)
020D3A: 6610                     bne     $20d4c
020D3C: 4A2A00F1                 tst.b   ($f1,A2)
020D40: 6A06                     bpl     $20d48
020D42: 6000000E                 bra     $20d52

; Code interval begins at 0x020d48
020D48: 6000005E                 bra     $20da8
020D4C: 4A2A005F                 tst.b   ($5f,A2)
020D50: 6B56                     bmi     $20da8
020D52: 4A6DFC48                 tst.w   (-$3b8,A5)
020D56: 660A                     bne     $20d62
020D58: 257C000226F800F6         move.l  #$226f8, ($f6,A2)
020D60: 601A                     bra     $20d7c
020D62: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020D68: 660A                     bne     $20d74
020D6A: 257C000226F800F6         move.l  #$226f8, ($f6,A2)
020D72: 6008                     bra     $20d7c
020D74: 257C000226F800F6         move.l  #$226f8, ($f6,A2)
020D7C: 4A6DFC48                 tst.w   (-$3b8,A5)
020D80: 660A                     bne     $20d8c
020D82: 257C0002222400E6         move.l  #$22224, ($e6,A2)
020D8A: 601A                     bra     $20da6
020D8C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020D92: 660A                     bne     $20d9e
020D94: 257C0002222400E6         move.l  #$22224, ($e6,A2)
020D9C: 6008                     bra     $20da6
020D9E: 257C0002222400E6         move.l  #$22224, ($e6,A2)
020DA6: 4E75                     rts
020DA8: 4A6DFC48                 tst.w   (-$3b8,A5)
020DAC: 660A                     bne     $20db8
020DAE: 257C0002270200F6         move.l  #$22702, ($f6,A2)
020DB6: 601A                     bra     $20dd2
020DB8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020DBE: 660A                     bne     $20dca
020DC0: 257C0002270200F6         move.l  #$22702, ($f6,A2)
020DC8: 6008                     bra     $20dd2
020DCA: 257C0002270200F6         move.l  #$22702, ($f6,A2)
020DD2: 4A6DFC48                 tst.w   (-$3b8,A5)
020DD6: 660A                     bne     $20de2
020DD8: 257C0002223C00E6         move.l  #$2223c, ($e6,A2)
020DE0: 601A                     bra     $20dfc
020DE2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020DE8: 660A                     bne     $20df4
020DEA: 257C0002223C00E6         move.l  #$2223c, ($e6,A2)
020DF2: 6008                     bra     $20dfc
020DF4: 257C0002223C00E6         move.l  #$2223c, ($e6,A2)
020DFC: 4E75                     rts
020DFE: 4A2A005F                 tst.b   ($5f,A2)
020E02: 66000012                 bne     $20e16
020E06: 4A2A00F1                 tst.b   ($f1,A2)
020E0A: 6A06                     bpl     $20e12
020E0C: 6000000E                 bra     $20e1c

; Code interval begins at 0x020e12
020E12: 6000005E                 bra     $20e72
020E16: 4A2A005F                 tst.b   ($5f,A2)
020E1A: 6B56                     bmi     $20e72
020E1C: 4A6DFC48                 tst.w   (-$3b8,A5)
020E20: 660A                     bne     $20e2c
020E22: 257C0002270C00F6         move.l  #$2270c, ($f6,A2)
020E2A: 601A                     bra     $20e46
020E2C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020E32: 660A                     bne     $20e3e
020E34: 257C0002270C00F6         move.l  #$2270c, ($f6,A2)
020E3C: 6008                     bra     $20e46
020E3E: 257C0002270C00F6         move.l  #$2270c, ($f6,A2)
020E46: 4A6DFC48                 tst.w   (-$3b8,A5)
020E4A: 660A                     bne     $20e56
020E4C: 257C0002225400E6         move.l  #$22254, ($e6,A2)
020E54: 601A                     bra     $20e70
020E56: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020E5C: 660A                     bne     $20e68
020E5E: 257C0002225400E6         move.l  #$22254, ($e6,A2)
020E66: 6008                     bra     $20e70
020E68: 257C0002225400E6         move.l  #$22254, ($e6,A2)
020E70: 4E75                     rts
020E72: 4A6DFC48                 tst.w   (-$3b8,A5)
020E76: 660A                     bne     $20e82
020E78: 257C0002271600F6         move.l  #$22716, ($f6,A2)
020E80: 601A                     bra     $20e9c
020E82: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020E88: 660A                     bne     $20e94
020E8A: 257C0002271600F6         move.l  #$22716, ($f6,A2)
020E92: 6008                     bra     $20e9c
020E94: 257C0002271600F6         move.l  #$22716, ($f6,A2)
020E9C: 4A6DFC48                 tst.w   (-$3b8,A5)
020EA0: 660A                     bne     $20eac
020EA2: 257C0002226C00E6         move.l  #$2226c, ($e6,A2)
020EAA: 601A                     bra     $20ec6
020EAC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020EB2: 660A                     bne     $20ebe
020EB4: 257C0002226C00E6         move.l  #$2226c, ($e6,A2)
020EBC: 6008                     bra     $20ec6
020EBE: 257C0002226C00E6         move.l  #$2226c, ($e6,A2)
020EC6: 4E75                     rts
020EC8: 08120000                 btst    #$0, (A2)
020ECC: 66000078                 bne     $20f46
020ED0: 0C2A0080005F             cmpi.b  #-$80, ($5f,A2)
020ED6: 6610                     bne     $20ee8
020ED8: 4A2A00F1                 tst.b   ($f1,A2)
020EDC: 6A06                     bpl     $20ee4
020EDE: 6000000E                 bra     $20eee

; Code interval begins at 0x020ee4
020EE4: 60000034                 bra     $20f1a
020EE8: 4A2A005F                 tst.b   ($5f,A2)
020EEC: 6B2C                     bmi     $20f1a
020EEE: 4A6DFC48                 tst.w   (-$3b8,A5)
020EF2: 660A                     bne     $20efe
020EF4: 257C0002228400E6         move.l  #$22284, ($e6,A2)
020EFC: 601A                     bra     $20f18
020EFE: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020F04: 660A                     bne     $20f10
020F06: 257C0002228400E6         move.l  #$22284, ($e6,A2)
020F0E: 6008                     bra     $20f18
020F10: 257C0002228400E6         move.l  #$22284, ($e6,A2)
020F18: 4E75                     rts
020F1A: 4A6DFC48                 tst.w   (-$3b8,A5)
020F1E: 660A                     bne     $20f2a
020F20: 257C0002229400E6         move.l  #$22294, ($e6,A2)
020F28: 601A                     bra     $20f44
020F2A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020F30: 660A                     bne     $20f3c
020F32: 257C0002229400E6         move.l  #$22294, ($e6,A2)
020F3A: 6008                     bra     $20f44
020F3C: 257C0002229400E6         move.l  #$22294, ($e6,A2)
020F44: 4E75                     rts
020F46: 4A2A005F                 tst.b   ($5f,A2)
020F4A: 66000012                 bne     $20f5e
020F4E: 4A2A00F1                 tst.b   ($f1,A2)
020F52: 6A06                     bpl     $20f5a
020F54: 6000000E                 bra     $20f64

; Code interval begins at 0x020f5a
020F5A: 60000034                 bra     $20f90
020F5E: 4A2A005F                 tst.b   ($5f,A2)
020F62: 6B2C                     bmi     $20f90
020F64: 4A6DFC48                 tst.w   (-$3b8,A5)
020F68: 660A                     bne     $20f74
020F6A: 257C000222A400E6         move.l  #$222a4, ($e6,A2)
020F72: 601A                     bra     $20f8e
020F74: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020F7A: 660A                     bne     $20f86
020F7C: 257C000222A400E6         move.l  #$222a4, ($e6,A2)
020F84: 6008                     bra     $20f8e
020F86: 257C000222A400E6         move.l  #$222a4, ($e6,A2)
020F8E: 4E75                     rts
020F90: 4A6DFC48                 tst.w   (-$3b8,A5)
020F94: 660A                     bne     $20fa0
020F96: 257C000222B400E6         move.l  #$222b4, ($e6,A2)
020F9E: 601A                     bra     $20fba
020FA0: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
020FA6: 660A                     bne     $20fb2
020FA8: 257C000222B400E6         move.l  #$222b4, ($e6,A2)
020FB0: 6008                     bra     $20fba
020FB2: 257C000222B400E6         move.l  #$222b4, ($e6,A2)
020FBA: 4E75                     rts

; Code interval begins at 0x021098
021098: 302A00EC                 move.w  ($ec,A2), D0
02109C: 02400007                 andi.w  #$7, D0
0210A0: 41FA02BE                 lea     ($2be,PC) ; ($21360), A0
0210A4: 20700400                 movea.l (A0,D0.w*4), A0
0210A8: 4ED0                     jmp     (A0)
0210AA: 4A6DFC48                 tst.w   (-$3b8,A5)
0210AE: 660A                     bne     $210ba
0210B0: 257C0002252800E6         move.l  #$22528, ($e6,A2)
0210B8: 601A                     bra     $210d4
0210BA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0210C0: 660A                     bne     $210cc
0210C2: 257C0002252800E6         move.l  #$22528, ($e6,A2)
0210CA: 6008                     bra     $210d4
0210CC: 257C0002252800E6         move.l  #$22528, ($e6,A2)
0210D4: 4A6DFC48                 tst.w   (-$3b8,A5)
0210D8: 660A                     bne     $210e4
0210DA: 257C0002279400F6         move.l  #$22794, ($f6,A2)
0210E2: 601A                     bra     $210fe
0210E4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0210EA: 660A                     bne     $210f6
0210EC: 257C0002279400F6         move.l  #$22794, ($f6,A2)
0210F4: 6008                     bra     $210fe
0210F6: 257C0002279400F6         move.l  #$22794, ($f6,A2)
0210FE: 4E75                     rts
021100: 4A6DFC48                 tst.w   (-$3b8,A5)
021104: 660A                     bne     $21110
021106: 257C0002254400E6         move.l  #$22544, ($e6,A2)
02110E: 601A                     bra     $2112a
021110: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021116: 660A                     bne     $21122
021118: 257C0002254400E6         move.l  #$22544, ($e6,A2)
021120: 6008                     bra     $2112a
021122: 257C0002254400E6         move.l  #$22544, ($e6,A2)
02112A: 4A6DFC48                 tst.w   (-$3b8,A5)
02112E: 660A                     bne     $2113a
021130: 257C000227A000F6         move.l  #$227a0, ($f6,A2)
021138: 601A                     bra     $21154
02113A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021140: 660A                     bne     $2114c
021142: 257C000227A000F6         move.l  #$227a0, ($f6,A2)
02114A: 6008                     bra     $21154
02114C: 257C000227A000F6         move.l  #$227a0, ($f6,A2)
021154: 4E75                     rts
021156: 4A6DFC48                 tst.w   (-$3b8,A5)
02115A: 660A                     bne     $21166
02115C: 257C0002256000E6         move.l  #$22560, ($e6,A2)
021164: 601A                     bra     $21180
021166: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02116C: 660A                     bne     $21178
02116E: 257C0002256000E6         move.l  #$22560, ($e6,A2)
021176: 6008                     bra     $21180
021178: 257C0002256000E6         move.l  #$22560, ($e6,A2)
021180: 4A6DFC48                 tst.w   (-$3b8,A5)
021184: 660A                     bne     $21190
021186: 257C000227AC00F6         move.l  #$227ac, ($f6,A2)
02118E: 601A                     bra     $211aa
021190: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021196: 660A                     bne     $211a2
021198: 257C000227AC00F6         move.l  #$227ac, ($f6,A2)
0211A0: 6008                     bra     $211aa
0211A2: 257C000227AC00F6         move.l  #$227ac, ($f6,A2)
0211AA: 4E75                     rts
0211AC: 4A6DFC48                 tst.w   (-$3b8,A5)
0211B0: 660A                     bne     $211bc
0211B2: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0211BA: 601A                     bra     $211d6
0211BC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0211C2: 660A                     bne     $211ce
0211C4: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0211CC: 6008                     bra     $211d6
0211CE: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0211D6: 4A6DFC48                 tst.w   (-$3b8,A5)
0211DA: 660A                     bne     $211e6
0211DC: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
0211E4: 601A                     bra     $21200
0211E6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0211EC: 660A                     bne     $211f8
0211EE: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
0211F6: 6008                     bra     $21200
0211F8: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
021200: 4E75                     rts
021202: 4A6DFC48                 tst.w   (-$3b8,A5)
021206: 660A                     bne     $21212
021208: 257C0002259800E6         move.l  #$22598, ($e6,A2)
021210: 601A                     bra     $2122c
021212: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021218: 660A                     bne     $21224
02121A: 257C0002259800E6         move.l  #$22598, ($e6,A2)
021222: 6008                     bra     $2122c
021224: 257C0002259800E6         move.l  #$22598, ($e6,A2)
02122C: 4A6DFC48                 tst.w   (-$3b8,A5)
021230: 660A                     bne     $2123c
021232: 257C000227C400F6         move.l  #$227c4, ($f6,A2)
02123A: 601A                     bra     $21256
02123C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021242: 660A                     bne     $2124e
021244: 257C000227C400F6         move.l  #$227c4, ($f6,A2)
02124C: 6008                     bra     $21256
02124E: 257C000227C400F6         move.l  #$227c4, ($f6,A2)
021256: 4E75                     rts
021258: 4A6DFC48                 tst.w   (-$3b8,A5)
02125C: 660A                     bne     $21268
02125E: 257C000225B400E6         move.l  #$225b4, ($e6,A2)
021266: 601A                     bra     $21282
021268: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02126E: 660A                     bne     $2127a
021270: 257C000225B400E6         move.l  #$225b4, ($e6,A2)
021278: 6008                     bra     $21282
02127A: 257C000225B400E6         move.l  #$225b4, ($e6,A2)
021282: 4A6DFC48                 tst.w   (-$3b8,A5)
021286: 660A                     bne     $21292
021288: 257C000227D000F6         move.l  #$227d0, ($f6,A2)
021290: 601A                     bra     $212ac
021292: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021298: 660A                     bne     $212a4
02129A: 257C000227D000F6         move.l  #$227d0, ($f6,A2)
0212A2: 6008                     bra     $212ac
0212A4: 257C000227D000F6         move.l  #$227d0, ($f6,A2)
0212AC: 4E75                     rts
0212AE: 08120000                 btst    #$0, (A2)
0212B2: 6656                     bne     $2130a
0212B4: 4A6DFC48                 tst.w   (-$3b8,A5)
0212B8: 660A                     bne     $212c4
0212BA: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0212C2: 601A                     bra     $212de
0212C4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0212CA: 660A                     bne     $212d6
0212CC: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0212D4: 6008                     bra     $212de
0212D6: 257C0002257C00E6         move.l  #$2257c, ($e6,A2)
0212DE: 4A6DFC48                 tst.w   (-$3b8,A5)
0212E2: 660A                     bne     $212ee
0212E4: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
0212EC: 601A                     bra     $21308
0212EE: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0212F4: 660A                     bne     $21300
0212F6: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
0212FE: 6008                     bra     $21308
021300: 257C000227B800F6         move.l  #$227b8, ($f6,A2)
021308: 6054                     bra     $2135e
02130A: 4A6DFC48                 tst.w   (-$3b8,A5)
02130E: 660A                     bne     $2131a
021310: 257C0002252800E6         move.l  #$22528, ($e6,A2)
021318: 601A                     bra     $21334
02131A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021320: 660A                     bne     $2132c
021322: 257C0002252800E6         move.l  #$22528, ($e6,A2)
02132A: 6008                     bra     $21334
02132C: 257C0002252800E6         move.l  #$22528, ($e6,A2)
021334: 4A6DFC48                 tst.w   (-$3b8,A5)
021338: 660A                     bne     $21344
02133A: 257C0002279400F6         move.l  #$22794, ($f6,A2)
021342: 601A                     bra     $2135e
021344: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
02134A: 660A                     bne     $21356
02134C: 257C0002279400F6         move.l  #$22794, ($f6,A2)
021354: 6008                     bra     $2135e
021356: 257C0002279400F6         move.l  #$22794, ($f6,A2)
02135E: 4E75                     rts

; ROM DATA 0x02000a..0x02002a exclusive: Acht worpselectordoelen
; SHA256 525e641b18f30099d1d75724e9eeae36e32e0990bfa681113e4a2dfedf2cafed
02000A: 0001FD540001FDAA0001FF580001FE00 dc.l $0001FD54, $0001FDAA, $0001FF58, $0001FE00
02001A: 0001FE560001FEAC0001FF580001FF02 dc.l $0001FE56, $0001FEAC, $0001FF58, $0001FF02

; ROM DATA 0x0202f2..0x020312 exclusive: Acht trapselectordoelen
; SHA256 0588f7191751f1a6c9abc5b894d8e5bcb952cc74041428a41fbdda91bd69ba82
0202F2: 0002003C0002009200020240000200E8 dc.l $0002003C, $00020092, $00020240, $000200E8
020302: 0002013E0002019400020240000201EA dc.l $0002013E, $00020194, $00020240, $000201EA

; ROM DATA 0x021b04..0x021e94 exclusive: Worp-/trapbodyreeksen: countdown/graphic-paren
; SHA256 2ad028284efdf5d4038537effacc7f90e4f563647d8d7ed095e520fa0bc53788
021B04: 00051E2D00051E2E00071E2F00031E30 dc.w $0005, $1E2D, $0005, $1E2E, $0007, $1E2F, $0003, $1E30
021B14: 00041E31000A1E320000000000051E33 dc.w $0004, $1E31, $000A, $1E32, $0000, $0000, $0005, $1E33
021B24: 00051E3400071E3500031E3600041E37 dc.w $0005, $1E34, $0007, $1E35, $0003, $1E36, $0004, $1E37
021B34: 000A1E380000000000051E3900051E3A dc.w $000A, $1E38, $0000, $0000, $0005, $1E39, $0005, $1E3A
021B44: 00071E3B00031E3C00041E3D000A1E3E dc.w $0007, $1E3B, $0003, $1E3C, $0004, $1E3D, $000A, $1E3E
021B54: 0000000000051E3F00051E4000071E41 dc.w $0000, $0000, $0005, $1E3F, $0005, $1E40, $0007, $1E41
021B64: 00031E4200041E43000A1E4400000000 dc.w $0003, $1E42, $0004, $1E43, $000A, $1E44, $0000, $0000
021B74: 00051E4500051E4600071E4700031E48 dc.w $0005, $1E45, $0005, $1E46, $0007, $1E47, $0003, $1E48
021B84: 00041E49000A1E4A0000000000051E4B dc.w $0004, $1E49, $000A, $1E4A, $0000, $0000, $0005, $1E4B
021B94: 00051E4C00071E4D00031E4E00041E4F dc.w $0005, $1E4C, $0007, $1E4D, $0003, $1E4E, $0004, $1E4F
021BA4: 000A1E5000000000000521B2000521B3 dc.w $000A, $1E50, $0000, $0000, $0005, $21B2, $0005, $21B3
021BB4: 000721B4000321B5000421B6000A21B7 dc.w $0007, $21B4, $0003, $21B5, $0004, $21B6, $000A, $21B7
021BC4: 00000000000521B8000521B9000721BA dc.w $0000, $0000, $0005, $21B8, $0005, $21B9, $0007, $21BA
021BD4: 000321BB000421BC000A21BD00000000 dc.w $0003, $21BB, $0004, $21BC, $000A, $21BD, $0000, $0000
021BE4: 000521BE000521BF000721C0000321C1 dc.w $0005, $21BE, $0005, $21BF, $0007, $21C0, $0003, $21C1
021BF4: 000421C2000A21C300000000000521C4 dc.w $0004, $21C2, $000A, $21C3, $0000, $0000, $0005, $21C4
021C04: 000521C5000721C6000321C7000421C8 dc.w $0005, $21C5, $0007, $21C6, $0003, $21C7, $0004, $21C8
021C14: 000A21C900000000000521CA000521CB dc.w $000A, $21C9, $0000, $0000, $0005, $21CA, $0005, $21CB
021C24: 000721CC000321CD000421CE000A21CF dc.w $0007, $21CC, $0003, $21CD, $0004, $21CE, $000A, $21CF
021C34: 00000000000521D0000521D1000721D2 dc.w $0000, $0000, $0005, $21D0, $0005, $21D1, $0007, $21D2
021C44: 000321D3000421D4000A21D500000000 dc.w $0003, $21D3, $0004, $21D4, $000A, $21D5, $0000, $0000
021C54: 00061D2F00061D3000061D3100041D32 dc.w $0006, $1D2F, $0006, $1D30, $0006, $1D31, $0004, $1D32
021C64: 00041D3300041D3400061D3500061D36 dc.w $0004, $1D33, $0004, $1D34, $0006, $1D35, $0006, $1D36
021C74: 00061D3700041D38000A1D3900000000 dc.w $0006, $1D37, $0004, $1D38, $000A, $1D39, $0000, $0000
021C84: 00061D3A00061D3B00061D3C00041D3D dc.w $0006, $1D3A, $0006, $1D3B, $0006, $1D3C, $0004, $1D3D
021C94: 00041D3E00041D3F00061D4000061D41 dc.w $0004, $1D3E, $0004, $1D3F, $0006, $1D40, $0006, $1D41
021CA4: 00061D4200041D43000A1D4400000000 dc.w $0006, $1D42, $0004, $1D43, $000A, $1D44, $0000, $0000
021CB4: 00061D4500061D4600061D4700041D48 dc.w $0006, $1D45, $0006, $1D46, $0006, $1D47, $0004, $1D48
021CC4: 00041D4900041D4A00061D4B00061D4C dc.w $0004, $1D49, $0004, $1D4A, $0006, $1D4B, $0006, $1D4C
021CD4: 00061D4D00041D4E000A1D4F00000000 dc.w $0006, $1D4D, $0004, $1D4E, $000A, $1D4F, $0000, $0000
021CE4: 00061D5000061D5100061D5200041D53 dc.w $0006, $1D50, $0006, $1D51, $0006, $1D52, $0004, $1D53
021CF4: 00041D5400041D5500061D5600061D57 dc.w $0004, $1D54, $0004, $1D55, $0006, $1D56, $0006, $1D57
021D04: 00061D5800041D59000A1D5A00000000 dc.w $0006, $1D58, $0004, $1D59, $000A, $1D5A, $0000, $0000
021D14: 00061D5B00061D5C00061D5D00041D5E dc.w $0006, $1D5B, $0006, $1D5C, $0006, $1D5D, $0004, $1D5E
021D24: 00041D5F00041D6000061D6100061D62 dc.w $0004, $1D5F, $0004, $1D60, $0006, $1D61, $0006, $1D62
021D34: 00061D6300041D64000A1D6500000000 dc.w $0006, $1D63, $0004, $1D64, $000A, $1D65, $0000, $0000
021D44: 00061D6600061D6700061D6800041D69 dc.w $0006, $1D66, $0006, $1D67, $0006, $1D68, $0004, $1D69
021D54: 00041D6A00041D6B00061D6C00061D6D dc.w $0004, $1D6A, $0004, $1D6B, $0006, $1D6C, $0006, $1D6D
021D64: 00061D6E00041D6F000A1D7000000000 dc.w $0006, $1D6E, $0004, $1D6F, $000A, $1D70, $0000, $0000
021D74: 000620A0000620A1000620A2000420A3 dc.w $0006, $20A0, $0006, $20A1, $0006, $20A2, $0004, $20A3
021D84: 000420A4000420A5000620A6000620A7 dc.w $0004, $20A4, $0004, $20A5, $0006, $20A6, $0006, $20A7
021D94: 000620A8000420A9000A20AA00000000 dc.w $0006, $20A8, $0004, $20A9, $000A, $20AA, $0000, $0000
021DA4: 000620AB000620AC000620AD000420AE dc.w $0006, $20AB, $0006, $20AC, $0006, $20AD, $0004, $20AE
021DB4: 000420AF000420B0000620B1000620B2 dc.w $0004, $20AF, $0004, $20B0, $0006, $20B1, $0006, $20B2
021DC4: 000620B3000420B4000A20B500000000 dc.w $0006, $20B3, $0004, $20B4, $000A, $20B5, $0000, $0000
021DD4: 000620B6000620B7000620B8000420B9 dc.w $0006, $20B6, $0006, $20B7, $0006, $20B8, $0004, $20B9
021DE4: 000420BA000420BB000620BC000620BD dc.w $0004, $20BA, $0004, $20BB, $0006, $20BC, $0006, $20BD
021DF4: 000620BE000420BF000A20C000000000 dc.w $0006, $20BE, $0004, $20BF, $000A, $20C0, $0000, $0000
021E04: 000620C1000620C2000620C3000420C4 dc.w $0006, $20C1, $0006, $20C2, $0006, $20C3, $0004, $20C4
021E14: 000420C5000420C6000620C7000620C8 dc.w $0004, $20C5, $0004, $20C6, $0006, $20C7, $0006, $20C8
021E24: 000620C9000420CA000A20CB00000000 dc.w $0006, $20C9, $0004, $20CA, $000A, $20CB, $0000, $0000
021E34: 000620CC000620CD000620CE000420CF dc.w $0006, $20CC, $0006, $20CD, $0006, $20CE, $0004, $20CF
021E44: 000420D0000420D1000620D2000620D3 dc.w $0004, $20D0, $0004, $20D1, $0006, $20D2, $0006, $20D3
021E54: 000620D4000420D5000A20D600000000 dc.w $0006, $20D4, $0004, $20D5, $000A, $20D6, $0000, $0000
021E64: 000620D7000620D8000620D9000420DA dc.w $0006, $20D7, $0006, $20D8, $0006, $20D9, $0004, $20DA
021E74: 000420DB000420DC000620DD000620DE dc.w $0004, $20DB, $0004, $20DC, $0006, $20DD, $0006, $20DE
021E84: 000620DF000420E0000A20E100000000 dc.w $0006, $20DF, $0004, $20E0, $000A, $20E1, $0000, $0000

; ROM DATA 0x02235c..0x02243c exclusive: Lage reactie- en vasthoudreeksen
; SHA256 a3cc50aacc282e50209de84ce824248fb2ab87618167876533fbbdf6574e72ac
02235C: 003C1F5100081F5200081F5300081F54 dc.w $003C, $1F51, $0008, $1F52, $0008, $1F53, $0008, $1F54
02236C: 000D1F5500081F5400081F5300131F52 dc.w $000D, $1F55, $0008, $1F54, $0008, $1F53, $0013, $1F52
02237C: 00081F5300081F54000D1F55000D1F56 dc.w $0008, $1F53, $0008, $1F54, $000D, $1F55, $000D, $1F56
02238C: 00411F51FFFFFFFF003C1F5700081F58 dc.w $0041, $1F51, $FFFF, $FFFF, $003C, $1F57, $0008, $1F58
02239C: 00081F5900081F5A000D1F5B00081F5A dc.w $0008, $1F59, $0008, $1F5A, $000D, $1F5B, $0008, $1F5A
0223AC: 00081F5900131F5800081F5900081F5A dc.w $0008, $1F59, $0013, $1F58, $0008, $1F59, $0008, $1F5A
0223BC: 000D1F5B000D1F5C00411F57FFFFFFFF dc.w $000D, $1F5B, $000D, $1F5C, $0041, $1F57, $FFFF, $FFFF
0223CC: 000A21A4000A21A5001321A6000A21A7 dc.w $000A, $21A4, $000A, $21A5, $0013, $21A6, $000A, $21A7
0223DC: 000A21A6000A21A5001421A4FFFFFFFF dc.w $000A, $21A6, $000A, $21A5, $0014, $21A4, $FFFF, $FFFF
0223EC: 000A21A8000A21A9001321AA000A21AB dc.w $000A, $21A8, $000A, $21A9, $0013, $21AA, $000A, $21AB
0223FC: 000A21AA000A21A9001421A8FFFFFFFF dc.w $000A, $21AA, $000A, $21A9, $0014, $21A8, $FFFF, $FFFF
02240C: 00281F5DFFFFFFFF00281F60FFFFFFFF dc.w $0028, $1F5D, $FFFF, $FFFF, $0028, $1F60, $FFFF, $FFFF
02241C: 000A1F5E000A1F5F001E1F5EFFFFFFFF dc.w $000A, $1F5E, $000A, $1F5F, $001E, $1F5E, $FFFF, $FFFF
02242C: 000A1F61000A1F62001E1F61FFFFFFFF dc.w $000A, $1F61, $000A, $1F62, $001E, $1F61, $FFFF, $FFFF

; ROM DATA 0x0225d0..0x0226f0 exclusive: Losse baloverlayreeksen
; SHA256 ebedc9118427c65bdcb599d0b3ce2ef5a5af5be4823bfdce6710d7ef734dcdad
0225D0: 22A322A422A522A622A722A622A522A4 dc.w $22A3, $22A4, $22A5, $22A6, $22A7, $22A6, $22A5, $22A4
0225E0: 22A522A622A722A822A322A922AA22AB dc.w $22A5, $22A6, $22A7, $22A8, $22A3, $22A9, $22AA, $22AB
0225F0: 22AC22AD22AC22AB22AA22AB22AC22AD dc.w $22AC, $22AD, $22AC, $22AB, $22AA, $22AB, $22AC, $22AD
022600: 22AE22A922AF22B022B122B222B122B0 dc.w $22AE, $22A9, $22AF, $22B0, $22B1, $22B2, $22B1, $22B0
022610: 22AF22B322B422B522B622B522B422B3 dc.w $22AF, $22B3, $22B4, $22B5, $22B6, $22B5, $22B4, $22B3
022620: 22B722B822BB22BC22BD22BE22BF22C0 dc.w $22B7, $22B8, $22BB, $22BC, $22BD, $22BE, $22BF, $22C0
022630: 22C122C222C322C422C522C622C722C8 dc.w $22C1, $22C2, $22C3, $22C4, $22C5, $22C6, $22C7, $22C8
022640: 22C922CA22CB22CC22CD22CE22CF22D0 dc.w $22C9, $22CA, $22CB, $22CC, $22CD, $22CE, $22CF, $22D0
022650: 22D122D222D322D422D522D622D722D8 dc.w $22D1, $22D2, $22D3, $22D4, $22D5, $22D6, $22D7, $22D8
022660: 22D922DA22DB22DC22DD22DE22DF22E0 dc.w $22D9, $22DA, $22DB, $22DC, $22DD, $22DE, $22DF, $22E0
022670: 22E122E222E322E422E522E622E722E8 dc.w $22E1, $22E2, $22E3, $22E4, $22E5, $22E6, $22E7, $22E8
022680: 22E922EA22EB22EC22ED22EE22EF22F0 dc.w $22E9, $22EA, $22EB, $22EC, $22ED, $22EE, $22EF, $22F0
022690: 22F122F222F322F422F522F622F722F8 dc.w $22F1, $22F2, $22F3, $22F4, $22F5, $22F6, $22F7, $22F8
0226A0: 22F922FA22FB22FC22FD22FE22FF2300 dc.w $22F9, $22FA, $22FB, $22FC, $22FD, $22FE, $22FF, $2300
0226B0: 23012302230323042305230623072308 dc.w $2301, $2302, $2303, $2304, $2305, $2306, $2307, $2308
0226C0: 2309230A230B230C230D230E230F2310 dc.w $2309, $230A, $230B, $230C, $230D, $230E, $230F, $2310
0226D0: 23112312231323142315231623172318 dc.w $2311, $2312, $2313, $2314, $2315, $2316, $2317, $2318
0226E0: 2319231A231B231C231D231E231F2320 dc.w $2319, $231A, $231B, $231C, $231D, $231E, $231F, $2320

; ROM DATA 0x020a78..0x020a98 exclusive: Afweerselectordoelen voor de eerste richtingsgroep
; SHA256 dbe25cb6a76ca010947c397801b57930d2ff5fba81a1ec40200c39df1ef40ad4
020A78: 00020930000208280002085400020880 dc.l $00020930, $00020828, $00020854, $00020880
020A88: 00020940000208AC000208D800020904 dc.l $00020940, $000208AC, $000208D8, $00020904

; ROM DATA 0x020a98..0x020ab8 exclusive: Afweerselectordoelen voor de tweede richtingsgroep
; SHA256 c9cdd70c17155dbec80b69c76fc5d4a47a4066cdce387e87c2c3f8ac3ced9556
020A98: 00020A58000209500002097C000209A8 dc.l $00020A58, $00020950, $0002097C, $000209A8
020AA8: 00020A68000209D400020A0000020A2C dc.l $00020A68, $000209D4, $00020A00, $00020A2C

; ROM DATA 0x021fcc..0x022224 exclusive: Duikvangst- en afweerbodyreeksen: countdown/graphic-paren
; SHA256 f338aea26b1e6f1fcb5bb7378c9a696a7c525ab24fdba4519f4e0a194fbe7238
021FCC: 00021C77000D1C78000A1C7900051C7A dc.w $0002, $1C77, $000D, $1C78, $000A, $1C79, $0005, $1C7A
021FDC: FFFFFFFF00021C7B000D1C7C000A1C7D dc.w $FFFF, $FFFF, $0002, $1C7B, $000D, $1C7C, $000A, $1C7D
021FEC: 00051C7EFFFFFFFF00021C7F000D1C80 dc.w $0005, $1C7E, $FFFF, $FFFF, $0002, $1C7F, $000D, $1C80
021FFC: 000A1C8100051C82FFFFFFFF00021C83 dc.w $000A, $1C81, $0005, $1C82, $FFFF, $FFFF, $0002, $1C83
02200C: 000D1C84000A1C8500051C86FFFFFFFF dc.w $000D, $1C84, $000A, $1C85, $0005, $1C86, $FFFF, $FFFF
02201C: 00021C87000D1C88000A1C8900051C8A dc.w $0002, $1C87, $000D, $1C88, $000A, $1C89, $0005, $1C8A
02202C: FFFFFFFF00021C8B000D1C8C000A1C8D dc.w $FFFF, $FFFF, $0002, $1C8B, $000D, $1C8C, $000A, $1C8D
02203C: 00051C8EFFFFFFFF00021C8F000D1C90 dc.w $0005, $1C8E, $FFFF, $FFFF, $0002, $1C8F, $000D, $1C90
02204C: 000A1C9100051C92FFFFFFFF00021C93 dc.w $000A, $1C91, $0005, $1C92, $FFFF, $FFFF, $0002, $1C93
02205C: 000D1C94000A1C9500051C96FFFFFFFF dc.w $000D, $1C94, $000A, $1C95, $0005, $1C96, $FFFF, $FFFF
02206C: 00021C97000D1C98000A1C9900051C9A dc.w $0002, $1C97, $000D, $1C98, $000A, $1C99, $0005, $1C9A
02207C: FFFFFFFF00021C9B000D1C9C000A1C9D dc.w $FFFF, $FFFF, $0002, $1C9B, $000D, $1C9C, $000A, $1C9D
02208C: 00051C9EFFFFFFFF00021C9F000D1CA0 dc.w $0005, $1C9E, $FFFF, $FFFF, $0002, $1C9F, $000D, $1CA0
02209C: 000A1CA100051CA2FFFFFFFF00021CA3 dc.w $000A, $1CA1, $0005, $1CA2, $FFFF, $FFFF, $0002, $1CA3
0220AC: 000D1CA4000A1CA500051CA6FFFFFFFF dc.w $000D, $1CA4, $000A, $1CA5, $0005, $1CA6, $FFFF, $FFFF
0220BC: 00021F6F000D1F70000A1F7100051F72 dc.w $0002, $1F6F, $000D, $1F70, $000A, $1F71, $0005, $1F72
0220CC: FFFFFFFF00021F73000D1F74000A1F75 dc.w $FFFF, $FFFF, $0002, $1F73, $000D, $1F74, $000A, $1F75
0220DC: 00051F76FFFFFFFF00021F77000D1F78 dc.w $0005, $1F76, $FFFF, $FFFF, $0002, $1F77, $000D, $1F78
0220EC: 000A1F7900051F7AFFFFFFFF00021F7B dc.w $000A, $1F79, $0005, $1F7A, $FFFF, $FFFF, $0002, $1F7B
0220FC: 000D1F7C000A1F7D00051F7EFFFFFFFF dc.w $000D, $1F7C, $000A, $1F7D, $0005, $1F7E, $FFFF, $FFFF
02210C: 00021F7F000D1F80000A1F8100051F82 dc.w $0002, $1F7F, $000D, $1F80, $000A, $1F81, $0005, $1F82
02211C: FFFFFFFF00021F83000D1F84000A1F85 dc.w $FFFF, $FFFF, $0002, $1F83, $000D, $1F84, $000A, $1F85
02212C: 00051F86FFFFFFFF00021F87000D1F88 dc.w $0005, $1F86, $FFFF, $FFFF, $0002, $1F87, $000D, $1F88
02213C: 000A1F8900051F8AFFFFFFFF00021F8B dc.w $000A, $1F89, $0005, $1F8A, $FFFF, $FFFF, $0002, $1F8B
02214C: 000D1F8C000A1F8D00051F8EFFFFFFFF dc.w $000D, $1F8C, $000A, $1F8D, $0005, $1F8E, $FFFF, $FFFF
02215C: 00021F8F000D1F90000A1F9100051F92 dc.w $0002, $1F8F, $000D, $1F90, $000A, $1F91, $0005, $1F92
02216C: FFFFFFFF00021F93000D1F94000A1F95 dc.w $FFFF, $FFFF, $0002, $1F93, $000D, $1F94, $000A, $1F95
02217C: 00051F96FFFFFFFF00021F97000D1F98 dc.w $0005, $1F96, $FFFF, $FFFF, $0002, $1F97, $000D, $1F98
02218C: 000A1F9900051F9AFFFFFFFF00021F9B dc.w $000A, $1F99, $0005, $1F9A, $FFFF, $FFFF, $0002, $1F9B
02219C: 000D1F9C000A1F9D00051F9EFFFFFFFF dc.w $000D, $1F9C, $000A, $1F9D, $0005, $1F9E, $FFFF, $FFFF
0221AC: 00021CAF00051CB000121CB100051CB2 dc.w $0002, $1CAF, $0005, $1CB0, $0012, $1CB1, $0005, $1CB2
0221BC: FFFFFFFF00021CB300051CB400121CB5 dc.w $FFFF, $FFFF, $0002, $1CB3, $0005, $1CB4, $0012, $1CB5
0221CC: 00051CB6FFFFFFFF00021FAF00051FB0 dc.w $0005, $1CB6, $FFFF, $FFFF, $0002, $1FAF, $0005, $1FB0
0221DC: 00121FB100051FB2FFFFFFFF00021FB3 dc.w $0012, $1FB1, $0005, $1FB2, $FFFF, $FFFF, $0002, $1FB3
0221EC: 00051FB400121FB500051FB6FFFFFFFF dc.w $0005, $1FB4, $0012, $1FB5, $0005, $1FB6, $FFFF, $FFFF
0221FC: 00021FB700051FB800121FB900051FBA dc.w $0002, $1FB7, $0005, $1FB8, $0012, $1FB9, $0005, $1FBA
02220C: FFFFFFFF00021FBB00051FBC00121FBD dc.w $FFFF, $FFFF, $0002, $1FBB, $0005, $1FBC, $0012, $1FBD
02221C: 00051FBEFFFFFFFF                 dc.w $0005, $1FBE, $FFFF, $FFFF

; ROM DATA 0x022284..0x0222c4 exclusive: Vier oorspronkelijke herstelreeksen
; SHA256 8609594e70d8fb45012ff3651d1d734cdd1deed97f5a0aa880795e0488c4a4cb
022284: 000A2086000820870006208800000000 dc.w $000A, $2086, $0008, $2087, $0006, $2088, $0000, $0000
022294: 000A208B0008208C0006208D00000000 dc.w $000A, $208B, $0008, $208C, $0006, $208D, $0000, $0000
0222A4: 000A2090000820910006209200000000 dc.w $000A, $2090, $0008, $2091, $0006, $2092, $0000, $0000
0222B4: 000A2095000820960006209700000000 dc.w $000A, $2095, $0008, $2096, $0006, $2097, $0000, $0000

; ROM DATA 0x0207c0..0x0207e0 exclusive: Duikvangstselectordoelen voor eerste richtingsgroep
; SHA256 cbf66ccd1031800749921939b4d0dc95c9efbb39c963c206050fe76a9eae9227
0207C0: 00020558000203300002038C000203E8 dc.l $00020558, $00020330, $0002038C, $000203E8
0207D0: 0002056800020444000204A0000204FC dc.l $00020568, $00020444, $000204A0, $000204FC

; ROM DATA 0x0207e0..0x020800 exclusive: Duikvangstselectordoelen voor tweede richtingsgroep
; SHA256 0fdb9968157d63016e268a1979063fd68ffc154f55d351d8c66c7b70b6e75d66
0207E0: 000207A000020578000205D400020630 dc.l $000207A0, $00020578, $000205D4, $00020630
0207F0: 000207B00002068C000206E800020744 dc.l $000207B0, $0002068C, $000206E8, $00020744

; ROM DATA 0x022224..0x022284 exclusive: Vier oorspronkelijke opstaanreeksen met bal
; SHA256 1d6708ae8714478955ec91f53e67746219a3be3d4479a5e979cf611d1f40e839
022224: 00142072000A2073000A2074000A2075 dc.w $0014, $2072, $000A, $2073, $000A, $2074, $000A, $2075
022234: 000A20760000000000142077000A2078 dc.w $000A, $2076, $0000, $0000, $0014, $2077, $000A, $2078
022244: 000A2079000A207A000A207B00000000 dc.w $000A, $2079, $000A, $207A, $000A, $207B, $0000, $0000
022254: 0014207C000A207D000A207E000A207F dc.w $0014, $207C, $000A, $207D, $000A, $207E, $000A, $207F
022264: 000A20800000000000142081000A2082 dc.w $000A, $2080, $0000, $0000, $0014, $2081, $000A, $2082
022274: 000A2083000A2084000A208500000000 dc.w $000A, $2083, $000A, $2084, $000A, $2085, $0000, $0000

; ROM DATA 0x0226f8..0x022780 exclusive: Opstaan- en duikvangstbaloverlays
; SHA256 a051a1e37fb14b637e8a101ef41ac314bd558cf0c0a269d17af4ece7fd92e72f
0226F8: 23412342234323442345234623472348 dc.w $2341, $2342, $2343, $2344, $2345, $2346, $2347, $2348
022708: 2349234A234B234C234D234E234F2350 dc.w $2349, $234A, $234B, $234C, $234D, $234E, $234F, $2350
022718: 23512352235323542355235623572358 dc.w $2351, $2352, $2353, $2354, $2355, $2356, $2357, $2358
022728: 2359235A235B235C235D235E235F2360 dc.w $2359, $235A, $235B, $235C, $235D, $235E, $235F, $2360
022738: 23612362236323642365236623672368 dc.w $2361, $2362, $2363, $2364, $2365, $2366, $2367, $2368
022748: 2369236A236B236C236D236E236F2370 dc.w $2369, $236A, $236B, $236C, $236D, $236E, $236F, $2370
022758: 23712372237323742375237623772378 dc.w $2371, $2372, $2373, $2374, $2375, $2376, $2377, $2378
022768: 2379237A237B237C237D237E237F2380 dc.w $2379, $237A, $237B, $237C, $237D, $237E, $237F, $2380
022778: 2381238223832384                 dc.w $2381, $2382, $2383, $2384

; ROM DATA 0x0219b4..0x021a38 exclusive: Drie oorspronkelijke terugloopreeksen met bal
; SHA256 b67c3846806ca8194ca9af1e2fbd9e0e80b8926ff38a9894133dfe41c706067c
0219B4: 00021DAD00021DB500021DBD00021DC5 dc.w $0002, $1DAD, $0002, $1DB5, $0002, $1DBD, $0002, $1DC5
0219C4: 00021DCD00021DD500021DDD00021DE5 dc.w $0002, $1DCD, $0002, $1DD5, $0002, $1DDD, $0002, $1DE5
0219D4: 00021DED00021DF5FFFFFFFF00021EA9 dc.w $0002, $1DED, $0002, $1DF5, $FFFF, $FFFF, $0002, $1EA9
0219E4: 00021EB100021EB900021EC100021EC9 dc.w $0002, $1EB1, $0002, $1EB9, $0002, $1EC1, $0002, $1EC9
0219F4: 00021ED100021ED900021EE100021EE9 dc.w $0002, $1ED1, $0002, $1ED9, $0002, $1EE1, $0002, $1EE9
021A04: 00021EF1FFFFFFFF000221240002212C dc.w $0002, $1EF1, $FFFF, $FFFF, $0002, $2124, $0002, $212C
021A14: 000221340002213C000221440002214C dc.w $0002, $2134, $0002, $213C, $0002, $2144, $0002, $214C
021A24: 000221540002215C000221640002216C dc.w $0002, $2154, $0002, $215C, $0002, $2164, $0002, $216C
021A34: FFFFFFFF                         dc.w $FFFF, $FFFF

; ROM DATA 0x022780..0x022794 exclusive: Baloverlay tijdens dragen en teruglopen
; SHA256 37f29cf971b2d5f90094fa307bed12094c398ec8bd1e2a12ad5230ac77f656ff
022780: 2385238D2395239D23A523AD23B523BD dc.w $2385, $238D, $2395, $239D, $23A5, $23AD, $23B5, $23BD
022790: 23C523CD                         dc.w $23C5, $23CD

; ROM DATA 0x021360..0x021380 exclusive: Acht state6-contactselectordoelen
; SHA256 166b3afe1c23a5a80f6b7e3fc1a9dedea1a04d22ab9040ff06188dba185575a2
021360: 000210AA00021100000212AE00021156 dc.l $000210AA, $00021100, $000212AE, $00021156
021370: 000211AC00021202000212AE00021258 dc.l $000211AC, $00021202, $000212AE, $00021258

; ROM DATA 0x022528..0x0225d0 exclusive: Zes state6-contactbodyreeksen
; SHA256 d9b9c1f4a155a3bae75fd5368c10f67c3ed78a2571fec76d7f13b264f689b204
022528: 0005202C0008202D0006202E0007202F dc.w $0005, $202C, $0008, $202D, $0006, $202E, $0007, $202F
022538: 00082030000920310000000000052032 dc.w $0008, $2030, $0009, $2031, $0000, $0000, $0005, $2032
022548: 00082033000620340007203500082036 dc.w $0008, $2033, $0006, $2034, $0007, $2035, $0008, $2036
022558: 00092037000000000005203800082039 dc.w $0009, $2037, $0000, $0000, $0005, $2038, $0008, $2039
022568: 0006203A0007203B0008203C0009203D dc.w $0006, $203A, $0007, $203B, $0008, $203C, $0009, $203D
022578: 000000000005203E0008203F00062040 dc.w $0000, $0000, $0005, $203E, $0008, $203F, $0006, $2040
022588: 00072041000820420009204300000000 dc.w $0007, $2041, $0008, $2042, $0009, $2043, $0000, $0000
022598: 00052044000820450006204600072047 dc.w $0005, $2044, $0008, $2045, $0006, $2046, $0007, $2047
0225A8: 0008204800092049000000000005204A dc.w $0008, $2048, $0009, $2049, $0000, $0000, $0005, $204A
0225B8: 0008204B0006204C0007204D0008204E dc.w $0008, $204B, $0006, $204C, $0007, $204D, $0008, $204E
0225C8: 0009204F00000000                 dc.w $0009, $204F, $0000, $0000

; ROM DATA 0x022794..0x0227dc exclusive: Zes state6-baloverlayreeksen
; SHA256 d7d7f8a1189bec22a5be45be3954a005bbeac530fb78931c48317de5f9af1b38
022794: 23D523D623D723D823D923DA23DB23DC dc.w $23D5, $23D6, $23D7, $23D8, $23D9, $23DA, $23DB, $23DC
0227A4: 23DD23DE23DF23E023E123E223E323E4 dc.w $23DD, $23DE, $23DF, $23E0, $23E1, $23E2, $23E3, $23E4
0227B4: 23E523E623E723E823E923EA23EB23EC dc.w $23E5, $23E6, $23E7, $23E8, $23E9, $23EA, $23EB, $23EC
0227C4: 23ED23EE23EF23F023F123F223F323F4 dc.w $23ED, $23EE, $23EF, $23F0, $23F1, $23F2, $23F3, $23F4
0227D4: 23F523F623F723F8                 dc.w $23F5, $23F6, $23F7, $23F8
