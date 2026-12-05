01BF5C: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01BF62: 426A 005A                clr.w   ($5a,A2)
01BF66: 08EA 0005 0001           bset    #$5, ($1,A2)
01BF6C: 3D7C 1200 002C           move.w  #$1200, ($2c,A6)
01BF72: 426A 0004                clr.w   ($4,A2)
01BF76: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01BF7C: 257C 0001 BF86 00DE      move.l  #$1bf86, ($de,A2)
01BF84: 4E75                     rts
01BF86: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01BF8C: 426A 005A                clr.w   ($5a,A2)
01BF90: 0892 0007                bclr    #$7, (A2)
01BF94: 4EBA 3B30                jsr     ($3b30,PC) ; ($1fac6)
01BF98: 4A6D 0090                tst.w   ($90,A5)
01BF9C: 6604                     bne     $1bfa2
01BF9E: 426E 002E                clr.w   ($2e,A6)
01BFA2: 4216                     clr.b   (A6)
01BFA4: 0892 0005                bclr    #$5, (A2)
01BFA8: 4A16                     tst.b   (A6)
01BFAA: 672C                     beq     $1bfd8
01BFAC: 4A6D FC48                tst.w   (-$3b8,A5)
01BFB0: 660A                     bne     $1bfbc
01BFB2: 257C 0002 18DC 00E6      move.l  #$218dc, ($e6,A2)
01BFBA: 601A                     bra     $1bfd6
01BFBC: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01BFC2: 660A                     bne     $1bfce
01BFC4: 257C 0002 18F8 00E6      move.l  #$218f8, ($e6,A2)
01BFCC: 6008                     bra     $1bfd6
01BFCE: 257C 0002 1914 00E6      move.l  #$21914, ($e6,A2)
01BFD6: 602A                     bra     $1c002
01BFD8: 4A6D FC48                tst.w   (-$3b8,A5)
01BFDC: 660A                     bne     $1bfe8
01BFDE: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01BFE6: 601A                     bra     $1c002
01BFE8: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01BFEE: 660A                     bne     $1bffa
01BFF0: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01BFF8: 6008                     bra     $1c002
01BFFA: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C002: 302A 0070                move.w  ($70,A2), D0
01C006: 0600 0010                addi.b  #$10, D0
01C00A: EA48                     lsr.w   #5, D0
01C00C: 3540 00EC                move.w  D0, ($ec,A2)
01C010: 4EBA 68D0                jsr     ($68d0,PC) ; ($228e2)
01C014: 4A6D 0090                tst.w   ($90,A5)
01C018: 671A                     beq     $1c034
01C01A: 302D E860                move.w  (-$17a0,A5), D0
01C01E: 0C6D 000F 1B9C           cmpi.w  #$f, ($1b9c,A5)
01C024: 6F06                     ble     $1c02c
01C026: 0240 001F                andi.w  #$1f, D0
01C02A: 6004                     bra     $1c030
01C02C: 0240 003F                andi.w  #$3f, D0
01C030: 3D40 002E                move.w  D0, ($2e,A6)
01C034: 0C6D 0002 0090           cmpi.w  #$2, ($90,A5)
01C03A: 6610                     bne     $1c04c
01C03C: 357C 000A 00E2           move.w  #$a, ($e2,A2)
01C042: 257C 0001 C04C 00DE      move.l  #$1c04c, ($de,A2)
01C04A: 4E75                     rts
01C04C: 082D 0000 3B48           btst    #$0, ($3b48,A5)
01C052: 6728                     beq     $1c07c
01C054: 082D 0001 3B48           btst    #$1, ($3b48,A5)
01C05A: 6710                     beq     $1c06c
01C05C: 357C 0003 00E2           move.w  #$3, ($e2,A2)
01C062: 257C 0001 C06C 00DE      move.l  #$1c06c, ($de,A2)
01C06A: 4E75                     rts
01C06C: 357C 0004 00E2           move.w  #$4, ($e2,A2)
01C072: 257C 0001 C07C 00DE      move.l  #$1c07c, ($de,A2)
01C07A: 4E75                     rts
01C07C: 0C6D 0003 0090           cmpi.w  #$3, ($90,A5)
01C082: 6616                     bne     $1c09a
01C084: 4A2D 07A2                tst.b   ($7a2,A5)
01C088: 6710                     beq     $1c09a
01C08A: 357C 000E 00E2           move.w  #$e, ($e2,A2)
01C090: 257C 0001 C09A 00DE      move.l  #$1c09a, ($de,A2)
01C098: 4E75                     rts
01C09A: 4EBA 530E                jsr     ($530e,PC) ; ($213aa)
01C09E: 6A0C                     bpl     $1c0ac
01C0A0: 4EB9 0002 B22A           jsr     $2b22a.l
01C0A6: 1B7C 00FF 015D           move.b  #$ff, ($15d,A5)
01C0AC: 4A2E 0035                tst.b   ($35,A6)
01C0B0: 6710                     beq     $1c0c2
01C0B2: 357C 0007 00E2           move.w  #$7, ($e2,A2)
01C0B8: 257C 0001 C0C2 00DE      move.l  #$1c0c2, ($de,A2)
01C0C0: 4E75                     rts
01C0C2: E9D2 21C1                bfextu  (A2) {7:1}, D2; (2+)
01C0C6: 4A2D 3B4E                tst.b   ($3b4e,A5)
01C0CA: 670E                     beq     $1c0da
01C0CC: 6A06                     bpl     $1c0d4
01C0CE: 0C42 0001                cmpi.w  #$1, D2
01C0D2: 6002                     bra     $1c0d6
01C0D4: 4A42                     tst.w   D2
01C0D6: 6600 020E                bne     $1c2e6
01C0DA: 4A6D 0090                tst.w   ($90,A5)
01C0DE: 6610                     bne     $1c0f0
01C0E0: 4A6E 002E                tst.w   ($2e,A6)
01C0E4: 670A                     beq     $1c0f0
01C0E6: 046E 0001 002E           subi.w  #$1, ($2e,A6)
01C0EC: 6000 01F8                bra     $1c2e6
01C0F0: 082D 0004 3B48           btst    #$4, ($3b48,A5)
01C0F6: 6738                     beq     $1c130
01C0F8: 4CAD 0003 3B4E           movem.w ($3b4e,A5), D0-D1
01C0FE: 4EBA 6B06                jsr     ($6b06,PC) ; ($22c06)
01C102: 6B2C                     bmi     $1c130
01C104: 4EBA 6DE4                jsr     ($6de4,PC) ; ($22eea)
01C108: 0C2E 0048 0003           cmpi.b  #$48, ($3,A6)
01C10E: 6610                     bne     $1c120
01C110: 357C 000A 00E2           move.w  #$a, ($e2,A2)
01C116: 257C 0001 C120 00DE      move.l  #$1c120, ($de,A2)
01C11E: 4E75                     rts
01C120: 357C 0002 00E2           move.w  #$2, ($e2,A2)
01C126: 257C 0001 C130 00DE      move.l  #$1c130, ($de,A2)
01C12E: 4E75                     rts
01C130: 082D 0005 3B48           btst    #$5, ($3b48,A5)
01C136: 6700 0086                beq     $1c1be
01C13A: 4EBA 6AE0                jsr     ($6ae0,PC) ; ($22c1c)
01C13E: 48AE 0003 0006           movem.w D0-D1, ($6,A6)
01C144: 0C2E 00FF 0003           cmpi.b  #-$1, ($3,A6)
01C14A: 6610                     bne     $1c15c
01C14C: 357C 000C 00E2           move.w  #$c, ($e2,A2)
01C152: 257C 0001 C15C 00DE      move.l  #$1c15c, ($de,A2)
01C15A: 4E75                     rts
01C15C: 0C2E 0010 0003           cmpi.b  #$10, ($3,A6)
01C162: 6D14                     blt     $1c178
01C164: 4EBA 7068                jsr     ($7068,PC) ; ($231ce)
01C168: 357C 0002 00E2           move.w  #$2, ($e2,A2)
01C16E: 257C 0001 C178 00DE      move.l  #$1c178, ($de,A2)
01C176: 4E75                     rts
01C178: 906A 0006                sub.w   ($6,A2), D0
01C17C: 926A 0008                sub.w   ($8,A2), D1
01C180: 4EB8 4EA8                jsr     $4ea8.w
01C184: 302A 0040                move.w  ($40,A2), D0
01C188: 342E 0004                move.w  ($4,A6), D2
01C18C: 0C2E 0002 0003           cmpi.b  #$2, ($3,A6)
01C192: 6604                     bne     $1c198
01C194: 0442 000C                subi.w  #$c, D2
01C198: C1C2                     muls.w  D2, D0
01C19A: B240                     cmp.w   D0, D1
01C19C: 6310                     bls     $1c1ae
01C19E: 357C 000C 00E2           move.w  #$c, ($e2,A2)
01C1A4: 257C 0001 C1AE 00DE      move.l  #$1c1ae, ($de,A2)
01C1AC: 4E75                     rts
01C1AE: 357C 000D 00E2           move.w  #$d, ($e2,A2)
01C1B4: 257C 0001 C1BE 00DE      move.l  #$1c1be, ($de,A2)
01C1BC: 4E75                     rts
01C1BE: 082A 0006 0001           btst    #$6, ($1,A2)
01C1C4: 6774                     beq     $1c23a
01C1C6: 4A6D 0090                tst.w   ($90,A5)
01C1CA: 674C                     beq     $1c218
01C1CC: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C1D2: 426A 005A                clr.w   ($5a,A2)
01C1D6: 4A6D FC48                tst.w   (-$3b8,A5)
01C1DA: 660A                     bne     $1c1e6
01C1DC: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01C1E4: 601A                     bra     $1c200
01C1E6: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C1EC: 660A                     bne     $1c1f8
01C1EE: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01C1F6: 6008                     bra     $1c200
01C1F8: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C200: 4EBA 66E0                jsr     ($66e0,PC) ; ($228e2)
01C204: 08AA 0006 0001           bclr    #$6, ($1,A2)
01C20A: 08AD 0007 3B48           bclr    #$7, ($3b48,A5)
01C210: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C216: 6022                     bra     $1c23a
01C218: 3F3C 001F                move.w  #$1f, -(A7)
01C21C: 4EB8 09E4                jsr     $9e4.w
01C220: 544F                     addq.w  #2, A7
01C222: 303C 0005                move.w  #$5, D0
01C226: 4EB8 5514                jsr     $5514.w
01C22A: 257C 0001 E600 00DE      move.l  #$1e600, ($de,A2)
01C232: 157C 000D 00DE           move.b  #$d, ($de,A2)
01C238: 4E75                     rts
01C23A: 4A6D 0090                tst.w   ($90,A5)
01C23E: 6600 00A6                bne     $1c2e6
01C242: 4CAD 0003 3B4E           movem.w ($3b4e,A5), D0-D1
01C248: 082D 0007 3B48           btst    #$7, ($3b48,A5)
01C24E: 670A                     beq     $1c25a
01C250: 4EBA 698C                jsr     ($698c,PC) ; ($22bde)
01C254: 6B00 0090                bmi     $1c2e6
01C258: 6012                     bra     $1c26c
01C25A: 4A6D 3B6A                tst.w   ($3b6a,A5)
01C25E: 6706                     beq     $1c266
01C260: 4EBA 697C                jsr     ($697c,PC) ; ($22bde)
01C264: 6004                     bra     $1c26a
01C266: 4EBA 68CA                jsr     ($68ca,PC) ; ($22b32)
01C26A: 6B7A                     bmi     $1c2e6
01C26C: 4CAD 0003 3B4E           movem.w ($3b4e,A5), D0-D1
01C272: 906A 0006                sub.w   ($6,A2), D0
01C276: 926A 0008                sub.w   ($8,A2), D1
01C27A: 4EB8 4EA8                jsr     $4ea8.w
01C27E: 0C41 0600                cmpi.w  #$600, D1
01C282: 6E62                     bgt     $1c2e6
01C284: 082D 0007 3B48           btst    #$7, ($3b48,A5)
01C28A: 6610                     bne     $1c29c
01C28C: 357C 0005 00E2           move.w  #$5, ($e2,A2)
01C292: 257C 0001 C29C 00DE      move.l  #$1c29c, ($de,A2)
01C29A: 4E75                     rts
01C29C: 206D 1B8A                movea.l ($1b8a,A5), A0
01C2A0: E9D0 01C1                bfextu  (A0) {7:1}, D0; (2+)
01C2A4: E9D2 11C1                bfextu  (A2) {7:1}, D1; (2+)
01C2A8: 9240                     sub.w   D0, D1
01C2AA: 673A                     beq     $1c2e6
01C2AC: 0C6D 0001 0122           cmpi.w  #$1, ($122,A5)
01C2B2: 6622                     bne     $1c2d6
01C2B4: 4EBA 37E2                jsr     ($37e2,PC) ; ($1fa98)
01C2B8: 6A1C                     bpl     $1c2d6
01C2BA: 206D 1B8A                movea.l ($1b8a,A5), A0
01C2BE: 4CA8 0003 0006           movem.w ($6,A0), D0-D1
01C2C4: 906A 0006                sub.w   ($6,A2), D0
01C2C8: 926A 0008                sub.w   ($8,A2), D1
01C2CC: 4EB8 4EA8                jsr     $4ea8.w
01C2D0: 0C41 0180                cmpi.w  #$180, D1
01C2D4: 6E10                     bgt     $1c2e6
01C2D6: 357C 0006 00E2           move.w  #$6, ($e2,A2)
01C2DC: 257C 0001 C2E6 00DE      move.l  #$1c2e6, ($de,A2)
01C2E4: 4E75                     rts
01C2E6: 082D 0007 3B48           btst    #$7, ($3b48,A5)
01C2EC: 6608                     bne     $1c2f6
01C2EE: 4CAD 0003 3B4E           movem.w ($3b4e,A5), D0-D1
01C2F4: 600A                     bra     $1c300
01C2F6: 4CB5 0003 0162 1B8A 0006 movem.w ([$1b8a,A5],$6), D0-D1
01C300: 4EBA 6784                jsr     ($6784,PC) ; ($22a86)
01C304: 906A 0006                sub.w   ($6,A2), D0
01C308: 926A 0008                sub.w   ($8,A2), D1
01C30C: 4EB8 4EA8                jsr     $4ea8.w
01C310: 0C41 0100                cmpi.w  #$100, D1
01C314: 6304                     bls     $1c31a
01C316: 1CBC 0001                move.b  #$1, (A6)
01C31A: 0C41 0020                cmpi.w  #$20, D1
01C31E: 6406                     bcc     $1c326
01C320: 4216                     clr.b   (A6)
01C322: 426A 0004                clr.w   ($4,A2)
01C326: 4A16                     tst.b   (A6)
01C328: 6708                     beq     $1c332
01C32A: 322A 0040                move.w  ($40,A2), D1
01C32E: 4EBA 7118                jsr     ($7118,PC) ; ($23448)
01C332: 102E 0001                move.b  ($1,A6), D0
01C336: 9016                     sub.b   (A6), D0
01C338: 670A                     beq     $1c344
01C33A: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C340: 426A 005A                clr.w   ($5a,A2)
01C344: 1D56 0001                move.b  (A6), ($1,A6)
01C348: 4EBA 374E                jsr     ($374e,PC) ; ($1fa98)
01C34C: 6B18                     bmi     $1c366
01C34E: 082D 0006 F7B5           btst    #$6, (-$84b,A5)
01C354: 6710                     beq     $1c366
01C356: 357C 0014 00E2           move.w  #$14, ($e2,A2)
01C35C: 257C 0001 C366 00DE      move.l  #$1c366, ($de,A2)
01C364: 4E75                     rts
01C366: 257C 0001 BFA8 00DE      move.l  #$1bfa8, ($de,A2)
01C36E: 4E75                     rts
01C370: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C376: 426A 005A                clr.w   ($5a,A2)
01C37A: 0892 0005                bclr    #$5, (A2)
01C37E: 0892 0007                bclr    #$7, (A2)
01C382: 3D6E 0020 0012           move.w  ($20,A6), ($12,A6)
01C388: 4A2E 0037                tst.b   ($37,A6)
01C38C: 671E                     beq     $1c3ac
01C38E: 426E 0012                clr.w   ($12,A6)
01C392: 3B6E 0024 0870           move.w  ($24,A6), ($870,A5)
01C398: 0C2E 0040 0003           cmpi.b  #$40, ($3,A6)
01C39E: 660C                     bne     $1c3ac
01C3A0: 4A2E 0038                tst.b   ($38,A6)
01C3A4: 6606                     bne     $1c3ac
01C3A6: 1D7C 0044 0003           move.b  #$44, ($3,A6)
01C3AC: 302A 00F0                move.w  ($f0,A2), D0
01C3B0: 0600 0080                addi.b  #-$80, D0
01C3B4: 3D40 000A                move.w  D0, ($a,A6)
01C3B8: 422E 0034                clr.b   ($34,A6)
01C3BC: 0C2E 0042 0003           cmpi.b  #$42, ($3,A6)
01C3C2: 6710                     beq     $1c3d4
01C3C4: 6E08                     bgt     $1c3ce
01C3C6: 3D6A 0040 0026           move.w  ($40,A2), ($26,A6)
01C3CC: 6006                     bra     $1c3d4
01C3CE: 3D6A 00FA 0026           move.w  ($fa,A2), ($26,A6)
01C3D4: 4A6E 0012                tst.w   ($12,A6)
01C3D8: 6614                     bne     $1c3ee
01C3DA: 3D6E 0022 0012           move.w  ($22,A6), ($12,A6)
01C3E0: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C3E6: 426A 005A                clr.w   ($5a,A2)
01C3EA: 6000 01AC                bra     $1c598
01C3EE: 046E 0001 0012           subi.w  #$1, ($12,A6)
01C3F4: 4A6D FC48                tst.w   (-$3b8,A5)
01C3F8: 660A                     bne     $1c404
01C3FA: 257C 0002 1930 00E6      move.l  #$21930, ($e6,A2)
01C402: 601A                     bra     $1c41e
01C404: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C40A: 660A                     bne     $1c416
01C40C: 257C 0002 195C 00E6      move.l  #$2195c, ($e6,A2)
01C414: 6008                     bra     $1c41e
01C416: 257C 0002 1988 00E6      move.l  #$21988, ($e6,A2)
01C41E: 4EBA 64C2                jsr     ($64c2,PC) ; ($228e2)
01C422: 0C6D 0002 0090           cmpi.w  #$2, ($90,A5)
01C428: 6610                     bne     $1c43a
01C42A: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C430: 257C 0001 C43A 00DE      move.l  #$1c43a, ($de,A2)
01C438: 4E75                     rts
01C43A: 082D 0004 3B48           btst    #$4, ($3b48,A5)
01C440: 6618                     bne     $1c45a
01C442: 082D 0005 3B48           btst    #$5, ($3b48,A5)
01C448: 6610                     bne     $1c45a
01C44A: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C450: 257C 0001 C45A 00DE      move.l  #$1c45a, ($de,A2)
01C458: 4E75                     rts
01C45A: 4EBA 4F4E                jsr     ($4f4e,PC) ; ($213aa)
01C45E: 6A62                     bpl     $1c4c2
01C460: 4A2E 0037                tst.b   ($37,A6)
01C464: 671C                     beq     $1c482
01C466: 3F3C 006F                move.w  #$6f, -(A7)
01C46A: 4EB8 1886                jsr     $1886.w
01C46E: 548F                     addq.l  #2, A7
01C470: 422E 0032                clr.b   ($32,A6)
01C474: 4EBA 51B8                jsr     ($51b8,PC) ; ($2162e)
01C478: 257C 0001 CBD0 00DE      move.l  #$1cbd0, ($de,A2)
01C480: 4E75                     rts
01C482: 4A2E 0033                tst.b   ($33,A6)
01C486: 662E                     bne     $1c4b6
01C488: 102D E860                move.b  (-$17a0,A5), D0
01C48C: 0240 000F                andi.w  #$f, D0
01C490: 0640 0018                addi.w  #$18, D0
01C494: B06D 3B86                cmp.w   ($3b86,A5), D0
01C498: 6C1C                     bge     $1c4b6
01C49A: 3F3C 006F                move.w  #$6f, -(A7)
01C49E: 4EB8 1886                jsr     $1886.w
01C4A2: 548F                     addq.l  #2, A7
01C4A4: 422E 0032                clr.b   ($32,A6)
01C4A8: 4EBA 5184                jsr     ($5184,PC) ; ($2162e)
01C4AC: 257C 0001 CBD0 00DE      move.l  #$1cbd0, ($de,A2)
01C4B4: 4E75                     rts
01C4B6: 4EB9 0002 B22A           jsr     $2b22a.l
01C4BC: 1B7C 00FF 015D           move.b  #$ff, ($15d,A5)
01C4C2: 4A2E 0035                tst.b   ($35,A6)
01C4C6: 6710                     beq     $1c4d8
01C4C8: 357C 0007 00E2           move.w  #$7, ($e2,A2)
01C4CE: 257C 0001 C4D8 00DE      move.l  #$1c4d8, ($de,A2)
01C4D6: 4E75                     rts
01C4D8: 082D 0004 3B48           btst    #$4, ($3b48,A5)
01C4DE: 6600 00A2                bne     $1c582
01C4E2: 082D 0005 3B48           btst    #$5, ($3b48,A5)
01C4E8: 6600 0098                bne     $1c582
01C4EC: 082A 0006 0001           btst    #$6, ($1,A2)
01C4F2: 677E                     beq     $1c572
01C4F4: 4A6D 0090                tst.w   ($90,A5)
01C4F8: 6754                     beq     $1c54e
01C4FA: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C500: 426A 005A                clr.w   ($5a,A2)
01C504: 4A6D FC48                tst.w   (-$3b8,A5)
01C508: 660A                     bne     $1c514
01C50A: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01C512: 601A                     bra     $1c52e
01C514: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C51A: 660A                     bne     $1c526
01C51C: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01C524: 6008                     bra     $1c52e
01C526: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C52E: 4EBA 63B2                jsr     ($63b2,PC) ; ($228e2)
01C532: 08AA 0006 0001           bclr    #$6, ($1,A2)
01C538: 08AD 0007 3B48           bclr    #$7, ($3b48,A5)
01C53E: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C544: 257C 0001 C54E 00DE      move.l  #$1c54e, ($de,A2)
01C54C: 4E75                     rts
01C54E: 3F3C 006E                move.w  #$6e, -(A7)
01C552: 4EB8 1886                jsr     $1886.w
01C556: 548F                     addq.l  #2, A7
01C558: 426E 0024                clr.w   ($24,A6)
01C55C: 3F3C 001F                move.w  #$1f, -(A7)
01C560: 4EB8 09E4                jsr     $9e4.w
01C564: 544F                     addq.w  #2, A7
01C566: 303C 0005                move.w  #$5, D0
01C56A: 4EB8 5514                jsr     $5514.w
01C56E: 6000 03F4                bra     $1c964
01C572: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C578: 257C 0001 C582 00DE      move.l  #$1c582, ($de,A2)
01C580: 4E75                     rts
01C582: 302A 005E                move.w  ($5e,A2), D0
01C586: 322E 0026                move.w  ($26,A6), D1
01C58A: 4EBA 6EBC                jsr     ($6ebc,PC) ; ($23448)
01C58E: 257C 0001 C3D4 00DE      move.l  #$1c3d4, ($de,A2)
01C596: 4E75                     rts
01C598: 102E 0003                move.b  ($3,A6), D0
01C59C: 4A6E 0012                tst.w   ($12,A6)
01C5A0: 660E                     bne     $1c5b0
01C5A2: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C5A8: 426A 005A                clr.w   ($5a,A2)
01C5AC: 6000 0166                bra     $1c714
01C5B0: 046E 0001 0012           subi.w  #$1, ($12,A6)
01C5B6: 4A6D FC48                tst.w   (-$3b8,A5)
01C5BA: 660A                     bne     $1c5c6
01C5BC: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01C5C4: 601A                     bra     $1c5e0
01C5C6: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C5CC: 660A                     bne     $1c5d8
01C5CE: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01C5D6: 6008                     bra     $1c5e0
01C5D8: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C5E0: 4EBA 4DC8                jsr     ($4dc8,PC) ; ($213aa)
01C5E4: 6A56                     bpl     $1c63c
01C5E6: 4A2E 0037                tst.b   ($37,A6)
01C5EA: 6716                     beq     $1c602
01C5EC: 3F3C 006F                move.w  #$6f, -(A7)
01C5F0: 4EB8 1886                jsr     $1886.w
01C5F4: 548F                     addq.l  #2, A7
01C5F6: 422E 0032                clr.b   ($32,A6)
01C5FA: 4EBA 5032                jsr     ($5032,PC) ; ($2162e)
01C5FE: 6000 05D0                bra     $1cbd0
01C602: 4A2E 0033                tst.b   ($33,A6)
01C606: 6628                     bne     $1c630
01C608: 102D E860                move.b  (-$17a0,A5), D0
01C60C: 0240 000F                andi.w  #$f, D0
01C610: 0640 0018                addi.w  #$18, D0
01C614: B06D 3B86                cmp.w   ($3b86,A5), D0
01C618: 6C16                     bge     $1c630
01C61A: 3F3C 006F                move.w  #$6f, -(A7)
01C61E: 4EB8 1886                jsr     $1886.w
01C622: 548F                     addq.l  #2, A7
01C624: 422E 0032                clr.b   ($32,A6)
01C628: 4EBA 5004                jsr     ($5004,PC) ; ($2162e)
01C62C: 6000 05A2                bra     $1cbd0
01C630: 4EB9 0002 B22A           jsr     $2b22a.l
01C636: 1B7C 00FF 015D           move.b  #$ff, ($15d,A5)
01C63C: 4A2E 0035                tst.b   ($35,A6)
01C640: 6710                     beq     $1c652
01C642: 357C 0007 00E2           move.w  #$7, ($e2,A2)
01C648: 257C 0001 C652 00DE      move.l  #$1c652, ($de,A2)
01C650: 4E75                     rts
01C652: 082D 0004 3B48           btst    #$4, ($3b48,A5)
01C658: 6600 00AC                bne     $1c706
01C65C: 082D 0005 3B48           btst    #$5, ($3b48,A5)
01C662: 6600 00A2                bne     $1c706
01C666: 082A 0006 0001           btst    #$6, ($1,A2)
01C66C: 6700 0084                beq     $1c6f2
01C670: 4A6D 0090                tst.w   ($90,A5)
01C674: 6758                     beq     $1c6ce
01C676: 4EBA 626A                jsr     ($626a,PC) ; ($228e2)
01C67A: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C680: 426A 005A                clr.w   ($5a,A2)
01C684: 4A6D FC48                tst.w   (-$3b8,A5)
01C688: 660A                     bne     $1c694
01C68A: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01C692: 601A                     bra     $1c6ae
01C694: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C69A: 660A                     bne     $1c6a6
01C69C: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01C6A4: 6008                     bra     $1c6ae
01C6A6: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C6AE: 4EBA 6232                jsr     ($6232,PC) ; ($228e2)
01C6B2: 08AA 0006 0001           bclr    #$6, ($1,A2)
01C6B8: 08AD 0007 3B48           bclr    #$7, ($3b48,A5)
01C6BE: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C6C4: 257C 0001 C6CE 00DE      move.l  #$1c6ce, ($de,A2)
01C6CC: 4E75                     rts
01C6CE: 3F3C 006E                move.w  #$6e, -(A7)
01C6D2: 4EB8 1886                jsr     $1886.w
01C6D6: 548F                     addq.l  #2, A7
01C6D8: 426E 0024                clr.w   ($24,A6)
01C6DC: 3F3C 001F                move.w  #$1f, -(A7)
01C6E0: 4EB8 09E4                jsr     $9e4.w
01C6E4: 544F                     addq.w  #2, A7
01C6E6: 303C 0005                move.w  #$5, D0
01C6EA: 4EB8 5514                jsr     $5514.w
01C6EE: 6000 0274                bra     $1c964
01C6F2: 4EBA 61EE                jsr     ($61ee,PC) ; ($228e2)
01C6F6: 357C 0001 00E2           move.w  #$1, ($e2,A2)
01C6FC: 257C 0001 C706 00DE      move.l  #$1c706, ($de,A2)
01C704: 4E75                     rts
01C706: 4EBA 61DA                jsr     ($61da,PC) ; ($228e2)
01C70A: 257C 0001 C598 00DE      move.l  #$1c598, ($de,A2)
01C712: 4E75                     rts
01C714: 08D2 0007                bset    #$7, (A2)
01C718: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C71E: 426A 005A                clr.w   ($5a,A2)
01C722: 0C2E 0040 0003           cmpi.b  #$40, ($3,A6)
01C728: 6E00 050C                bgt     $1cc36
01C72C: 426E 0026                clr.w   ($26,A6)
01C730: E9ED 0041 3B48           bfextu  ($3b48,A5) {1:1}, D0; (2+)
01C736: E9D2 11C1                bfextu  (A2) {7:1}, D1; (2+)
01C73A: 9240                     sub.w   D0, D1
01C73C: 6604                     bne     $1c742
01C73E: 426E 0024                clr.w   ($24,A6)
01C742: 4A6E 0024                tst.w   ($24,A6)
01C746: 6712                     beq     $1c75a
01C748: 4A2E 0033                tst.b   ($33,A6)
01C74C: 660C                     bne     $1c75a
01C74E: 102D E860                move.b  (-$17a0,A5), D0
01C752: B02A 0047                cmp.b   ($47,A2), D0
01C756: 6200 086E                bhi     $1cfc6
01C75A: 4A6D FC48                tst.w   (-$3b8,A5)
01C75E: 660A                     bne     $1c76a
01C760: 257C 0002 26F2 00F6      move.l  #$226f2, ($f6,A2)
01C768: 601A                     bra     $1c784
01C76A: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C770: 660A                     bne     $1c77c
01C772: 257C 0002 26F2 00F6      move.l  #$226f2, ($f6,A2)
01C77A: 6008                     bra     $1c784
01C77C: 257C 0002 26F2 00F6      move.l  #$226f2, ($f6,A2)
01C784: 4A6D FC48                tst.w   (-$3b8,A5)
01C788: 660A                     bne     $1c794
01C78A: 257C 0002 1F34 00E6      move.l  #$21f34, ($e6,A2)
01C792: 601A                     bra     $1c7ae
01C794: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C79A: 660A                     bne     $1c7a6
01C79C: 257C 0002 1F44 00E6      move.l  #$21f44, ($e6,A2)
01C7A4: 6008                     bra     $1c7ae
01C7A6: 257C 0002 1F44 00E6      move.l  #$21f44, ($e6,A2)
01C7AE: 4A6E 0024                tst.w   ($24,A6)
01C7B2: 6632                     bne     $1c7e6
01C7B4: 426A 000A                clr.w   ($a,A2)
01C7B8: 4A6D FC48                tst.w   (-$3b8,A5)
01C7BC: 660A                     bne     $1c7c8
01C7BE: 257C 0002 18AC 00E6      move.l  #$218ac, ($e6,A2)
01C7C6: 601A                     bra     $1c7e2
01C7C8: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C7CE: 660A                     bne     $1c7da
01C7D0: 257C 0002 18BC 00E6      move.l  #$218bc, ($e6,A2)
01C7D8: 6008                     bra     $1c7e2
01C7DA: 257C 0002 18CC 00E6      move.l  #$218cc, ($e6,A2)
01C7E2: 6000 0030                bra     $1c814
