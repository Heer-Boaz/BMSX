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
01C7E6: 41FA 5FF4                lea     ($5ff4,PC) ; ($227dc), A0
01C7EA: 41E8 000A                lea     ($a,A0), A0
01C7EE: 302E 0012                move.w  ($12,A6), D0
01C7F2: 3570 0200 000A           move.w  (A0,D0.w*2), ($a,A2)
01C7F8: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
01C7FE: 4EB8 4580                jsr     $4580.w
01C802: 4EB8 4716                jsr     $4716.w
01C806: 203C 0000 03D5           move.l  #$3d5, D0
01C80C: 4EB9 0000 3220           jsr     $3220.l
01C812: 6016                     bra     $1c82a
01C814: 4A2E 0035                tst.b   ($35,A6)
01C818: 6710                     beq     $1c82a
01C81A: 357C 0007 00E2           move.w  #$7, ($e2,A2)
01C820: 257C 0001 C82A 00DE      move.l  #$1c82a, ($de,A2)
01C828: 4E75                     rts
01C82A: 082A 0006 0001           btst    #$6, ($1,A2)
01C830: 6704                     beq     $1c836
01C832: 4EBA 61FA                jsr     ($61fa,PC) ; ($22a2e)
01C836: 4EBA 60AA                jsr     ($60aa,PC) ; ($228e2)
01C83A: 4EBA 4B6E                jsr     ($4b6e,PC) ; ($213aa)
01C83E: 6A2E                     bpl     $1c86e
01C840: 4A2E 0037                tst.b   ($37,A6)
01C844: 671C                     beq     $1c862
01C846: 3F3C 006F                move.w  #$6f, -(A7)
01C84A: 4EB8 1886                jsr     $1886.w
01C84E: 548F                     addq.l  #2, A7
01C850: 422E 0032                clr.b   ($32,A6)
01C854: 4EBA 4DD8                jsr     ($4dd8,PC) ; ($2162e)
01C858: 257C 0001 CBD0 00DE      move.l  #$1cbd0, ($de,A2)
01C860: 4E75                     rts
01C862: 4EB9 0002 B22A           jsr     $2b22a.l
01C868: 1B7C 00FF 015D           move.b  #$ff, ($15d,A5)
01C86E: 302A 005E                move.w  ($5e,A2), D0
01C872: 322E 0026                move.w  ($26,A6), D1
01C876: 4EBA 6BD0                jsr     ($6bd0,PC) ; ($23448)
01C87A: 4EB9 0001 6F6E           jsr     $16f6e.l
01C880: 0C6E 0018 0012           cmpi.w  #$18, ($12,A6)
01C886: 6536                     bcs     $1c8be
01C888: 4A2E 0035                tst.b   ($35,A6)
01C88C: 6710                     beq     $1c89e
01C88E: 357C 0007 00E2           move.w  #$7, ($e2,A2)
01C894: 257C 0001 C89E 00DE      move.l  #$1c89e, ($de,A2)
01C89C: 4E75                     rts
01C89E: 082A 0006 0001           btst    #$6, ($1,A2)
01C8A4: 6614                     bne     $1c8ba
01C8A6: 426A 000A                clr.w   ($a,A2)
01C8AA: 357C 000C 00E2           move.w  #$c, ($e2,A2)
01C8B0: 257C 0001 C8BA 00DE      move.l  #$1c8ba, ($de,A2)
01C8B8: 4E75                     rts
01C8BA: 6000 00A8                bra     $1c964
01C8BE: 082A 0006 0001           btst    #$6, ($1,A2)
01C8C4: 6700 0090                beq     $1c956
01C8C8: 0C6D 0005 0090           cmpi.w  #$5, ($90,A5)
01C8CE: 6714                     beq     $1c8e4
01C8D0: 4A6D 0090                tst.w   ($90,A5)
01C8D4: 670E                     beq     $1c8e4
01C8D6: 08AA 0006 0001           bclr    #$6, ($1,A2)
01C8DC: 08AD 0007 3B48           bclr    #$7, ($3b48,A5)
01C8E2: 6072                     bra     $1c956
01C8E4: 4A2E 0034                tst.b   ($34,A6)
01C8E8: 6626                     bne     $1c910
01C8EA: 3F3C 006E                move.w  #$6e, -(A7)
01C8EE: 4EB8 1886                jsr     $1886.w
01C8F2: 548F                     addq.l  #2, A7
01C8F4: 062E 0001 0034           addi.b  #$1, ($34,A6)
01C8FA: 426D 3B6A                clr.w   ($3b6a,A5)
01C8FE: 3F3C 001F                move.w  #$1f, -(A7)
01C902: 4EB8 09E4                jsr     $9e4.w
01C906: 544F                     addq.w  #2, A7
01C908: 303C 0005                move.w  #$5, D0
01C90C: 4EB8 5514                jsr     $5514.w
01C910: 3B6A 0006 3B4E           move.w  ($6,A2), ($3b4e,A5)
01C916: 3B6A 0008 3B50           move.w  ($8,A2), ($3b50,A5)
01C91C: 302A 000A                move.w  ($a,A2), D0
01C920: 0640 0300                addi.w  #$300, D0
01C924: 3B40 3B52                move.w  D0, ($3b52,A5)
01C928: 3B6A 005E 3B68           move.w  ($5e,A2), ($3b68,A5)
01C92E: 302E 000A                move.w  ($a,A6), D0
01C932: 0600 0010                addi.b  #$10, D0
01C936: EA48                     lsr.w   #5, D0
01C938: 3540 00EC                move.w  D0, ($ec,A2)
01C93C: 41FA 1DEE                lea     ($1dee,PC) ; ($1e72c), A0
01C940: 4EBA 3398                jsr     ($3398,PC) ; ($1fcda)
01C944: 4A6E 0024                tst.w   ($24,A6)
01C948: 660C                     bne     $1c956
01C94A: 3F3C 006E                move.w  #$6e, -(A7)
01C94E: 4EB8 1886                jsr     $1886.w
01C952: 548F                     addq.l  #2, A7
01C954: 600E                     bra     $1c964
01C956: 526E 0012                addq.w  #1, ($12,A6)
01C95A: 257C 0001 C7AE 00DE      move.l  #$1c7ae, ($de,A2)
01C962: 4E75                     rts
01C964: 4A2E 0037                tst.b   ($37,A6)
01C968: 6716                     beq     $1c980
01C96A: 3F3C 006F                move.w  #$6f, -(A7)
01C96E: 4EB8 1886                jsr     $1886.w
01C972: 548F                     addq.l  #2, A7
01C974: 422E 0032                clr.b   ($32,A6)
01C978: 4EBA 4CB4                jsr     ($4cb4,PC) ; ($2162e)
01C97C: 6000 0252                bra     $1cbd0
01C980: 0892 0007                bclr    #$7, (A2)
01C984: 4A2E 0033                tst.b   ($33,A6)
01C988: 6600 0144                bne     $1cace
01C98C: 302A 0006                move.w  ($6,A2), D0
01C990: 6A02                     bpl     $1c994
01C992: 4440                     neg.w   D0
01C994: 0640 0100                addi.w  #$100, D0
01C998: 4EBA 626C                jsr     ($626c,PC) ; ($22c06)
01C99C: 6B00 0130                bmi     $1cace
01C9A0: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01C9A6: 426A 005A                clr.w   ($5a,A2)
01C9AA: 4A6D FC48                tst.w   (-$3b8,A5)
01C9AE: 660A                     bne     $1c9ba
01C9B0: 257C 0002 26F0 00F6      move.l  #$226f0, ($f6,A2)
01C9B8: 601A                     bra     $1c9d4
01C9BA: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C9C0: 660A                     bne     $1c9cc
01C9C2: 257C 0002 26F0 00F6      move.l  #$226f0, ($f6,A2)
01C9CA: 6008                     bra     $1c9d4
01C9CC: 257C 0002 26F0 00F6      move.l  #$226f0, ($f6,A2)
01C9D4: 4A6D FC48                tst.w   (-$3b8,A5)
01C9D8: 660A                     bne     $1c9e4
01C9DA: 257C 0002 1F24 00E6      move.l  #$21f24, ($e6,A2)
01C9E2: 601A                     bra     $1c9fe
01C9E4: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01C9EA: 660A                     bne     $1c9f6
01C9EC: 257C 0002 1F2C 00E6      move.l  #$21f2c, ($e6,A2)
01C9F4: 6008                     bra     $1c9fe
01C9F6: 257C 0002 1F2C 00E6      move.l  #$21f2c, ($e6,A2)
01C9FE: 4A6E 0024                tst.w   ($24,A6)
01CA02: 6608                     bne     $1ca0c
01CA04: 3D7C 0014 0012           move.w  #$14, ($12,A6)
01CA0A: 600E                     bra     $1ca1a
01CA0C: 426E 0012                clr.w   ($12,A6)
01CA10: 3F3C 0074                move.w  #$74, -(A7)
01CA14: 4EB8 1886                jsr     $1886.w
01CA18: 548F                     addq.l  #2, A7
01CA1A: 302A 00F0                move.w  ($f0,A2), D0
01CA1E: 0600 0080                addi.b  #-$80, D0
01CA22: 3540 005E                move.w  D0, ($5e,A2)
01CA26: 3D40 000A                move.w  D0, ($a,A6)
01CA2A: 0600 0010                addi.b  #$10, D0
01CA2E: EA48                     lsr.w   #5, D0
01CA30: 3540 00EC                move.w  D0, ($ec,A2)
01CA34: 426D 3B6A                clr.w   ($3b6a,A5)
01CA38: 3B6A 0006 3B4E           move.w  ($6,A2), ($3b4e,A5)
01CA3E: 3B6A 0008 3B50           move.w  ($8,A2), ($3b50,A5)
01CA44: 302A 000A                move.w  ($a,A2), D0
01CA48: 0640 0100                addi.w  #$100, D0
01CA4C: 3B40 3B52                move.w  D0, ($3b52,A5)
01CA50: 302A 00EC                move.w  ($ec,A2), D0
01CA54: 41FA 1CD6                lea     ($1cd6,PC) ; ($1e72c), A0
01CA58: 4EBA 3280                jsr     ($3280,PC) ; ($1fcda)
01CA5C: 4EBA 5FD0                jsr     ($5fd0,PC) ; ($22a2e)
01CA60: 4EBA 5E80                jsr     ($5e80,PC) ; ($228e2)
01CA64: 302A 0006                move.w  ($6,A2), D0
01CA68: 6A02                     bpl     $1ca6c
01CA6A: 4440                     neg.w   D0
01CA6C: 0640 0100                addi.w  #$100, D0
01CA70: 4EBA 6194                jsr     ($6194,PC) ; ($22c06)
01CA74: 6B0C                     bmi     $1ca82
01CA76: 302A 00F0                move.w  ($f0,A2), D0
01CA7A: 323C 0004                move.w  #$4, D1
01CA7E: 4EBA 69C8                jsr     ($69c8,PC) ; ($23448)
01CA82: 4A6E 0012                tst.w   ($12,A6)
01CA86: 6708                     beq     $1ca90
01CA88: 046E 0001 0012           subi.w  #$1, ($12,A6)
01CA8E: 6002                     bra     $1ca92
01CA90: 6018                     bra     $1caaa
01CA92: 303C 0000                move.w  #$0, D0
01CA96: 4CAA 001C 0006           movem.w ($6,A2), D2-D4
01CA9C: 4EB8 52BE                jsr     $52be.w
01CAA0: 257C 0001 CA34 00DE      move.l  #$1ca34, ($de,A2)
01CAA8: 4E75                     rts
01CAAA: 4A2E 0037                tst.b   ($37,A6)
01CAAE: 670A                     beq     $1caba
01CAB0: 257C 0001 CACE 00DE      move.l  #$1cace, ($de,A2)
01CAB8: 4E75                     rts
01CABA: 426A 000A                clr.w   ($a,A2)
01CABE: 257C 0001 E60A 00DE      move.l  #$1e60a, ($de,A2)
01CAC6: 157C 000D 00DE           move.b  #$d, ($de,A2)
01CACC: 4E75                     rts
01CACE: 0892 0007                bclr    #$7, (A2)
01CAD2: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01CAD8: 426A 005A                clr.w   ($5a,A2)
01CADC: 4A6D FC48                tst.w   (-$3b8,A5)
01CAE0: 660A                     bne     $1caec
01CAE2: 257C 0002 2780 00F6      move.l  #$22780, ($f6,A2)
01CAEA: 601A                     bra     $1cb06
01CAEC: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01CAF2: 660A                     bne     $1cafe
01CAF4: 257C 0002 2780 00F6      move.l  #$22780, ($f6,A2)
01CAFC: 6008                     bra     $1cb06
01CAFE: 257C 0002 2780 00F6      move.l  #$22780, ($f6,A2)
01CB06: 4A6D FC48                tst.w   (-$3b8,A5)
01CB0A: 660A                     bne     $1cb16
01CB0C: 257C 0002 19B4 00E6      move.l  #$219b4, ($e6,A2)
01CB14: 601A                     bra     $1cb30
01CB16: 0C6D 0001 FC48           cmpi.w  #$1, (-$3b8,A5)
01CB1C: 660A                     bne     $1cb28
01CB1E: 257C 0002 19E0 00E6      move.l  #$219e0, ($e6,A2)
01CB26: 6008                     bra     $1cb30
01CB28: 257C 0002 1A0C 00E6      move.l  #$21a0c, ($e6,A2)
01CB30: 4A6E 0024                tst.w   ($24,A6)
01CB34: 670A                     beq     $1cb40
01CB36: 3F3C 0074                move.w  #$74, -(A7)
01CB3A: 4EB8 1886                jsr     $1886.w
01CB3E: 548F                     addq.l  #2, A7
01CB40: 3D7C 0014 0012           move.w  #$14, ($12,A6)
01CB46: 0812 0000                btst    #$0, (A2)
01CB4A: 6704                     beq     $1cb50
01CB4C: 7000                     moveq   #$0, D0
01CB4E: 6004                     bra     $1cb54
01CB50: 303C 0080                move.w  #$80, D0
01CB54: 3540 005E                move.w  D0, ($5e,A2)
01CB58: 3D40 000A                move.w  D0, ($a,A6)
01CB5C: 0600 0010                addi.b  #$10, D0
01CB60: EA48                     lsr.w   #5, D0
01CB62: 3540 00EC                move.w  D0, ($ec,A2)
01CB66: 426D 3B6A                clr.w   ($3b6a,A5)
01CB6A: 3B6A 0006 3B4E           move.w  ($6,A2), ($3b4e,A5)
01CB70: 3B6A 0008 3B50           move.w  ($8,A2), ($3b50,A5)
01CB76: 302A 000A                move.w  ($a,A2), D0
01CB7A: 0640 0100                addi.w  #$100, D0
01CB7E: 3B40 3B52                move.w  D0, ($3b52,A5)
01CB82: 302A 00EC                move.w  ($ec,A2), D0
01CB86: 41FA 1BA4                lea     ($1ba4,PC) ; ($1e72c), A0
01CB8A: 4EBA 314E                jsr     ($314e,PC) ; ($1fcda)
01CB8E: 4EBA 5E9E                jsr     ($5e9e,PC) ; ($22a2e)
01CB92: 4EBA 5D4E                jsr     ($5d4e,PC) ; ($228e2)
01CB96: 302A 005E                move.w  ($5e,A2), D0
01CB9A: 323C 0010                move.w  #$10, D1
01CB9E: 4EBA 68A8                jsr     ($68a8,PC) ; ($23448)
01CBA2: 4A6E 0012                tst.w   ($12,A6)
01CBA6: 6708                     beq     $1cbb0
01CBA8: 046E 0001 0012           subi.w  #$1, ($12,A6)
01CBAE: 6002                     bra     $1cbb2
01CBB0: 600A                     bra     $1cbbc
01CBB2: 257C 0001 CB66 00DE      move.l  #$1cb66, ($de,A2)
01CBBA: 4E75                     rts
01CBBC: 426A 000A                clr.w   ($a,A2)
01CBC0: 257C 0001 E60A 00DE      move.l  #$1e60a, ($de,A2)
01CBC8: 157C 000D 00DE           move.b  #$d, ($de,A2)
01CBCE: 4E75                     rts
01CBD0: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01CBD6: 426A 005A                clr.w   ($5a,A2)
01CBDA: 426E 0012                clr.w   ($12,A6)
01CBDE: 4EBA 3C20                jsr     ($3c20,PC) ; ($20800)
01CBE2: 4EBA 4B8C                jsr     ($4b8c,PC) ; ($21770)
01CBE6: 426A 000A                clr.w   ($a,A2)
01CBEA: 0C6E 001E 0012           cmpi.w  #$1e, ($12,A6)
01CBF0: 6C00 01A2                bge     $1cd94
01CBF4: 4EBA 5DA0                jsr     ($5da0,PC) ; ($22996)
01CBF8: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
01CBFE: 4EB8 4580                jsr     $4580.w
01CC02: 4EB8 4716                jsr     $4716.w
01CC06: 203C 0000 03D5           move.l  #$3d5, D0
01CC0C: 4EB9 0000 3220           jsr     $3220.l
01CC12: 302A 005E                move.w  ($5e,A2), D0
01CC16: 323C 0010                move.w  #$10, D1
01CC1A: 4EBA 682C                jsr     ($682c,PC) ; ($23448)
01CC1E: 4EB9 0001 6F6E           jsr     $16f6e.l
01CC24: 4EBA 4C4C                jsr     ($4c4c,PC) ; ($21872)
01CC28: 526E 0012                addq.w  #1, ($12,A6)
01CC2C: 257C 0001 CBEA 00DE      move.l  #$1cbea, ($de,A2)
01CC34: 4E75                     rts
01CC36: 0C6E 1480 0018           cmpi.w  #$1480, ($18,A6)
01CC3C: 6F14                     ble     $1cc52
01CC3E: 4EBA 5CA2                jsr     ($5ca2,PC) ; ($228e2)
01CC42: 357C 000A 00E2           move.w  #$a, ($e2,A2)
01CC48: 257C 0001 CC52 00DE      move.l  #$1cc52, ($de,A2)
01CC50: 4E75                     rts
01CC52: 0C6E 0B80 0018           cmpi.w  #$b80, ($18,A6)
01CC58: 6C14                     bge     $1cc6e
01CC5A: 4EBA 5C86                jsr     ($5c86,PC) ; ($228e2)
01CC5E: 357C 000A 00E2           move.w  #$a, ($e2,A2)
01CC64: 257C 0001 CC6E 00DE      move.l  #$1cc6e, ($de,A2)
01CC6C: 4E75                     rts
01CC6E: E9ED 0041 3B48           bfextu  ($3b48,A5) {1:1}, D0; (2+)
01CC74: E9D2 11C1                bfextu  (A2) {7:1}, D1; (2+)
01CC78: 9240                     sub.w   D0, D1
01CC7A: 6614                     bne     $1cc90
01CC7C: 4EBA 5C64                jsr     ($5c64,PC) ; ($228e2)
01CC80: 357C 000A 00E2           move.w  #$a, ($e2,A2)
01CC86: 257C 0001 CC90 00DE      move.l  #$1cc90, ($de,A2)
01CC8E: 4E75                     rts
01CC90: 0C2E 0042 0003           cmpi.b  #$42, ($3,A6)
01CC96: 6602                     bne     $1cc9a
01CC98: 6006                     bra     $1cca0
01CC9A: 3D6A 00FA 0026           move.w  ($fa,A2), ($26,A6)
01CCA0: 422E 0031                clr.b   ($31,A6)
01CCA4: 4EBA 2D88                jsr     ($2d88,PC) ; ($1fa2e)
01CCA8: 4EBA 5E88                jsr     ($5e88,PC) ; ($22b32)
01CCAC: 6A04                     bpl     $1ccb2
01CCAE: 522E 0031                addq.b  #1, ($31,A6)
01CCB2: 302A 005E                move.w  ($5e,A2), D0
01CCB6: 0600 0010                addi.b  #$10, D0
01CCBA: EA48                     lsr.w   #5, D0
01CCBC: 3540 00EC                move.w  D0, ($ec,A2)
01CCC0: 08D2 0007                bset    #$7, (A2)
01CCC4: 102D E860                move.b  (-$17a0,A5), D0
01CCC8: B02A 00FC                cmp.b   ($fc,A2), D0
01CCCC: 6200 023A                bhi     $1cf08
01CCD0: 4A2E 0031                tst.b   ($31,A6)
01CCD4: 6600 0232                bne     $1cf08
01CCD8: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01CCDE: 426A 005A                clr.w   ($5a,A2)
01CCE2: 4EBA 362E                jsr     ($362e,PC) ; ($20312)
01CCE6: 4A2E 0036                tst.b   ($36,A6)
01CCEA: 671C                     beq     $1cd08
01CCEC: 426A 000A                clr.w   ($a,A2)
01CCF0: 082D 0000 8115           btst    #$0, (-$7eeb,A5)
01CCF6: 670E                     beq     $1cd06
01CCF8: 303C 0000                move.w  #$0, D0
01CCFC: 4CAA 001C 0006           movem.w ($6,A2), D2-D4
01CD02: 4EB8 52BE                jsr     $52be.w
01CD06: 6012                     bra     $1cd1a
01CD08: 41FA 5B0C                lea     ($5b0c,PC) ; ($22816), A0
01CD0C: 41E8 000A                lea     ($a,A0), A0
01CD10: 302E 0012                move.w  ($12,A6), D0
01CD14: 3570 0200 000A           move.w  (A0,D0.w*2), ($a,A2)
01CD1A: 082A 0006 0001           btst    #$6, ($1,A2)
01CD20: 6704                     beq     $1cd26
01CD22: 4EBA 5D38                jsr     ($5d38,PC) ; ($22a5c)
01CD26: 4EBA 5C6E                jsr     ($5c6e,PC) ; ($22996)
01CD2A: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
01CD30: 4EB8 4580                jsr     $4580.w
01CD34: 4EB8 4716                jsr     $4716.w
01CD38: 203C 0000 03D5           move.l  #$3d5, D0
01CD3E: 4EB9 0000 3220           jsr     $3220.l
01CD44: 4EBA 4688                jsr     ($4688,PC) ; ($213ce)
01CD48: 6A0C                     bpl     $1cd56
01CD4A: 4EB9 0002 B22A           jsr     $2b22a.l
01CD50: 1B7C 00FF 015D           move.b  #$ff, ($15d,A5)
01CD56: 4EBA 4B1A                jsr     ($4b1a,PC) ; ($21872)
01CD5A: 302A 005E                move.w  ($5e,A2), D0
01CD5E: 322E 0026                move.w  ($26,A6), D1
01CD62: 4EBA 66E4                jsr     ($66e4,PC) ; ($23448)
01CD66: 4EB9 0001 6F6E           jsr     $16f6e.l
01CD6C: 0C6E 001E 0012           cmpi.w  #$1e, ($12,A6)
01CD72: 6500 0068                bcs     $1cddc
01CD76: 082A 0006 0001           btst    #$6, ($1,A2)
01CD7C: 660E                     bne     $1cd8c
01CD7E: 426A 000A                clr.w   ($a,A2)
01CD82: 257C 0001 CD94 00DE      move.l  #$1cd94, ($de,A2)
01CD8A: 4E75                     rts
01CD8C: 0892 0007                bclr    #$7, (A2)
01CD90: 6000 011E                bra     $1ceb0
01CD94: 08D2 0007                bset    #$7, (A2)
01CD98: 3F3C 006D                move.w  #$6d, -(A7)
01CD9C: 4EB8 1886                jsr     $1886.w
01CDA0: 548F                     addq.l  #2, A7
01CDA2: 426A 000A                clr.w   ($a,A2)
01CDA6: 357C FFFF 0058           move.w  #$ffff, ($58,A2)
01CDAC: 426A 005A                clr.w   ($5a,A2)
01CDB0: 4EBA 4116                jsr     ($4116,PC) ; ($20ec8)
01CDB4: 426A 0004                clr.w   ($4,A2)
01CDB8: 4EBA 5BDC                jsr     ($5bdc,PC) ; ($22996)
01CDBC: 6B0A                     bmi     $1cdc8
01CDBE: 257C 0001 CDB4 00DE      move.l  #$1cdb4, ($de,A2)
01CDC6: 4E75                     rts
01CDC8: 0892 0007                bclr    #$7, (A2)
01CDCC: 357C 0009 00E2           move.w  #$9, ($e2,A2)
01CDD2: 257C 0001 CDDC 00DE      move.l  #$1cddc, ($de,A2)
01CDDA: 4E75                     rts
01CDDC: 082A 0006 0001           btst    #$6, ($1,A2)
01CDE2: 6700 008E                beq     $1ce72
01CDE6: 0C6D 0005 0090           cmpi.w  #$5, ($90,A5)
01CDEC: 6714                     beq     $1ce02
01CDEE: 4A6D 0090                tst.w   ($90,A5)
01CDF2: 670E                     beq     $1ce02
01CDF4: 08AA 0006 0001           bclr    #$6, ($1,A2)
01CDFA: 08AD 0007 3B48           bclr    #$7, ($3b48,A5)
01CE00: 6070                     bra     $1ce72
01CE02: 4A2E 0034                tst.b   ($34,A6)
01CE06: 6630                     bne     $1ce38
01CE08: 3F3C 006E                move.w  #$6e, -(A7)
01CE0C: 4EB8 1886                jsr     $1886.w
01CE10: 548F                     addq.l  #2, A7
01CE12: 3F3C 0089                move.w  #$89, -(A7)
01CE16: 4EB8 1886                jsr     $1886.w
01CE1A: 548F                     addq.l  #2, A7
01CE1C: 062E 0001 0034           addi.b  #$1, ($34,A6)
01CE22: 426D 3B6A                clr.w   ($3b6a,A5)
01CE26: 3F3C 001F                move.w  #$1f, -(A7)
01CE2A: 4EB8 09E4                jsr     $9e4.w
01CE2E: 544F                     addq.w  #2, A7
01CE30: 303C 0005                move.w  #$5, D0
01CE34: 4EB8 5514                jsr     $5514.w
01CE38: 41FA 0056                lea     ($56,PC) ; ($1ce90), A0
01CE3C: 4EBA 2E9C                jsr     ($2e9c,PC) ; ($1fcda)
01CE40: 302A 000A                move.w  ($a,A2), D0
01CE44: 0640 0080                addi.w  #$80, D0
01CE48: 3B40 3B52                move.w  D0, ($3b52,A5)
01CE4C: 3B6A 005E 3B68           move.w  ($5e,A2), ($3b68,A5)
01CE52: 302E 000A                move.w  ($a,A6), D0
01CE56: 5340                     subq.w  #1, D0
01CE58: 0C40 007D                cmpi.w  #$7d, D0
01CE5C: 6206                     bhi     $1ce64
01CE5E: 526D 3B50                addq.w  #1, ($3b50,A5)
01CE62: 6006                     bra     $1ce6a
01CE64: 046D 0001 3B50           subi.w  #$1, ($3b50,A5)
01CE6A: 4A6E 0024                tst.w   ($24,A6)
01CE6E: 6602                     bne     $1ce72
01CE70: 603E                     bra     $1ceb0
01CE72: 0C6E 001E 0012           cmpi.w  #$1e, ($12,A6)
01CE78: 6C06                     bge     $1ce80
01CE7A: 526E 0012                addq.w  #1, ($12,A6)
01CE7E: 6006                     bra     $1ce86
01CE80: 3D7C 001E 0012           move.w  #$1e, ($12,A6)
01CE86: 257C 0001 CCE6 00DE      move.l  #$1cce6, ($de,A2)
01CE8E: 4E75                     rts
