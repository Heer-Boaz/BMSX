; Ondersteunde keepervoortzettingen per yield
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: coroutine; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00d438, 0x01bf5c, 0x01bf86, 0x01bfa8, 0x01c04c, 0x01c06c, 0x01c07c, 0x01c09a, 0x01c0c2, 0x01c120, 0x01c130, 0x01c1ae, 0x01c1be, 0x01c23a, 0x01c29c, 0x01c2e6, 0x01c366, 0x01c370, 0x01c3d4, 0x01c43a, 0x01c45a, 0x01c4d8, 0x01c54e, 0x01c582, 0x01c598, 0x01c652, 0x01c6ce, 0x01c706, 0x01c714, 0x01c7ae, 0x01c814, 0x01c82a, 0x01c89e, 0x01c8ba, 0x01c956, 0x01c964, 0x01ca34, 0x01cace, 0x01cb66, 0x01cbbc, 0x01cbd0, 0x01cbea, 0x01cc36, 0x01cc52, 0x01cc6e, 0x01cc90, 0x01cce6, 0x01cd94, 0x01cdb4, 0x01cdc8, 0x01cddc, 0x01ce02, 0x01ce38, 0x01ce72, 0x01ceb0, 0x01cecc, 0x01cee4, 0x01cf08, 0x01cf1a, 0x01cfc6, 0x01cfd4, 0x01d018, 0x01d02a, 0x01d032, 0x01d04c, 0x01d050, 0x01de34, 0x01de46, 0x01deaa, 0x01deda, 0x01df32, 0x01df4a, 0x01df94, 0x01dfcc, 0x01dfe4, 0x01e18e, 0x01e1a0, 0x01e234, 0x01e266, 0x01e296, 0x01e2d0, 0x01e312, 0x01e364, 0x01e384, 0x01e3f6, 0x01e40c, 0x01e42a, 0x01e48c, 0x01e4a8, 0x01e4c0, 0x01e516, 0x01e520, 0x01e5ac, 0x01e5f6, 0x01e600, 0x01e60a, 0x01e66c, 0x01e674, 0x01e74c, 0x01e760, 0x01e7e0, 0x01e7ea, 0x01e86a, 0x01e878, 0x01e93c, 0x01e9e8, 0x01ea2a, 0x01eab0, 0x01eac2, 0x01eb16, 0x01eb5c, 0x01ec00, 0x01ec0e, 0x022b32, 0x022c06
; Alle expliciet ondersteunde ingangen en gedeelde staarten staan in de kaart; overige reactiegrenzen blijven extern. Dit overkoepelende record verwijst primair naar de vrijgavesuite; aanvullende scopes hebben hun eigen bewijsrecord. De lofted-caller heeft aanvullend bewijs in keeper/lofted-caller-validation.json. Caller-/afweer-/opstaan-/state9 heeft het gekoppelde record keeper_deflect.powergoal_keeper_continue en keeper-deflect/validation.json. Duikvangst/afweer1cc36, opstaan met bal en dragend teruglopen1cace hebben keeper_reaction.powergoal_keeper_continue en keeper-reaction/validation.json. Sprongafweer1cfc6, selector21514 en beide eindtakken hebben keeper_jump.powergoal_keeper_continue en keeper-jump/validation.json. Hoge-balbenadering1e364, normale claim,29 opvangtekeningen en echte RTS1e5fe naar de volgende held-dispatch hebben keeper_approach.powergoal_keeper_continue en keeper-approach/validation.json. De offsettabel1ce90..1ceb0 is DATA. De aangrenzende opcode-read op2285c bij duikteller30 staat in de keeper-reactionkaart afzonderlijk beschreven. Een losse resume op1dff4 wordt niet aangeboden: de interne staart gebruikt levendeD0 uit de voorafgaande geometriecall.
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00d438
00D438: 082D0004F7B5             btst    #$4, (-$84b,A5)
00D43E: 670A                     beq     $d44a
00D440: 3F3C00A8                 move.w  #$a8, -(A7)
00D444: 4EB81886                 jsr     $1886.w
00D448: 548F                     addq.l  #2, A7
00D44A: 4E75                     rts

; Code interval begins at 0x01bf5c
01BF5C: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01BF62: 426A005A                 clr.w   ($5a,A2)
01BF66: 08EA00050001             bset    #$5, ($1,A2)
01BF6C: 3D7C1200002C             move.w  #$1200, ($2c,A6)
01BF72: 426A0004                 clr.w   ($4,A2)
01BF76: 357C000100E2             move.w  #$1, ($e2,A2)
01BF7C: 257C0001BF8600DE         move.l  #$1bf86, ($de,A2)
01BF84: 4E75                     rts
01BF86: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01BF8C: 426A005A                 clr.w   ($5a,A2)
01BF90: 08920007                 bclr    #$7, (A2)
01BF94: 4EBA3B30                 jsr     ($3b30,PC) ; ($1fac6)
01BF98: 4A6D0090                 tst.w   ($90,A5)
01BF9C: 6604                     bne     $1bfa2
01BF9E: 426E002E                 clr.w   ($2e,A6)
01BFA2: 4216                     clr.b   (A6)
01BFA4: 08920005                 bclr    #$5, (A2)
01BFA8: 4A16                     tst.b   (A6)
01BFAA: 672C                     beq     $1bfd8
01BFAC: 4A6DFC48                 tst.w   (-$3b8,A5)
01BFB0: 660A                     bne     $1bfbc
01BFB2: 257C000218DC00E6         move.l  #$218dc, ($e6,A2)
01BFBA: 601A                     bra     $1bfd6
01BFBC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01BFC2: 660A                     bne     $1bfce
01BFC4: 257C000218F800E6         move.l  #$218f8, ($e6,A2)
01BFCC: 6008                     bra     $1bfd6
01BFCE: 257C0002191400E6         move.l  #$21914, ($e6,A2)
01BFD6: 602A                     bra     $1c002
01BFD8: 4A6DFC48                 tst.w   (-$3b8,A5)
01BFDC: 660A                     bne     $1bfe8
01BFDE: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01BFE6: 601A                     bra     $1c002
01BFE8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01BFEE: 660A                     bne     $1bffa
01BFF0: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01BFF8: 6008                     bra     $1c002
01BFFA: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C002: 302A0070                 move.w  ($70,A2), D0
01C006: 06000010                 addi.b  #$10, D0
01C00A: EA48                     lsr.w   #5, D0
01C00C: 354000EC                 move.w  D0, ($ec,A2)
01C010: 4EBA68D0                 jsr     ($68d0,PC) ; ($228e2)
01C014: 4A6D0090                 tst.w   ($90,A5)
01C018: 671A                     beq     $1c034
01C01A: 302DE860                 move.w  (-$17a0,A5), D0
01C01E: 0C6D000F1B9C             cmpi.w  #$f, ($1b9c,A5)
01C024: 6F06                     ble     $1c02c
01C026: 0240001F                 andi.w  #$1f, D0
01C02A: 6004                     bra     $1c030
01C02C: 0240003F                 andi.w  #$3f, D0
01C030: 3D40002E                 move.w  D0, ($2e,A6)
01C034: 0C6D00020090             cmpi.w  #$2, ($90,A5)
01C03A: 6610                     bne     $1c04c
01C03C: 357C000A00E2             move.w  #$a, ($e2,A2)
01C042: 257C0001C04C00DE         move.l  #$1c04c, ($de,A2)
01C04A: 4E75                     rts
01C04C: 082D00003B48             btst    #$0, ($3b48,A5)
01C052: 6728                     beq     $1c07c
01C054: 082D00013B48             btst    #$1, ($3b48,A5)
01C05A: 6710                     beq     $1c06c
01C05C: 357C000300E2             move.w  #$3, ($e2,A2)
01C062: 257C0001C06C00DE         move.l  #$1c06c, ($de,A2)
01C06A: 4E75                     rts
01C06C: 357C000400E2             move.w  #$4, ($e2,A2)
01C072: 257C0001C07C00DE         move.l  #$1c07c, ($de,A2)
01C07A: 4E75                     rts
01C07C: 0C6D00030090             cmpi.w  #$3, ($90,A5)
01C082: 6616                     bne     $1c09a
01C084: 4A2D07A2                 tst.b   ($7a2,A5)
01C088: 6710                     beq     $1c09a
01C08A: 357C000E00E2             move.w  #$e, ($e2,A2)
01C090: 257C0001C09A00DE         move.l  #$1c09a, ($de,A2)
01C098: 4E75                     rts
01C09A: 4EBA530E                 jsr     ($530e,PC) ; ($213aa)
01C09E: 6A0C                     bpl     $1c0ac
01C0A0: 4EB90002B22A             jsr     $2b22a.l
01C0A6: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01C0AC: 4A2E0035                 tst.b   ($35,A6)
01C0B0: 6710                     beq     $1c0c2
01C0B2: 357C000700E2             move.w  #$7, ($e2,A2)
01C0B8: 257C0001C0C200DE         move.l  #$1c0c2, ($de,A2)
01C0C0: 4E75                     rts
01C0C2: E9D221C1                 bfextu  (A2) {7:1}, D2; (2+)
01C0C6: 4A2D3B4E                 tst.b   ($3b4e,A5)
01C0CA: 670E                     beq     $1c0da
01C0CC: 6A06                     bpl     $1c0d4
01C0CE: 0C420001                 cmpi.w  #$1, D2
01C0D2: 6002                     bra     $1c0d6
01C0D4: 4A42                     tst.w   D2
01C0D6: 6600020E                 bne     $1c2e6
01C0DA: 4A6D0090                 tst.w   ($90,A5)
01C0DE: 6610                     bne     $1c0f0
01C0E0: 4A6E002E                 tst.w   ($2e,A6)
01C0E4: 670A                     beq     $1c0f0
01C0E6: 046E0001002E             subi.w  #$1, ($2e,A6)
01C0EC: 600001F8                 bra     $1c2e6
01C0F0: 082D00043B48             btst    #$4, ($3b48,A5)
01C0F6: 6738                     beq     $1c130
01C0F8: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C0FE: 4EBA6B06                 jsr     ($6b06,PC) ; ($22c06)
01C102: 6B2C                     bmi     $1c130
01C104: 4EBA6DE4                 jsr     ($6de4,PC) ; ($22eea)
01C108: 0C2E00480003             cmpi.b  #$48, ($3,A6)
01C10E: 6610                     bne     $1c120
01C110: 357C000A00E2             move.w  #$a, ($e2,A2)
01C116: 257C0001C12000DE         move.l  #$1c120, ($de,A2)
01C11E: 4E75                     rts
01C120: 357C000200E2             move.w  #$2, ($e2,A2)
01C126: 257C0001C13000DE         move.l  #$1c130, ($de,A2)
01C12E: 4E75                     rts
01C130: 082D00053B48             btst    #$5, ($3b48,A5)
01C136: 67000086                 beq     $1c1be
01C13A: 4EBA6AE0                 jsr     ($6ae0,PC) ; ($22c1c)
01C13E: 48AE00030006             movem.w D0-D1, ($6,A6)
01C144: 0C2E00FF0003             cmpi.b  #-$1, ($3,A6)
01C14A: 6610                     bne     $1c15c
01C14C: 357C000C00E2             move.w  #$c, ($e2,A2)
01C152: 257C0001C15C00DE         move.l  #$1c15c, ($de,A2)
01C15A: 4E75                     rts
01C15C: 0C2E00100003             cmpi.b  #$10, ($3,A6)
01C162: 6D14                     blt     $1c178
01C164: 4EBA7068                 jsr     ($7068,PC) ; ($231ce)
01C168: 357C000200E2             move.w  #$2, ($e2,A2)
01C16E: 257C0001C17800DE         move.l  #$1c178, ($de,A2)
01C176: 4E75                     rts
01C178: 906A0006                 sub.w   ($6,A2), D0
01C17C: 926A0008                 sub.w   ($8,A2), D1
01C180: 4EB84EA8                 jsr     $4ea8.w
01C184: 302A0040                 move.w  ($40,A2), D0
01C188: 342E0004                 move.w  ($4,A6), D2
01C18C: 0C2E00020003             cmpi.b  #$2, ($3,A6)
01C192: 6604                     bne     $1c198
01C194: 0442000C                 subi.w  #$c, D2
01C198: C1C2                     muls.w  D2, D0
01C19A: B240                     cmp.w   D0, D1
01C19C: 6310                     bls     $1c1ae
01C19E: 357C000C00E2             move.w  #$c, ($e2,A2)
01C1A4: 257C0001C1AE00DE         move.l  #$1c1ae, ($de,A2)
01C1AC: 4E75                     rts
01C1AE: 357C000D00E2             move.w  #$d, ($e2,A2)
01C1B4: 257C0001C1BE00DE         move.l  #$1c1be, ($de,A2)
01C1BC: 4E75                     rts
01C1BE: 082A00060001             btst    #$6, ($1,A2)
01C1C4: 6774                     beq     $1c23a
01C1C6: 4A6D0090                 tst.w   ($90,A5)
01C1CA: 674C                     beq     $1c218
01C1CC: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C1D2: 426A005A                 clr.w   ($5a,A2)
01C1D6: 4A6DFC48                 tst.w   (-$3b8,A5)
01C1DA: 660A                     bne     $1c1e6
01C1DC: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C1E4: 601A                     bra     $1c200
01C1E6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C1EC: 660A                     bne     $1c1f8
01C1EE: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C1F6: 6008                     bra     $1c200
01C1F8: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C200: 4EBA66E0                 jsr     ($66e0,PC) ; ($228e2)
01C204: 08AA00060001             bclr    #$6, ($1,A2)
01C20A: 08AD00073B48             bclr    #$7, ($3b48,A5)
01C210: 357C000100E2             move.w  #$1, ($e2,A2)
01C216: 6022                     bra     $1c23a
01C218: 3F3C001F                 move.w  #$1f, -(A7)
01C21C: 4EB809E4                 jsr     $9e4.w
01C220: 544F                     addq.w  #2, A7
01C222: 303C0005                 move.w  #$5, D0
01C226: 4EB85514                 jsr     $5514.w
01C22A: 257C0001E60000DE         move.l  #$1e600, ($de,A2)
01C232: 157C000D00DE             move.b  #$d, ($de,A2)
01C238: 4E75                     rts
01C23A: 4A6D0090                 tst.w   ($90,A5)
01C23E: 660000A6                 bne     $1c2e6
01C242: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C248: 082D00073B48             btst    #$7, ($3b48,A5)
01C24E: 670A                     beq     $1c25a
01C250: 4EBA698C                 jsr     ($698c,PC) ; ($22bde)
01C254: 6B000090                 bmi     $1c2e6
01C258: 6012                     bra     $1c26c
01C25A: 4A6D3B6A                 tst.w   ($3b6a,A5)
01C25E: 6706                     beq     $1c266
01C260: 4EBA697C                 jsr     ($697c,PC) ; ($22bde)
01C264: 6004                     bra     $1c26a
01C266: 4EBA68CA                 jsr     ($68ca,PC) ; ($22b32)
01C26A: 6B7A                     bmi     $1c2e6
01C26C: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C272: 906A0006                 sub.w   ($6,A2), D0
01C276: 926A0008                 sub.w   ($8,A2), D1
01C27A: 4EB84EA8                 jsr     $4ea8.w
01C27E: 0C410600                 cmpi.w  #$600, D1
01C282: 6E62                     bgt     $1c2e6
01C284: 082D00073B48             btst    #$7, ($3b48,A5)
01C28A: 6610                     bne     $1c29c
01C28C: 357C000500E2             move.w  #$5, ($e2,A2)
01C292: 257C0001C29C00DE         move.l  #$1c29c, ($de,A2)
01C29A: 4E75                     rts
01C29C: 206D1B8A                 movea.l ($1b8a,A5), A0
01C2A0: E9D001C1                 bfextu  (A0) {7:1}, D0; (2+)
01C2A4: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01C2A8: 9240                     sub.w   D0, D1
01C2AA: 673A                     beq     $1c2e6
01C2AC: 0C6D00010122             cmpi.w  #$1, ($122,A5)
01C2B2: 6622                     bne     $1c2d6
01C2B4: 4EBA37E2                 jsr     ($37e2,PC) ; ($1fa98)
01C2B8: 6A1C                     bpl     $1c2d6
01C2BA: 206D1B8A                 movea.l ($1b8a,A5), A0
01C2BE: 4CA800030006             movem.w ($6,A0), D0-D1
01C2C4: 906A0006                 sub.w   ($6,A2), D0
01C2C8: 926A0008                 sub.w   ($8,A2), D1
01C2CC: 4EB84EA8                 jsr     $4ea8.w
01C2D0: 0C410180                 cmpi.w  #$180, D1
01C2D4: 6E10                     bgt     $1c2e6
01C2D6: 357C000600E2             move.w  #$6, ($e2,A2)
01C2DC: 257C0001C2E600DE         move.l  #$1c2e6, ($de,A2)
01C2E4: 4E75                     rts
01C2E6: 082D00073B48             btst    #$7, ($3b48,A5)
01C2EC: 6608                     bne     $1c2f6
01C2EE: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C2F4: 600A                     bra     $1c300
01C2F6: 4CB5000301621B8A0006     movem.w ([$1b8a,A5],$6), D0-D1
01C300: 4EBA6784                 jsr     ($6784,PC) ; ($22a86)
01C304: 906A0006                 sub.w   ($6,A2), D0
01C308: 926A0008                 sub.w   ($8,A2), D1
01C30C: 4EB84EA8                 jsr     $4ea8.w
01C310: 0C410100                 cmpi.w  #$100, D1
01C314: 6304                     bls     $1c31a
01C316: 1CBC0001                 move.b  #$1, (A6)
01C31A: 0C410020                 cmpi.w  #$20, D1
01C31E: 6406                     bcc     $1c326
01C320: 4216                     clr.b   (A6)
01C322: 426A0004                 clr.w   ($4,A2)
01C326: 4A16                     tst.b   (A6)
01C328: 6708                     beq     $1c332
01C32A: 322A0040                 move.w  ($40,A2), D1
01C32E: 4EBA7118                 jsr     ($7118,PC) ; ($23448)
01C332: 102E0001                 move.b  ($1,A6), D0
01C336: 9016                     sub.b   (A6), D0
01C338: 670A                     beq     $1c344
01C33A: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C340: 426A005A                 clr.w   ($5a,A2)
01C344: 1D560001                 move.b  (A6), ($1,A6)
01C348: 4EBA374E                 jsr     ($374e,PC) ; ($1fa98)
01C34C: 6B18                     bmi     $1c366
01C34E: 082D0006F7B5             btst    #$6, (-$84b,A5)
01C354: 6710                     beq     $1c366
01C356: 357C001400E2             move.w  #$14, ($e2,A2)
01C35C: 257C0001C36600DE         move.l  #$1c366, ($de,A2)
01C364: 4E75                     rts
01C366: 257C0001BFA800DE         move.l  #$1bfa8, ($de,A2)
01C36E: 4E75                     rts
01C370: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C376: 426A005A                 clr.w   ($5a,A2)
01C37A: 08920005                 bclr    #$5, (A2)
01C37E: 08920007                 bclr    #$7, (A2)
01C382: 3D6E00200012             move.w  ($20,A6), ($12,A6)
01C388: 4A2E0037                 tst.b   ($37,A6)
01C38C: 671E                     beq     $1c3ac
01C38E: 426E0012                 clr.w   ($12,A6)
01C392: 3B6E00240870             move.w  ($24,A6), ($870,A5)
01C398: 0C2E00400003             cmpi.b  #$40, ($3,A6)
01C39E: 660C                     bne     $1c3ac
01C3A0: 4A2E0038                 tst.b   ($38,A6)
01C3A4: 6606                     bne     $1c3ac
01C3A6: 1D7C00440003             move.b  #$44, ($3,A6)
01C3AC: 302A00F0                 move.w  ($f0,A2), D0
01C3B0: 06000080                 addi.b  #-$80, D0
01C3B4: 3D40000A                 move.w  D0, ($a,A6)
01C3B8: 422E0034                 clr.b   ($34,A6)
01C3BC: 0C2E00420003             cmpi.b  #$42, ($3,A6)
01C3C2: 6710                     beq     $1c3d4
01C3C4: 6E08                     bgt     $1c3ce
01C3C6: 3D6A00400026             move.w  ($40,A2), ($26,A6)
01C3CC: 6006                     bra     $1c3d4
01C3CE: 3D6A00FA0026             move.w  ($fa,A2), ($26,A6)
01C3D4: 4A6E0012                 tst.w   ($12,A6)
01C3D8: 6614                     bne     $1c3ee
01C3DA: 3D6E00220012             move.w  ($22,A6), ($12,A6)
01C3E0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C3E6: 426A005A                 clr.w   ($5a,A2)
01C3EA: 600001AC                 bra     $1c598
01C3EE: 046E00010012             subi.w  #$1, ($12,A6)
01C3F4: 4A6DFC48                 tst.w   (-$3b8,A5)
01C3F8: 660A                     bne     $1c404
01C3FA: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01C402: 601A                     bra     $1c41e
01C404: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C40A: 660A                     bne     $1c416
01C40C: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01C414: 6008                     bra     $1c41e
01C416: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01C41E: 4EBA64C2                 jsr     ($64c2,PC) ; ($228e2)
01C422: 0C6D00020090             cmpi.w  #$2, ($90,A5)
01C428: 6610                     bne     $1c43a
01C42A: 357C000100E2             move.w  #$1, ($e2,A2)
01C430: 257C0001C43A00DE         move.l  #$1c43a, ($de,A2)
01C438: 4E75                     rts
01C43A: 082D00043B48             btst    #$4, ($3b48,A5)
01C440: 6618                     bne     $1c45a
01C442: 082D00053B48             btst    #$5, ($3b48,A5)
01C448: 6610                     bne     $1c45a
01C44A: 357C000100E2             move.w  #$1, ($e2,A2)
01C450: 257C0001C45A00DE         move.l  #$1c45a, ($de,A2)
01C458: 4E75                     rts
01C45A: 4EBA4F4E                 jsr     ($4f4e,PC) ; ($213aa)
01C45E: 6A62                     bpl     $1c4c2
01C460: 4A2E0037                 tst.b   ($37,A6)
01C464: 671C                     beq     $1c482
01C466: 3F3C006F                 move.w  #$6f, -(A7)
01C46A: 4EB81886                 jsr     $1886.w
01C46E: 548F                     addq.l  #2, A7
01C470: 422E0032                 clr.b   ($32,A6)
01C474: 4EBA51B8                 jsr     ($51b8,PC) ; ($2162e)
01C478: 257C0001CBD000DE         move.l  #$1cbd0, ($de,A2)
01C480: 4E75                     rts
01C482: 4A2E0033                 tst.b   ($33,A6)
01C486: 662E                     bne     $1c4b6
01C488: 102DE860                 move.b  (-$17a0,A5), D0
01C48C: 0240000F                 andi.w  #$f, D0
01C490: 06400018                 addi.w  #$18, D0
01C494: B06D3B86                 cmp.w   ($3b86,A5), D0
01C498: 6C1C                     bge     $1c4b6
01C49A: 3F3C006F                 move.w  #$6f, -(A7)
01C49E: 4EB81886                 jsr     $1886.w
01C4A2: 548F                     addq.l  #2, A7
01C4A4: 422E0032                 clr.b   ($32,A6)
01C4A8: 4EBA5184                 jsr     ($5184,PC) ; ($2162e)
01C4AC: 257C0001CBD000DE         move.l  #$1cbd0, ($de,A2)
01C4B4: 4E75                     rts
01C4B6: 4EB90002B22A             jsr     $2b22a.l
01C4BC: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01C4C2: 4A2E0035                 tst.b   ($35,A6)
01C4C6: 6710                     beq     $1c4d8
01C4C8: 357C000700E2             move.w  #$7, ($e2,A2)
01C4CE: 257C0001C4D800DE         move.l  #$1c4d8, ($de,A2)
01C4D6: 4E75                     rts
01C4D8: 082D00043B48             btst    #$4, ($3b48,A5)
01C4DE: 660000A2                 bne     $1c582
01C4E2: 082D00053B48             btst    #$5, ($3b48,A5)
01C4E8: 66000098                 bne     $1c582
01C4EC: 082A00060001             btst    #$6, ($1,A2)
01C4F2: 677E                     beq     $1c572
01C4F4: 4A6D0090                 tst.w   ($90,A5)
01C4F8: 6754                     beq     $1c54e
01C4FA: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C500: 426A005A                 clr.w   ($5a,A2)
01C504: 4A6DFC48                 tst.w   (-$3b8,A5)
01C508: 660A                     bne     $1c514
01C50A: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C512: 601A                     bra     $1c52e
01C514: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C51A: 660A                     bne     $1c526
01C51C: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C524: 6008                     bra     $1c52e
01C526: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C52E: 4EBA63B2                 jsr     ($63b2,PC) ; ($228e2)
01C532: 08AA00060001             bclr    #$6, ($1,A2)
01C538: 08AD00073B48             bclr    #$7, ($3b48,A5)
01C53E: 357C000100E2             move.w  #$1, ($e2,A2)
01C544: 257C0001C54E00DE         move.l  #$1c54e, ($de,A2)
01C54C: 4E75                     rts
01C54E: 3F3C006E                 move.w  #$6e, -(A7)
01C552: 4EB81886                 jsr     $1886.w
01C556: 548F                     addq.l  #2, A7
01C558: 426E0024                 clr.w   ($24,A6)
01C55C: 3F3C001F                 move.w  #$1f, -(A7)
01C560: 4EB809E4                 jsr     $9e4.w
01C564: 544F                     addq.w  #2, A7
01C566: 303C0005                 move.w  #$5, D0
01C56A: 4EB85514                 jsr     $5514.w
01C56E: 600003F4                 bra     $1c964
01C572: 357C000100E2             move.w  #$1, ($e2,A2)
01C578: 257C0001C58200DE         move.l  #$1c582, ($de,A2)
01C580: 4E75                     rts
01C582: 302A005E                 move.w  ($5e,A2), D0
01C586: 322E0026                 move.w  ($26,A6), D1
01C58A: 4EBA6EBC                 jsr     ($6ebc,PC) ; ($23448)
01C58E: 257C0001C3D400DE         move.l  #$1c3d4, ($de,A2)
01C596: 4E75                     rts
01C598: 102E0003                 move.b  ($3,A6), D0
01C59C: 4A6E0012                 tst.w   ($12,A6)
01C5A0: 660E                     bne     $1c5b0
01C5A2: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C5A8: 426A005A                 clr.w   ($5a,A2)
01C5AC: 60000166                 bra     $1c714
01C5B0: 046E00010012             subi.w  #$1, ($12,A6)
01C5B6: 4A6DFC48                 tst.w   (-$3b8,A5)
01C5BA: 660A                     bne     $1c5c6
01C5BC: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C5C4: 601A                     bra     $1c5e0
01C5C6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C5CC: 660A                     bne     $1c5d8
01C5CE: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C5D6: 6008                     bra     $1c5e0
01C5D8: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C5E0: 4EBA4DC8                 jsr     ($4dc8,PC) ; ($213aa)
01C5E4: 6A56                     bpl     $1c63c
01C5E6: 4A2E0037                 tst.b   ($37,A6)
01C5EA: 6716                     beq     $1c602
01C5EC: 3F3C006F                 move.w  #$6f, -(A7)
01C5F0: 4EB81886                 jsr     $1886.w
01C5F4: 548F                     addq.l  #2, A7
01C5F6: 422E0032                 clr.b   ($32,A6)
01C5FA: 4EBA5032                 jsr     ($5032,PC) ; ($2162e)
01C5FE: 600005D0                 bra     $1cbd0
01C602: 4A2E0033                 tst.b   ($33,A6)
01C606: 6628                     bne     $1c630
01C608: 102DE860                 move.b  (-$17a0,A5), D0
01C60C: 0240000F                 andi.w  #$f, D0
01C610: 06400018                 addi.w  #$18, D0
01C614: B06D3B86                 cmp.w   ($3b86,A5), D0
01C618: 6C16                     bge     $1c630
01C61A: 3F3C006F                 move.w  #$6f, -(A7)
01C61E: 4EB81886                 jsr     $1886.w
01C622: 548F                     addq.l  #2, A7
01C624: 422E0032                 clr.b   ($32,A6)
01C628: 4EBA5004                 jsr     ($5004,PC) ; ($2162e)
01C62C: 600005A2                 bra     $1cbd0
01C630: 4EB90002B22A             jsr     $2b22a.l
01C636: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01C63C: 4A2E0035                 tst.b   ($35,A6)
01C640: 6710                     beq     $1c652
01C642: 357C000700E2             move.w  #$7, ($e2,A2)
01C648: 257C0001C65200DE         move.l  #$1c652, ($de,A2)
01C650: 4E75                     rts
01C652: 082D00043B48             btst    #$4, ($3b48,A5)
01C658: 660000AC                 bne     $1c706
01C65C: 082D00053B48             btst    #$5, ($3b48,A5)
01C662: 660000A2                 bne     $1c706
01C666: 082A00060001             btst    #$6, ($1,A2)
01C66C: 67000084                 beq     $1c6f2
01C670: 4A6D0090                 tst.w   ($90,A5)
01C674: 6758                     beq     $1c6ce
01C676: 4EBA626A                 jsr     ($626a,PC) ; ($228e2)
01C67A: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C680: 426A005A                 clr.w   ($5a,A2)
01C684: 4A6DFC48                 tst.w   (-$3b8,A5)
01C688: 660A                     bne     $1c694
01C68A: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C692: 601A                     bra     $1c6ae
01C694: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C69A: 660A                     bne     $1c6a6
01C69C: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C6A4: 6008                     bra     $1c6ae
01C6A6: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C6AE: 4EBA6232                 jsr     ($6232,PC) ; ($228e2)
01C6B2: 08AA00060001             bclr    #$6, ($1,A2)
01C6B8: 08AD00073B48             bclr    #$7, ($3b48,A5)
01C6BE: 357C000100E2             move.w  #$1, ($e2,A2)
01C6C4: 257C0001C6CE00DE         move.l  #$1c6ce, ($de,A2)
01C6CC: 4E75                     rts
01C6CE: 3F3C006E                 move.w  #$6e, -(A7)
01C6D2: 4EB81886                 jsr     $1886.w
01C6D6: 548F                     addq.l  #2, A7
01C6D8: 426E0024                 clr.w   ($24,A6)
01C6DC: 3F3C001F                 move.w  #$1f, -(A7)
01C6E0: 4EB809E4                 jsr     $9e4.w
01C6E4: 544F                     addq.w  #2, A7
01C6E6: 303C0005                 move.w  #$5, D0
01C6EA: 4EB85514                 jsr     $5514.w
01C6EE: 60000274                 bra     $1c964
01C6F2: 4EBA61EE                 jsr     ($61ee,PC) ; ($228e2)
01C6F6: 357C000100E2             move.w  #$1, ($e2,A2)
01C6FC: 257C0001C70600DE         move.l  #$1c706, ($de,A2)
01C704: 4E75                     rts
01C706: 4EBA61DA                 jsr     ($61da,PC) ; ($228e2)
01C70A: 257C0001C59800DE         move.l  #$1c598, ($de,A2)
01C712: 4E75                     rts
01C714: 08D20007                 bset    #$7, (A2)
01C718: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C71E: 426A005A                 clr.w   ($5a,A2)
01C722: 0C2E00400003             cmpi.b  #$40, ($3,A6)
01C728: 6E00050C                 bgt     $1cc36
01C72C: 426E0026                 clr.w   ($26,A6)
01C730: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
01C736: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01C73A: 9240                     sub.w   D0, D1
01C73C: 6604                     bne     $1c742
01C73E: 426E0024                 clr.w   ($24,A6)
01C742: 4A6E0024                 tst.w   ($24,A6)
01C746: 6712                     beq     $1c75a
01C748: 4A2E0033                 tst.b   ($33,A6)
01C74C: 660C                     bne     $1c75a
01C74E: 102DE860                 move.b  (-$17a0,A5), D0
01C752: B02A0047                 cmp.b   ($47,A2), D0
01C756: 6200086E                 bhi     $1cfc6
01C75A: 4A6DFC48                 tst.w   (-$3b8,A5)
01C75E: 660A                     bne     $1c76a
01C760: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C768: 601A                     bra     $1c784
01C76A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C770: 660A                     bne     $1c77c
01C772: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C77A: 6008                     bra     $1c784
01C77C: 257C000226F200F6         move.l  #$226f2, ($f6,A2)
01C784: 4A6DFC48                 tst.w   (-$3b8,A5)
01C788: 660A                     bne     $1c794
01C78A: 257C00021F3400E6         move.l  #$21f34, ($e6,A2)
01C792: 601A                     bra     $1c7ae
01C794: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C79A: 660A                     bne     $1c7a6
01C79C: 257C00021F4400E6         move.l  #$21f44, ($e6,A2)
01C7A4: 6008                     bra     $1c7ae
01C7A6: 257C00021F4400E6         move.l  #$21f44, ($e6,A2)
01C7AE: 4A6E0024                 tst.w   ($24,A6)
01C7B2: 6632                     bne     $1c7e6
01C7B4: 426A000A                 clr.w   ($a,A2)
01C7B8: 4A6DFC48                 tst.w   (-$3b8,A5)
01C7BC: 660A                     bne     $1c7c8
01C7BE: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01C7C6: 601A                     bra     $1c7e2
01C7C8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C7CE: 660A                     bne     $1c7da
01C7D0: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01C7D8: 6008                     bra     $1c7e2
01C7DA: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01C7E2: 60000030                 bra     $1c814

; Code interval begins at 0x01c814
01C814: 4A2E0035                 tst.b   ($35,A6)
01C818: 6710                     beq     $1c82a
01C81A: 357C000700E2             move.w  #$7, ($e2,A2)
01C820: 257C0001C82A00DE         move.l  #$1c82a, ($de,A2)
01C828: 4E75                     rts
01C82A: 082A00060001             btst    #$6, ($1,A2)
01C830: 6704                     beq     $1c836
01C832: 4EBA61FA                 jsr     ($61fa,PC) ; ($22a2e)
01C836: 4EBA60AA                 jsr     ($60aa,PC) ; ($228e2)
01C83A: 4EBA4B6E                 jsr     ($4b6e,PC) ; ($213aa)
01C83E: 6A2E                     bpl     $1c86e
01C840: 4A2E0037                 tst.b   ($37,A6)
01C844: 671C                     beq     $1c862
01C846: 3F3C006F                 move.w  #$6f, -(A7)
01C84A: 4EB81886                 jsr     $1886.w
01C84E: 548F                     addq.l  #2, A7
01C850: 422E0032                 clr.b   ($32,A6)
01C854: 4EBA4DD8                 jsr     ($4dd8,PC) ; ($2162e)
01C858: 257C0001CBD000DE         move.l  #$1cbd0, ($de,A2)
01C860: 4E75                     rts
01C862: 4EB90002B22A             jsr     $2b22a.l
01C868: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01C86E: 302A005E                 move.w  ($5e,A2), D0
01C872: 322E0026                 move.w  ($26,A6), D1
01C876: 4EBA6BD0                 jsr     ($6bd0,PC) ; ($23448)
01C87A: 4EB900016F6E             jsr     $16f6e.l
01C880: 0C6E00180012             cmpi.w  #$18, ($12,A6)
01C886: 6536                     bcs     $1c8be
01C888: 4A2E0035                 tst.b   ($35,A6)
01C88C: 6710                     beq     $1c89e
01C88E: 357C000700E2             move.w  #$7, ($e2,A2)
01C894: 257C0001C89E00DE         move.l  #$1c89e, ($de,A2)
01C89C: 4E75                     rts
01C89E: 082A00060001             btst    #$6, ($1,A2)
01C8A4: 6614                     bne     $1c8ba
01C8A6: 426A000A                 clr.w   ($a,A2)
01C8AA: 357C000C00E2             move.w  #$c, ($e2,A2)
01C8B0: 257C0001C8BA00DE         move.l  #$1c8ba, ($de,A2)
01C8B8: 4E75                     rts
01C8BA: 600000A8                 bra     $1c964
01C8BE: 082A00060001             btst    #$6, ($1,A2)
01C8C4: 67000090                 beq     $1c956
01C8C8: 0C6D00050090             cmpi.w  #$5, ($90,A5)
01C8CE: 6714                     beq     $1c8e4
01C8D0: 4A6D0090                 tst.w   ($90,A5)
01C8D4: 670E                     beq     $1c8e4
01C8D6: 08AA00060001             bclr    #$6, ($1,A2)
01C8DC: 08AD00073B48             bclr    #$7, ($3b48,A5)
01C8E2: 6072                     bra     $1c956
01C8E4: 4A2E0034                 tst.b   ($34,A6)
01C8E8: 6626                     bne     $1c910
01C8EA: 3F3C006E                 move.w  #$6e, -(A7)
01C8EE: 4EB81886                 jsr     $1886.w
01C8F2: 548F                     addq.l  #2, A7
01C8F4: 062E00010034             addi.b  #$1, ($34,A6)
01C8FA: 426D3B6A                 clr.w   ($3b6a,A5)
01C8FE: 3F3C001F                 move.w  #$1f, -(A7)
01C902: 4EB809E4                 jsr     $9e4.w
01C906: 544F                     addq.w  #2, A7
01C908: 303C0005                 move.w  #$5, D0
01C90C: 4EB85514                 jsr     $5514.w
01C910: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01C916: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01C91C: 302A000A                 move.w  ($a,A2), D0
01C920: 06400300                 addi.w  #$300, D0
01C924: 3B403B52                 move.w  D0, ($3b52,A5)
01C928: 3B6A005E3B68             move.w  ($5e,A2), ($3b68,A5)
01C92E: 302E000A                 move.w  ($a,A6), D0
01C932: 06000010                 addi.b  #$10, D0
01C936: EA48                     lsr.w   #5, D0
01C938: 354000EC                 move.w  D0, ($ec,A2)
01C93C: 41FA1DEE                 lea     ($1dee,PC) ; ($1e72c), A0
01C940: 4EBA3398                 jsr     ($3398,PC) ; ($1fcda)
01C944: 4A6E0024                 tst.w   ($24,A6)
01C948: 660C                     bne     $1c956
01C94A: 3F3C006E                 move.w  #$6e, -(A7)
01C94E: 4EB81886                 jsr     $1886.w
01C952: 548F                     addq.l  #2, A7
01C954: 600E                     bra     $1c964
01C956: 526E0012                 addq.w  #1, ($12,A6)
01C95A: 257C0001C7AE00DE         move.l  #$1c7ae, ($de,A2)
01C962: 4E75                     rts
01C964: 4A2E0037                 tst.b   ($37,A6)
01C968: 6716                     beq     $1c980
01C96A: 3F3C006F                 move.w  #$6f, -(A7)
01C96E: 4EB81886                 jsr     $1886.w
01C972: 548F                     addq.l  #2, A7
01C974: 422E0032                 clr.b   ($32,A6)
01C978: 4EBA4CB4                 jsr     ($4cb4,PC) ; ($2162e)
01C97C: 60000252                 bra     $1cbd0
01C980: 08920007                 bclr    #$7, (A2)
01C984: 4A2E0033                 tst.b   ($33,A6)
01C988: 66000144                 bne     $1cace
01C98C: 302A0006                 move.w  ($6,A2), D0
01C990: 6A02                     bpl     $1c994
01C992: 4440                     neg.w   D0
01C994: 06400100                 addi.w  #$100, D0
01C998: 4EBA626C                 jsr     ($626c,PC) ; ($22c06)
01C99C: 6B000130                 bmi     $1cace
01C9A0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01C9A6: 426A005A                 clr.w   ($5a,A2)
01C9AA: 4A6DFC48                 tst.w   (-$3b8,A5)
01C9AE: 660A                     bne     $1c9ba
01C9B0: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9B8: 601A                     bra     $1c9d4
01C9BA: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C9C0: 660A                     bne     $1c9cc
01C9C2: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9CA: 6008                     bra     $1c9d4
01C9CC: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01C9D4: 4A6DFC48                 tst.w   (-$3b8,A5)
01C9D8: 660A                     bne     $1c9e4
01C9DA: 257C00021F2400E6         move.l  #$21f24, ($e6,A2)
01C9E2: 601A                     bra     $1c9fe
01C9E4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01C9EA: 660A                     bne     $1c9f6
01C9EC: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01C9F4: 6008                     bra     $1c9fe
01C9F6: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01C9FE: 4A6E0024                 tst.w   ($24,A6)
01CA02: 6608                     bne     $1ca0c
01CA04: 3D7C00140012             move.w  #$14, ($12,A6)
01CA0A: 600E                     bra     $1ca1a
01CA0C: 426E0012                 clr.w   ($12,A6)
01CA10: 3F3C0074                 move.w  #$74, -(A7)
01CA14: 4EB81886                 jsr     $1886.w
01CA18: 548F                     addq.l  #2, A7
01CA1A: 302A00F0                 move.w  ($f0,A2), D0
01CA1E: 06000080                 addi.b  #-$80, D0
01CA22: 3540005E                 move.w  D0, ($5e,A2)
01CA26: 3D40000A                 move.w  D0, ($a,A6)
01CA2A: 06000010                 addi.b  #$10, D0
01CA2E: EA48                     lsr.w   #5, D0
01CA30: 354000EC                 move.w  D0, ($ec,A2)
01CA34: 426D3B6A                 clr.w   ($3b6a,A5)
01CA38: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01CA3E: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01CA44: 302A000A                 move.w  ($a,A2), D0
01CA48: 06400100                 addi.w  #$100, D0
01CA4C: 3B403B52                 move.w  D0, ($3b52,A5)
01CA50: 302A00EC                 move.w  ($ec,A2), D0
01CA54: 41FA1CD6                 lea     ($1cd6,PC) ; ($1e72c), A0
01CA58: 4EBA3280                 jsr     ($3280,PC) ; ($1fcda)
01CA5C: 4EBA5FD0                 jsr     ($5fd0,PC) ; ($22a2e)
01CA60: 4EBA5E80                 jsr     ($5e80,PC) ; ($228e2)
01CA64: 302A0006                 move.w  ($6,A2), D0
01CA68: 6A02                     bpl     $1ca6c
01CA6A: 4440                     neg.w   D0
01CA6C: 06400100                 addi.w  #$100, D0
01CA70: 4EBA6194                 jsr     ($6194,PC) ; ($22c06)
01CA74: 6B0C                     bmi     $1ca82
01CA76: 302A00F0                 move.w  ($f0,A2), D0
01CA7A: 323C0004                 move.w  #$4, D1
01CA7E: 4EBA69C8                 jsr     ($69c8,PC) ; ($23448)
01CA82: 4A6E0012                 tst.w   ($12,A6)
01CA86: 6708                     beq     $1ca90
01CA88: 046E00010012             subi.w  #$1, ($12,A6)
01CA8E: 6002                     bra     $1ca92
01CA90: 6018                     bra     $1caaa
01CA92: 303C0000                 move.w  #$0, D0
01CA96: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CA9C: 4EB852BE                 jsr     $52be.w
01CAA0: 257C0001CA3400DE         move.l  #$1ca34, ($de,A2)
01CAA8: 4E75                     rts
01CAAA: 4A2E0037                 tst.b   ($37,A6)
01CAAE: 670A                     beq     $1caba
01CAB0: 257C0001CACE00DE         move.l  #$1cace, ($de,A2)
01CAB8: 4E75                     rts
01CABA: 426A000A                 clr.w   ($a,A2)
01CABE: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01CAC6: 157C000D00DE             move.b  #$d, ($de,A2)
01CACC: 4E75                     rts
01CACE: 08920007                 bclr    #$7, (A2)
01CAD2: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CAD8: 426A005A                 clr.w   ($5a,A2)
01CADC: 4A6DFC48                 tst.w   (-$3b8,A5)
01CAE0: 660A                     bne     $1caec
01CAE2: 257C0002278000F6         move.l  #$22780, ($f6,A2)
01CAEA: 601A                     bra     $1cb06
01CAEC: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01CAF2: 660A                     bne     $1cafe
01CAF4: 257C0002278000F6         move.l  #$22780, ($f6,A2)
01CAFC: 6008                     bra     $1cb06
01CAFE: 257C0002278000F6         move.l  #$22780, ($f6,A2)
01CB06: 4A6DFC48                 tst.w   (-$3b8,A5)
01CB0A: 660A                     bne     $1cb16
01CB0C: 257C000219B400E6         move.l  #$219b4, ($e6,A2)
01CB14: 601A                     bra     $1cb30
01CB16: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01CB1C: 660A                     bne     $1cb28
01CB1E: 257C000219E000E6         move.l  #$219e0, ($e6,A2)
01CB26: 6008                     bra     $1cb30
01CB28: 257C00021A0C00E6         move.l  #$21a0c, ($e6,A2)
01CB30: 4A6E0024                 tst.w   ($24,A6)
01CB34: 670A                     beq     $1cb40
01CB36: 3F3C0074                 move.w  #$74, -(A7)
01CB3A: 4EB81886                 jsr     $1886.w
01CB3E: 548F                     addq.l  #2, A7
01CB40: 3D7C00140012             move.w  #$14, ($12,A6)
01CB46: 08120000                 btst    #$0, (A2)
01CB4A: 6704                     beq     $1cb50
01CB4C: 7000                     moveq   #$0, D0
01CB4E: 6004                     bra     $1cb54
01CB50: 303C0080                 move.w  #$80, D0
01CB54: 3540005E                 move.w  D0, ($5e,A2)
01CB58: 3D40000A                 move.w  D0, ($a,A6)
01CB5C: 06000010                 addi.b  #$10, D0
01CB60: EA48                     lsr.w   #5, D0
01CB62: 354000EC                 move.w  D0, ($ec,A2)
01CB66: 426D3B6A                 clr.w   ($3b6a,A5)
01CB6A: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01CB70: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01CB76: 302A000A                 move.w  ($a,A2), D0
01CB7A: 06400100                 addi.w  #$100, D0
01CB7E: 3B403B52                 move.w  D0, ($3b52,A5)
01CB82: 302A00EC                 move.w  ($ec,A2), D0
01CB86: 41FA1BA4                 lea     ($1ba4,PC) ; ($1e72c), A0
01CB8A: 4EBA314E                 jsr     ($314e,PC) ; ($1fcda)
01CB8E: 4EBA5E9E                 jsr     ($5e9e,PC) ; ($22a2e)
01CB92: 4EBA5D4E                 jsr     ($5d4e,PC) ; ($228e2)
01CB96: 302A005E                 move.w  ($5e,A2), D0
01CB9A: 323C0010                 move.w  #$10, D1
01CB9E: 4EBA68A8                 jsr     ($68a8,PC) ; ($23448)
01CBA2: 4A6E0012                 tst.w   ($12,A6)
01CBA6: 6708                     beq     $1cbb0
01CBA8: 046E00010012             subi.w  #$1, ($12,A6)
01CBAE: 6002                     bra     $1cbb2
01CBB0: 600A                     bra     $1cbbc
01CBB2: 257C0001CB6600DE         move.l  #$1cb66, ($de,A2)
01CBBA: 4E75                     rts
01CBBC: 426A000A                 clr.w   ($a,A2)
01CBC0: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01CBC8: 157C000D00DE             move.b  #$d, ($de,A2)
01CBCE: 4E75                     rts
01CBD0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CBD6: 426A005A                 clr.w   ($5a,A2)
01CBDA: 426E0012                 clr.w   ($12,A6)
01CBDE: 4EBA3C20                 jsr     ($3c20,PC) ; ($20800)
01CBE2: 4EBA4B8C                 jsr     ($4b8c,PC) ; ($21770)
01CBE6: 426A000A                 clr.w   ($a,A2)
01CBEA: 0C6E001E0012             cmpi.w  #$1e, ($12,A6)
01CBF0: 6C0001A2                 bge     $1cd94
01CBF4: 4EBA5DA0                 jsr     ($5da0,PC) ; ($22996)
01CBF8: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CBFE: 4EB84580                 jsr     $4580.w
01CC02: 4EB84716                 jsr     $4716.w
01CC06: 203C000003D5             move.l  #$3d5, D0
01CC0C: 4EB900003220             jsr     $3220.l
01CC12: 302A005E                 move.w  ($5e,A2), D0
01CC16: 323C0010                 move.w  #$10, D1
01CC1A: 4EBA682C                 jsr     ($682c,PC) ; ($23448)
01CC1E: 4EB900016F6E             jsr     $16f6e.l
01CC24: 4EBA4C4C                 jsr     ($4c4c,PC) ; ($21872)
01CC28: 526E0012                 addq.w  #1, ($12,A6)
01CC2C: 257C0001CBEA00DE         move.l  #$1cbea, ($de,A2)
01CC34: 4E75                     rts
01CC36: 0C6E14800018             cmpi.w  #$1480, ($18,A6)
01CC3C: 6F14                     ble     $1cc52
01CC3E: 4EBA5CA2                 jsr     ($5ca2,PC) ; ($228e2)
01CC42: 357C000A00E2             move.w  #$a, ($e2,A2)
01CC48: 257C0001CC5200DE         move.l  #$1cc52, ($de,A2)
01CC50: 4E75                     rts
01CC52: 0C6E0B800018             cmpi.w  #$b80, ($18,A6)
01CC58: 6C14                     bge     $1cc6e
01CC5A: 4EBA5C86                 jsr     ($5c86,PC) ; ($228e2)
01CC5E: 357C000A00E2             move.w  #$a, ($e2,A2)
01CC64: 257C0001CC6E00DE         move.l  #$1cc6e, ($de,A2)
01CC6C: 4E75                     rts
01CC6E: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
01CC74: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01CC78: 9240                     sub.w   D0, D1
01CC7A: 6614                     bne     $1cc90
01CC7C: 4EBA5C64                 jsr     ($5c64,PC) ; ($228e2)
01CC80: 357C000A00E2             move.w  #$a, ($e2,A2)
01CC86: 257C0001CC9000DE         move.l  #$1cc90, ($de,A2)
01CC8E: 4E75                     rts
01CC90: 0C2E00420003             cmpi.b  #$42, ($3,A6)
01CC96: 6602                     bne     $1cc9a
01CC98: 6006                     bra     $1cca0
01CC9A: 3D6A00FA0026             move.w  ($fa,A2), ($26,A6)
01CCA0: 422E0031                 clr.b   ($31,A6)
01CCA4: 4EBA2D88                 jsr     ($2d88,PC) ; ($1fa2e)
01CCA8: 4EBA5E88                 jsr     ($5e88,PC) ; ($22b32)
01CCAC: 6A04                     bpl     $1ccb2
01CCAE: 522E0031                 addq.b  #1, ($31,A6)
01CCB2: 302A005E                 move.w  ($5e,A2), D0
01CCB6: 06000010                 addi.b  #$10, D0
01CCBA: EA48                     lsr.w   #5, D0
01CCBC: 354000EC                 move.w  D0, ($ec,A2)
01CCC0: 08D20007                 bset    #$7, (A2)
01CCC4: 102DE860                 move.b  (-$17a0,A5), D0
01CCC8: B02A00FC                 cmp.b   ($fc,A2), D0
01CCCC: 6200023A                 bhi     $1cf08
01CCD0: 4A2E0031                 tst.b   ($31,A6)
01CCD4: 66000232                 bne     $1cf08
01CCD8: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CCDE: 426A005A                 clr.w   ($5a,A2)
01CCE2: 4EBA362E                 jsr     ($362e,PC) ; ($20312)
01CCE6: 4A2E0036                 tst.b   ($36,A6)
01CCEA: 671C                     beq     $1cd08
01CCEC: 426A000A                 clr.w   ($a,A2)
01CCF0: 082D00008115             btst    #$0, (-$7eeb,A5)
01CCF6: 670E                     beq     $1cd06
01CCF8: 303C0000                 move.w  #$0, D0
01CCFC: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CD02: 4EB852BE                 jsr     $52be.w
01CD06: 6012                     bra     $1cd1a
01CD08: 41FA5B0C                 lea     ($5b0c,PC) ; ($22816), A0
01CD0C: 41E8000A                 lea     ($a,A0), A0
01CD10: 302E0012                 move.w  ($12,A6), D0
01CD14: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)
01CD1A: 082A00060001             btst    #$6, ($1,A2)
01CD20: 6704                     beq     $1cd26
01CD22: 4EBA5D38                 jsr     ($5d38,PC) ; ($22a5c)
01CD26: 4EBA5C6E                 jsr     ($5c6e,PC) ; ($22996)
01CD2A: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CD30: 4EB84580                 jsr     $4580.w
01CD34: 4EB84716                 jsr     $4716.w
01CD38: 203C000003D5             move.l  #$3d5, D0
01CD3E: 4EB900003220             jsr     $3220.l
01CD44: 4EBA4688                 jsr     ($4688,PC) ; ($213ce)
01CD48: 6A0C                     bpl     $1cd56
01CD4A: 4EB90002B22A             jsr     $2b22a.l
01CD50: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01CD56: 4EBA4B1A                 jsr     ($4b1a,PC) ; ($21872)
01CD5A: 302A005E                 move.w  ($5e,A2), D0
01CD5E: 322E0026                 move.w  ($26,A6), D1
01CD62: 4EBA66E4                 jsr     ($66e4,PC) ; ($23448)
01CD66: 4EB900016F6E             jsr     $16f6e.l
01CD6C: 0C6E001E0012             cmpi.w  #$1e, ($12,A6)
01CD72: 65000068                 bcs     $1cddc
01CD76: 082A00060001             btst    #$6, ($1,A2)
01CD7C: 660E                     bne     $1cd8c
01CD7E: 426A000A                 clr.w   ($a,A2)
01CD82: 257C0001CD9400DE         move.l  #$1cd94, ($de,A2)
01CD8A: 4E75                     rts
01CD8C: 08920007                 bclr    #$7, (A2)
01CD90: 6000011E                 bra     $1ceb0
01CD94: 08D20007                 bset    #$7, (A2)
01CD98: 3F3C006D                 move.w  #$6d, -(A7)
01CD9C: 4EB81886                 jsr     $1886.w
01CDA0: 548F                     addq.l  #2, A7
01CDA2: 426A000A                 clr.w   ($a,A2)
01CDA6: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CDAC: 426A005A                 clr.w   ($5a,A2)
01CDB0: 4EBA4116                 jsr     ($4116,PC) ; ($20ec8)
01CDB4: 426A0004                 clr.w   ($4,A2)
01CDB8: 4EBA5BDC                 jsr     ($5bdc,PC) ; ($22996)
01CDBC: 6B0A                     bmi     $1cdc8
01CDBE: 257C0001CDB400DE         move.l  #$1cdb4, ($de,A2)
01CDC6: 4E75                     rts
01CDC8: 08920007                 bclr    #$7, (A2)
01CDCC: 357C000900E2             move.w  #$9, ($e2,A2)
01CDD2: 257C0001CDDC00DE         move.l  #$1cddc, ($de,A2)
01CDDA: 4E75                     rts
01CDDC: 082A00060001             btst    #$6, ($1,A2)
01CDE2: 6700008E                 beq     $1ce72
01CDE6: 0C6D00050090             cmpi.w  #$5, ($90,A5)
01CDEC: 6714                     beq     $1ce02
01CDEE: 4A6D0090                 tst.w   ($90,A5)
01CDF2: 670E                     beq     $1ce02
01CDF4: 08AA00060001             bclr    #$6, ($1,A2)
01CDFA: 08AD00073B48             bclr    #$7, ($3b48,A5)
01CE00: 6070                     bra     $1ce72
01CE02: 4A2E0034                 tst.b   ($34,A6)
01CE06: 6630                     bne     $1ce38
01CE08: 3F3C006E                 move.w  #$6e, -(A7)
01CE0C: 4EB81886                 jsr     $1886.w
01CE10: 548F                     addq.l  #2, A7
01CE12: 3F3C0089                 move.w  #$89, -(A7)
01CE16: 4EB81886                 jsr     $1886.w
01CE1A: 548F                     addq.l  #2, A7
01CE1C: 062E00010034             addi.b  #$1, ($34,A6)
01CE22: 426D3B6A                 clr.w   ($3b6a,A5)
01CE26: 3F3C001F                 move.w  #$1f, -(A7)
01CE2A: 4EB809E4                 jsr     $9e4.w
01CE2E: 544F                     addq.w  #2, A7
01CE30: 303C0005                 move.w  #$5, D0
01CE34: 4EB85514                 jsr     $5514.w
01CE38: 41FA0056                 lea     ($56,PC) ; ($1ce90), A0
01CE3C: 4EBA2E9C                 jsr     ($2e9c,PC) ; ($1fcda)
01CE40: 302A000A                 move.w  ($a,A2), D0
01CE44: 06400080                 addi.w  #$80, D0
01CE48: 3B403B52                 move.w  D0, ($3b52,A5)
01CE4C: 3B6A005E3B68             move.w  ($5e,A2), ($3b68,A5)
01CE52: 302E000A                 move.w  ($a,A6), D0
01CE56: 5340                     subq.w  #1, D0
01CE58: 0C40007D                 cmpi.w  #$7d, D0
01CE5C: 6206                     bhi     $1ce64
01CE5E: 526D3B50                 addq.w  #1, ($3b50,A5)
01CE62: 6006                     bra     $1ce6a
01CE64: 046D00013B50             subi.w  #$1, ($3b50,A5)
01CE6A: 4A6E0024                 tst.w   ($24,A6)
01CE6E: 6602                     bne     $1ce72
01CE70: 603E                     bra     $1ceb0
01CE72: 0C6E001E0012             cmpi.w  #$1e, ($12,A6)
01CE78: 6C06                     bge     $1ce80
01CE7A: 526E0012                 addq.w  #1, ($12,A6)
01CE7E: 6006                     bra     $1ce86
01CE80: 3D7C001E0012             move.w  #$1e, ($12,A6)
01CE86: 257C0001CCE600DE         move.l  #$1cce6, ($de,A2)
01CE8E: 4E75                     rts

; Code interval begins at 0x01ceb0
01CEB0: 3F3C006D                 move.w  #$6d, -(A7)
01CEB4: 4EB81886                 jsr     $1886.w
01CEB8: 548F                     addq.l  #2, A7
01CEBA: 426A000A                 clr.w   ($a,A2)
01CEBE: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CEC4: 426A005A                 clr.w   ($5a,A2)
01CEC8: 4EBA3E62                 jsr     ($3e62,PC) ; ($20d2c)
01CECC: 426A0004                 clr.w   ($4,A2)
01CED0: 4EBA5B8A                 jsr     ($5b8a,PC) ; ($22a5c)
01CED4: 4EBA5AC0                 jsr     ($5ac0,PC) ; ($22996)
01CED8: 6B0A                     bmi     $1cee4
01CEDA: 257C0001CECC00DE         move.l  #$1cecc, ($de,A2)
01CEE2: 4E75                     rts
01CEE4: 302A0006                 move.w  ($6,A2), D0
01CEE8: 6A02                     bpl     $1ceec
01CEEA: 4440                     neg.w   D0
01CEEC: 06400100                 addi.w  #$100, D0
01CEF0: 4EBA5D14                 jsr     ($5d14,PC) ; ($22c06)
01CEF4: 6B00FBD8                 bmi     $1cace
01CEF8: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01CF00: 157C000D00DE             move.b  #$d, ($de,A2)
01CF06: 4E75                     rts
01CF08: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CF0E: 426A005A                 clr.w   ($5a,A2)
01CF12: 4EBA38EC                 jsr     ($38ec,PC) ; ($20800)
01CF16: 422E0032                 clr.b   ($32,A6)
01CF1A: 4A2E0036                 tst.b   ($36,A6)
01CF1E: 671C                     beq     $1cf3c
01CF20: 426A000A                 clr.w   ($a,A2)
01CF24: 082D00008115             btst    #$0, (-$7eeb,A5)
01CF2A: 670E                     beq     $1cf3a
01CF2C: 303C0000                 move.w  #$0, D0
01CF30: 4CAA001C0006             movem.w ($6,A2), D2-D4
01CF36: 4EB852BE                 jsr     $52be.w
01CF3A: 6012                     bra     $1cf4e
01CF3C: 41FA58D8                 lea     ($58d8,PC) ; ($22816), A0
01CF40: 41E8000A                 lea     ($a,A0), A0
01CF44: 302E0012                 move.w  ($12,A6), D0
01CF48: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)
01CF4E: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CF54: 4EB84580                 jsr     $4580.w
01CF58: 4EB84716                 jsr     $4716.w
01CF5C: 203C000003D5             move.l  #$3d5, D0
01CF62: 4EB900003220             jsr     $3220.l
01CF68: 4EBA4464                 jsr     ($4464,PC) ; ($213ce)
01CF6C: 6A12                     bpl     $1cf80
01CF6E: 3F3C006F                 move.w  #$6f, -(A7)
01CF72: 4EB81886                 jsr     $1886.w
01CF76: 548F                     addq.l  #2, A7
01CF78: 4EBA47F6                 jsr     ($47f6,PC) ; ($21770)
01CF7C: 4EBA46B0                 jsr     ($46b0,PC) ; ($2162e)
01CF80: 4EBA48F0                 jsr     ($48f0,PC) ; ($21872)
01CF84: 302A005E                 move.w  ($5e,A2), D0
01CF88: 322E0026                 move.w  ($26,A6), D1
01CF8C: 4EBA64BA                 jsr     ($64ba,PC) ; ($23448)
01CF90: 4EB900016F6E             jsr     $16f6e.l
01CF96: 0C6E001E0012             cmpi.w  #$1e, ($12,A6)
01CF9C: 65000006                 bcs     $1cfa4
01CFA0: 6000FDF2                 bra     $1cd94
01CFA4: 4EBA59F0                 jsr     ($59f0,PC) ; ($22996)
01CFA8: 0C6E001E0012             cmpi.w  #$1e, ($12,A6)
01CFAE: 6C06                     bge     $1cfb6
01CFB0: 526E0012                 addq.w  #1, ($12,A6)
01CFB4: 6006                     bra     $1cfbc
01CFB6: 3D7C001E0012             move.w  #$1e, ($12,A6)
01CFBC: 257C0001CF1A00DE         move.l  #$1cf1a, ($de,A2)
01CFC4: 4E75                     rts
01CFC6: 4EBA454C                 jsr     ($454c,PC) ; ($21514)
01CFCA: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01CFD0: 426A005A                 clr.w   ($5a,A2)
01CFD4: 41FA5806                 lea     ($5806,PC) ; ($227dc), A0
01CFD8: 41E8000A                 lea     ($a,A0), A0
01CFDC: 302E0012                 move.w  ($12,A6), D0
01CFE0: 35700200000A             move.w  (A0,D0.w*2), ($a,A2)
01CFE6: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CFEC: 4EB84580                 jsr     $4580.w
01CFF0: 4EB84716                 jsr     $4716.w
01CFF4: 203C000003D5             move.l  #$3d5, D0
01CFFA: 4EB900003220             jsr     $3220.l
01D000: 4EBA43A8                 jsr     ($43a8,PC) ; ($213aa)
01D004: 6A12                     bpl     $1d018
01D006: 3F3C006F                 move.w  #$6f, -(A7)
01D00A: 4EB81886                 jsr     $1886.w
01D00E: 548F                     addq.l  #2, A7
01D010: 4EBA475E                 jsr     ($475e,PC) ; ($21770)
01D014: 4EBA4618                 jsr     ($4618,PC) ; ($2162e)
01D018: 302A005E                 move.w  ($5e,A2), D0
01D01C: 322E0026                 move.w  ($26,A6), D1
01D020: 4EBA6426                 jsr     ($6426,PC) ; ($23448)
01D024: 4EB900016F6E             jsr     $16f6e.l
01D02A: 0C6E00180012             cmpi.w  #$18, ($12,A6)
01D030: 651E                     bcs     $1d050
01D032: 426A000A                 clr.w   ($a,A2)
01D036: 4A6D0090                 tst.w   ($90,A5)
01D03A: 6710                     beq     $1d04c
01D03C: 357C000100E2             move.w  #$1, ($e2,A2)
01D042: 257C0001D04C00DE         move.l  #$1d04c, ($de,A2)
01D04A: 4E75                     rts
01D04C: 6000FD46                 bra     $1cd94
01D050: 4EBA5890                 jsr     ($5890,PC) ; ($228e2)
01D054: 526E0012                 addq.w  #1, ($12,A6)
01D058: 257C0001CFD400DE         move.l  #$1cfd4, ($de,A2)
01D060: 4E75                     rts

; Code interval begins at 0x01de34
01DE34: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01DE3A: 426A005A                 clr.w   ($5a,A2)
01DE3E: 08920005                 bclr    #$5, (A2)
01DE42: 08920007                 bclr    #$7, (A2)
01DE46: 4A6DFC48                 tst.w   (-$3b8,A5)
01DE4A: 660A                     bne     $1de56
01DE4C: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01DE54: 601A                     bra     $1de70
01DE56: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01DE5C: 660A                     bne     $1de68
01DE5E: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01DE66: 6008                     bra     $1de70
01DE68: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01DE70: 302A005E                 move.w  ($5e,A2), D0
01DE74: 06000010                 addi.b  #$10, D0
01DE78: EA48                     lsr.w   #5, D0
01DE7A: 354000EC                 move.w  D0, ($ec,A2)
01DE7E: 4EBA4A62                 jsr     ($4a62,PC) ; ($228e2)
01DE82: 4EBA3526                 jsr     ($3526,PC) ; ($213aa)
01DE86: 6A0C                     bpl     $1de94
01DE88: 4EB90002B22A             jsr     $2b22a.l
01DE8E: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01DE94: 4A2E0035                 tst.b   ($35,A6)
01DE98: 6710                     beq     $1deaa
01DE9A: 357C000700E2             move.w  #$7, ($e2,A2)
01DEA0: 257C0001DEAA00DE         move.l  #$1deaa, ($de,A2)
01DEA8: 4E75                     rts
01DEAA: 082D00043B48             btst    #$4, ($3b48,A5)
01DEB0: 6728                     beq     $1deda
01DEB2: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DEB8: 4EBA4D4C                 jsr     ($4d4c,PC) ; ($22c06)
01DEBC: 6B1C                     bmi     $1deda
01DEBE: 4EBA502A                 jsr     ($502a,PC) ; ($22eea)
01DEC2: 0C2E00480003             cmpi.b  #$48, ($3,A6)
01DEC8: 6768                     beq     $1df32
01DECA: 357C000200E2             move.w  #$2, ($e2,A2)
01DED0: 257C0001DEDA00DE         move.l  #$1deda, ($de,A2)
01DED8: 4E75                     rts
01DEDA: 082D00053B48             btst    #$5, ($3b48,A5)
01DEE0: 6750                     beq     $1df32
01DEE2: 4EBA1BB4                 jsr     ($1bb4,PC) ; ($1fa98)
01DEE6: 6B08                     bmi     $1def0
01DEE8: 082D0006F7B5             btst    #$6, (-$84b,A5)
01DEEE: 6642                     bne     $1df32
01DEF0: 0C6D00203B6A             cmpi.w  #$20, ($3b6a,A5)
01DEF6: 6C3A                     bge     $1df32
01DEF8: 4A6D1B88                 tst.w   ($1b88,A5)
01DEFC: 6A34                     bpl     $1df32
01DEFE: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DF04: 4EBA4CD8                 jsr     ($4cd8,PC) ; ($22bde)
01DF08: 6B28                     bmi     $1df32
01DF0A: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DF10: 906A0006                 sub.w   ($6,A2), D0
01DF14: 926A0008                 sub.w   ($8,A2), D1
01DF18: 4EB84EA8                 jsr     $4ea8.w
01DF1C: 0C410600                 cmpi.w  #$600, D1
01DF20: 6E10                     bgt     $1df32
01DF22: 357C000500E2             move.w  #$5, ($e2,A2)
01DF28: 257C0001DF3200DE         move.l  #$1df32, ($de,A2)
01DF30: 4E75                     rts
01DF32: 082A00060001             btst    #$6, ($1,A2)
01DF38: 6710                     beq     $1df4a
01DF3A: 257C0001D91400DE         move.l  #$1d914, ($de,A2)
01DF42: 157C000500DE             move.b  #$5, ($de,A2)
01DF48: 4E75                     rts
01DF4A: 082D00053B48             btst    #$5, ($3b48,A5)
01DF50: 6642                     bne     $1df94
01DF52: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DF58: 4EBA4C84                 jsr     ($4c84,PC) ; ($22bde)
01DF5C: 6A08                     bpl     $1df66
01DF5E: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DF64: 6036                     bra     $1df9c
01DF66: 082D00073B48             btst    #$7, ($3b48,A5)
01DF6C: 6716                     beq     $1df84
01DF6E: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
01DF74: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01DF78: 9240                     sub.w   D0, D1
01DF7A: 6608                     bne     $1df84
01DF7C: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DF82: 6018                     bra     $1df9c
01DF84: 357C000500E2             move.w  #$5, ($e2,A2)
01DF8A: 257C0001DF9400DE         move.l  #$1df94, ($de,A2)
01DF92: 4E75                     rts
01DF94: 302D1B84                 move.w  ($1b84,A5), D0
01DF98: 322D1B86                 move.w  ($1b86,A5), D1
01DF9C: 4EBA4AE8                 jsr     ($4ae8,PC) ; ($22a86)
01DFA0: 906A0006                 sub.w   ($6,A2), D0
01DFA4: 926A0008                 sub.w   ($8,A2), D1
01DFA8: 4EB84EA8                 jsr     $4ea8.w
01DFAC: 3540005E                 move.w  D0, ($5e,A2)
01DFB0: 0C410040                 cmpi.w  #$40, D1
01DFB4: 6E3E                     bgt     $1dff4
01DFB6: 4EBA1AE0                 jsr     ($1ae0,PC) ; ($1fa98)
01DFBA: 6A10                     bpl     $1dfcc
01DFBC: 357C000100E2             move.w  #$1, ($e2,A2)
01DFC2: 257C0001DFCC00DE         move.l  #$1dfcc, ($de,A2)
01DFCA: 4E75                     rts
01DFCC: 082D0006F7B5             btst    #$6, (-$84b,A5)
01DFD2: 6610                     bne     $1dfe4
01DFD4: 357C000100E2             move.w  #$1, ($e2,A2)
01DFDA: 257C0001DFE400DE         move.l  #$1dfe4, ($de,A2)
01DFE2: 4E75                     rts
01DFE4: 357C001400E2             move.w  #$14, ($e2,A2)
01DFEA: 257C0001DFF400DE         move.l  #$1dff4, ($de,A2)
01DFF2: 4E75                     rts
01DFF4: 322A00FA                 move.w  ($fa,A2), D1
01DFF8: 4EBA544E                 jsr     ($544e,PC) ; ($23448)
01DFFC: 257C0001DE4600DE         move.l  #$1de46, ($de,A2)
01E004: 4E75                     rts

; Code interval begins at 0x01e18e
01E18E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E194: 426A005A                 clr.w   ($5a,A2)
01E198: 08920005                 bclr    #$5, (A2)
01E19C: 08920007                 bclr    #$7, (A2)
01E1A0: 4A16                     tst.b   (A6)
01E1A2: 672C                     beq     $1e1d0
01E1A4: 4A6DFC48                 tst.w   (-$3b8,A5)
01E1A8: 660A                     bne     $1e1b4
01E1AA: 257C000218DC00E6         move.l  #$218dc, ($e6,A2)
01E1B2: 601A                     bra     $1e1ce
01E1B4: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E1BA: 660A                     bne     $1e1c6
01E1BC: 257C000218F800E6         move.l  #$218f8, ($e6,A2)
01E1C4: 6008                     bra     $1e1ce
01E1C6: 257C0002191400E6         move.l  #$21914, ($e6,A2)
01E1CE: 602A                     bra     $1e1fa
01E1D0: 4A6DFC48                 tst.w   (-$3b8,A5)
01E1D4: 660A                     bne     $1e1e0
01E1D6: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01E1DE: 601A                     bra     $1e1fa
01E1E0: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E1E6: 660A                     bne     $1e1f2
01E1E8: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01E1F0: 6008                     bra     $1e1fa
01E1F2: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01E1FA: 302A0070                 move.w  ($70,A2), D0
01E1FE: 06000010                 addi.b  #$10, D0
01E202: EA48                     lsr.w   #5, D0
01E204: 354000EC                 move.w  D0, ($ec,A2)
01E208: 4EBA46D8                 jsr     ($46d8,PC) ; ($228e2)
01E20C: 4EBA319C                 jsr     ($319c,PC) ; ($213aa)
01E210: 6A0C                     bpl     $1e21e
01E212: 4EB90002B22A             jsr     $2b22a.l
01E218: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01E21E: 4A2E0035                 tst.b   ($35,A6)
01E222: 6710                     beq     $1e234
01E224: 357C000700E2             move.w  #$7, ($e2,A2)
01E22A: 257C0001E23400DE         move.l  #$1e234, ($de,A2)
01E232: 4E75                     rts
01E234: 082D00043B48             btst    #$4, ($3b48,A5)
01E23A: 672A                     beq     $1e266
01E23C: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E242: 4EBA49C2                 jsr     ($49c2,PC) ; ($22c06)
01E246: 6B1E                     bmi     $1e266
01E248: 4EBA4CA0                 jsr     ($4ca0,PC) ; ($22eea)
01E24C: 0C2E00480003             cmpi.b  #$48, ($3,A6)
01E252: 670000BE                 beq     $1e312
01E256: 357C000200E2             move.w  #$2, ($e2,A2)
01E25C: 257C0001E26600DE         move.l  #$1e266, ($de,A2)
01E264: 4E75                     rts
01E266: 082D00053B48             btst    #$5, ($3b48,A5)
01E26C: 6628                     bne     $1e296
01E26E: 082A00060001             btst    #$6, ($1,A2)
01E274: 6710                     beq     $1e286
01E276: 257C0001D91400DE         move.l  #$1d914, ($de,A2)
01E27E: 157C000500DE             move.b  #$5, ($de,A2)
01E284: 4E75                     rts
01E286: 357C000100E2             move.w  #$1, ($e2,A2)
01E28C: 257C0001E29600DE         move.l  #$1e296, ($de,A2)
01E294: 4E75                     rts
01E296: 4EBA4984                 jsr     ($4984,PC) ; ($22c1c)
01E29A: 48AE00030006             movem.w D0-D1, ($6,A6)
01E2A0: 0C2E00FF0003             cmpi.b  #-$1, ($3,A6)
01E2A6: 6728                     beq     $1e2d0
01E2A8: 0C2E00100003             cmpi.b  #$10, ($3,A6)
01E2AE: 6D20                     blt     $1e2d0
01E2B0: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E2B6: 4EBA494E                 jsr     ($494e,PC) ; ($22c06)
01E2BA: 6B14                     bmi     $1e2d0
01E2BC: 4EBA4F10                 jsr     ($4f10,PC) ; ($231ce)
01E2C0: 357C000200E2             move.w  #$2, ($e2,A2)
01E2C6: 257C0001E2D000DE         move.l  #$1e2d0, ($de,A2)
01E2CE: 4E75                     rts
01E2D0: 0C6D00203B6A             cmpi.w  #$20, ($3b6a,A5)
01E2D6: 6C3A                     bge     $1e312
01E2D8: 4A6D1B88                 tst.w   ($1b88,A5)
01E2DC: 6A34                     bpl     $1e312
01E2DE: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E2E4: 4EBA48F8                 jsr     ($48f8,PC) ; ($22bde)
01E2E8: 6B28                     bmi     $1e312
01E2EA: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E2F0: 906A0006                 sub.w   ($6,A2), D0
01E2F4: 926A0008                 sub.w   ($8,A2), D1
01E2F8: 4EB84EA8                 jsr     $4ea8.w
01E2FC: 0C410600                 cmpi.w  #$600, D1
01E300: 6E10                     bgt     $1e312
01E302: 357C000500E2             move.w  #$5, ($e2,A2)
01E308: 257C0001E31200DE         move.l  #$1e312, ($de,A2)
01E310: 4E75                     rts
01E312: 302D1B84                 move.w  ($1b84,A5), D0
01E316: 322D1B86                 move.w  ($1b86,A5), D1
01E31A: 4EBA476A                 jsr     ($476a,PC) ; ($22a86)
01E31E: 906A0006                 sub.w   ($6,A2), D0
01E322: 926A0008                 sub.w   ($8,A2), D1
01E326: 4EB84EA8                 jsr     $4ea8.w
01E32A: 0C410040                 cmpi.w  #$40, D1
01E32E: 6408                     bcc     $1e338
01E330: 4216                     clr.b   (A6)
01E332: 426A0004                 clr.w   ($4,A2)
01E336: 600C                     bra     $1e344
01E338: 322A0040                 move.w  ($40,A2), D1
01E33C: 4EBA510A                 jsr     ($510a,PC) ; ($23448)
01E340: 1CBC0001                 move.b  #$1, (A6)
01E344: 102E0001                 move.b  ($1,A6), D0
01E348: 9016                     sub.b   (A6), D0
01E34A: 670A                     beq     $1e356
01E34C: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E352: 426A005A                 clr.w   ($5a,A2)
01E356: 1D560001                 move.b  (A6), ($1,A6)
01E35A: 257C0001E1A000DE         move.l  #$1e1a0, ($de,A2)
01E362: 4E75                     rts
01E364: 08920005                 bclr    #$5, (A2)
01E368: 08920007                 bclr    #$7, (A2)
01E36C: 0C2E00020003             cmpi.b  #$2, ($3,A6)
01E372: 670008F2                 beq     $1ec66
01E376: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E37C: 426A005A                 clr.w   ($5a,A2)
01E380: 422E0002                 clr.b   ($2,A6)
01E384: 4A2E0002                 tst.b   ($2,A6)
01E388: 672C                     beq     $1e3b6
01E38A: 4A6DFC48                 tst.w   (-$3b8,A5)
01E38E: 660A                     bne     $1e39a
01E390: 257C0002189400E6         move.l  #$21894, ($e6,A2)
01E398: 601A                     bra     $1e3b4
01E39A: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E3A0: 660A                     bne     $1e3ac
01E3A2: 257C0002189C00E6         move.l  #$2189c, ($e6,A2)
01E3AA: 6008                     bra     $1e3b4
01E3AC: 257C000218A400E6         move.l  #$218a4, ($e6,A2)
01E3B4: 602A                     bra     $1e3e0
01E3B6: 4A6DFC48                 tst.w   (-$3b8,A5)
01E3BA: 660A                     bne     $1e3c6
01E3BC: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01E3C4: 601A                     bra     $1e3e0
01E3C6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E3CC: 660A                     bne     $1e3d8
01E3CE: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01E3D6: 6008                     bra     $1e3e0
01E3D8: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01E3E0: 4EBA4500                 jsr     ($4500,PC) ; ($228e2)
01E3E4: 4EBA2FC4                 jsr     ($2fc4,PC) ; ($213aa)
01E3E8: 6A0C                     bpl     $1e3f6
01E3EA: 4EB90002B22A             jsr     $2b22a.l
01E3F0: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01E3F6: 4A2E0035                 tst.b   ($35,A6)
01E3FA: 6710                     beq     $1e40c
01E3FC: 357C000700E2             move.w  #$7, ($e2,A2)
01E402: 257C0001E40C00DE         move.l  #$1e40c, ($de,A2)
01E40A: 4E75                     rts
01E40C: 082D00073B48             btst    #$7, ($3b48,A5)
01E412: 6616                     bne     $1e42a
01E414: 4A6D3B6A                 tst.w   ($3b6a,A5)
01E418: 6610                     bne     $1e42a
01E41A: 357C000100E2             move.w  #$1, ($e2,A2)
01E420: 257C0001E42A00DE         move.l  #$1e42a, ($de,A2)
01E428: 4E75                     rts
01E42A: 082A00060001             btst    #$6, ($1,A2)
01E430: 6776                     beq     $1e4a8
01E432: 4A6D0090                 tst.w   ($90,A5)
01E436: 6754                     beq     $1e48c
01E438: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E43E: 426A005A                 clr.w   ($5a,A2)
01E442: 4A6DFC48                 tst.w   (-$3b8,A5)
01E446: 660A                     bne     $1e452
01E448: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01E450: 601A                     bra     $1e46c
01E452: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E458: 660A                     bne     $1e464
01E45A: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01E462: 6008                     bra     $1e46c
01E464: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01E46C: 4EBA4474                 jsr     ($4474,PC) ; ($228e2)
01E470: 08AA00060001             bclr    #$6, ($1,A2)
01E476: 08AD00073B48             bclr    #$7, ($3b48,A5)
01E47C: 357C000100E2             move.w  #$1, ($e2,A2)
01E482: 257C0001E48C00DE         move.l  #$1e48c, ($de,A2)
01E48A: 4E75                     rts
01E48C: 3F3C001F                 move.w  #$1f, -(A7)
01E490: 4EB809E4                 jsr     $9e4.w
01E494: 544F                     addq.w  #2, A7
01E496: 303C0005                 move.w  #$5, D0
01E49A: 4EB85514                 jsr     $5514.w
01E49E: 257C0001E52000DE         move.l  #$1e520, ($de,A2)
01E4A6: 4E75                     rts
01E4A8: 082D00073B48             btst    #$7, ($3b48,A5)
01E4AE: 6710                     beq     $1e4c0
01E4B0: 357C000100E2             move.w  #$1, ($e2,A2)
01E4B6: 257C0001E4C000DE         move.l  #$1e4c0, ($de,A2)
01E4BE: 4E75                     rts
01E4C0: 3D6A0070000A             move.w  ($70,A2), ($a,A6)
01E4C6: 4CAE00030006             movem.w ($6,A6), D0-D1
01E4CC: 906A0006                 sub.w   ($6,A2), D0
01E4D0: 926A0008                 sub.w   ($8,A2), D1
01E4D4: 4EB84EA8                 jsr     $4ea8.w
01E4D8: 0C410040                 cmpi.w  #$40, D1
01E4DC: 6420                     bcc     $1e4fe
01E4DE: 1D7C00010002             move.b  #$1, ($2,A6)
01E4E4: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E4EA: 426A005A                 clr.w   ($5a,A2)
01E4EE: 322A0070                 move.w  ($70,A2), D1
01E4F2: 06010010                 addi.b  #$10, D1
01E4F6: EA49                     lsr.w   #5, D1
01E4F8: 354100EC                 move.w  D1, ($ec,A2)
01E4FC: 6018                     bra     $1e516
01E4FE: 3540005E                 move.w  D0, ($5e,A2)
01E502: 3200                     move.w  D0, D1
01E504: 06010010                 addi.b  #$10, D1
01E508: EA49                     lsr.w   #5, D1
01E50A: 354100EC                 move.w  D1, ($ec,A2)
01E50E: 322A0040                 move.w  ($40,A2), D1
01E512: 4EBA4F34                 jsr     ($4f34,PC) ; ($23448)
01E516: 257C0001E38400DE         move.l  #$1e384, ($de,A2)
01E51E: 4E75                     rts
01E520: 426A0004                 clr.w   ($4,A2)
01E524: 3F3C006E                 move.w  #$6e, -(A7)
01E528: 4EB81886                 jsr     $1886.w
01E52C: 548F                     addq.l  #2, A7
01E52E: 3D7C001E0012             move.w  #$1e, ($12,A6)
01E534: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E53A: 426A005A                 clr.w   ($5a,A2)
01E53E: 4A6DFC48                 tst.w   (-$3b8,A5)
01E542: 660A                     bne     $1e54e
01E544: 257C00021F2400E6         move.l  #$21f24, ($e6,A2)
01E54C: 601A                     bra     $1e568
01E54E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E554: 660A                     bne     $1e560
01E556: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01E55E: 6008                     bra     $1e568
01E560: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01E568: 4A6DFC48                 tst.w   (-$3b8,A5)
01E56C: 660A                     bne     $1e578
01E56E: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E576: 601A                     bra     $1e592
01E578: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E57E: 660A                     bne     $1e58a
01E580: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E588: 6008                     bra     $1e592
01E58A: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01E592: 302D3B68                 move.w  ($3b68,A5), D0
01E596: 06000080                 addi.b  #-$80, D0
01E59A: 3540005E                 move.w  D0, ($5e,A2)
01E59E: 3B403B68                 move.w  D0, ($3b68,A5)
01E5A2: 06000010                 addi.b  #$10, D0
01E5A6: EA48                     lsr.w   #5, D0
01E5A8: 354000EC                 move.w  D0, ($ec,A2)
01E5AC: 046E00010012             subi.w  #$1, ($12,A6)
01E5B2: 67000042                 beq     $1e5f6
01E5B6: 426D3B6A                 clr.w   ($3b6a,A5)
01E5BA: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01E5C0: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01E5C6: 302A000A                 move.w  ($a,A2), D0
01E5CA: 06400100                 addi.w  #$100, D0
01E5CE: 3B403B52                 move.w  D0, ($3b52,A5)
01E5D2: 08120000                 btst    #$0, (A2)
01E5D6: 6704                     beq     $1e5dc
01E5D8: 7000                     moveq   #$0, D0
01E5DA: 6004                     bra     $1e5e0
01E5DC: 303C0080                 move.w  #$80, D0
01E5E0: 4EBA1496                 jsr     ($1496,PC) ; ($1fa78)
01E5E4: 4EBA4448                 jsr     ($4448,PC) ; ($22a2e)
01E5E8: 4EBA42F8                 jsr     ($42f8,PC) ; ($228e2)
01E5EC: 257C0001E5AC00DE         move.l  #$1e5ac, ($de,A2)
01E5F4: 4E75                     rts
01E5F6: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01E5FE: 4E75                     rts
01E600: 3F3C006E                 move.w  #$6e, -(A7)
01E604: 4EB81886                 jsr     $1886.w
01E608: 548F                     addq.l  #2, A7
01E60A: 0C6D00050090             cmpi.w  #$5, ($90,A5)
01E610: 6762                     beq     $1e674
01E612: 4A6D0090                 tst.w   ($90,A5)
01E616: 6754                     beq     $1e66c
01E618: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E61E: 426A005A                 clr.w   ($5a,A2)
01E622: 4A6DFC48                 tst.w   (-$3b8,A5)
01E626: 660A                     bne     $1e632
01E628: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01E630: 601A                     bra     $1e64c
01E632: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E638: 660A                     bne     $1e644
01E63A: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01E642: 6008                     bra     $1e64c
01E644: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01E64C: 4EBA4294                 jsr     ($4294,PC) ; ($228e2)
01E650: 08AA00060001             bclr    #$6, ($1,A2)
01E656: 08AD00073B48             bclr    #$7, ($3b48,A5)
01E65C: 357C000100E2             move.w  #$1, ($e2,A2)
01E662: 257C0001E66C00DE         move.l  #$1e66c, ($de,A2)
01E66A: 4E75                     rts
01E66C: 303C0005                 move.w  #$5, D0
01E670: 4EB85514                 jsr     $5514.w
01E674: 422D033B                 clr.b   ($33b,A5)
01E678: 4EB90000D438             jsr     $d438.l
01E67E: 3D7C00F00014             move.w  #$f0, ($14,A6)
01E684: 08ED00033B48             bset    #$3, ($3b48,A5)
01E68A: 426A0004                 clr.w   ($4,A2)
01E68E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E694: 426A005A                 clr.w   ($5a,A2)
01E698: 08120000                 btst    #$0, (A2)
01E69C: 6708                     beq     $1e6a6
01E69E: 357C0000005E             move.w  #$0, ($5e,A2)
01E6A4: 6006                     bra     $1e6ac
01E6A6: 357C0080005E             move.w  #$80, ($5e,A2)
01E6AC: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01E6B2: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01E6B8: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01E6BE: 3B6A005E3B68             move.w  ($5e,A2), ($3b68,A5)
01E6C4: 3D7C00140012             move.w  #$14, ($12,A6)
01E6CA: 422E0034                 clr.b   ($34,A6)
01E6CE: 4EBA13C8                 jsr     ($13c8,PC) ; ($1fa98)
01E6D2: 6B26                     bmi     $1e6fa
01E6D4: 3B6A005E077A             move.w  ($5e,A2), ($77a,A5)
01E6DA: 026D00FE077A             andi.w  #$fe, ($77a,A5)
01E6E0: 3B6E00140778             move.w  ($14,A6), ($778,A5)
01E6E6: 3B6A0006078E             move.w  ($6,A2), ($78e,A5)
01E6EC: 3B6A00080790             move.w  ($8,A2), ($790,A5)
01E6F2: 4EB9000108E4             jsr     $108e4.l
01E6F8: 6026                     bra     $1e720
01E6FA: 08120000                 btst    #$0, (A2)
01E6FE: 6708                     beq     $1e708
01E700: 357C0000005E             move.w  #$0, ($5e,A2)
01E706: 6006                     bra     $1e70e
01E708: 357C0080005E             move.w  #$80, ($5e,A2)
01E70E: 3D7C003C0014             move.w  #$3c, ($14,A6)
01E714: 302D8114                 move.w  (-$7eec,A5), D0
01E718: 0240003F                 andi.w  #$3f, D0
01E71C: D16E0014                 add.w   D0, ($14,A6)
01E720: 082D00008115             btst    #$0, (-$7eeb,A5)
01E726: 6624                     bne     $1e74c
01E728: 60000212                 bra     $1e93c

; Code interval begins at 0x01e74c
01E74C: 082D00018115             btst    #$1, (-$7eeb,A5)
01E752: 6600008C                 bne     $1e7e0
01E756: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E75C: 426A005A                 clr.w   ($5a,A2)
01E760: 4EBA2356                 jsr     ($2356,PC) ; ($20ab8)
01E764: 08ED00033B48             bset    #$3, ($3b48,A5)
01E76A: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01E770: 302A005E                 move.w  ($5e,A2), D0
01E774: 06000010                 addi.b  #$10, D0
01E778: EA48                     lsr.w   #5, D0
01E77A: 354000EC                 move.w  D0, ($ec,A2)
01E77E: 41FAFFAC                 lea     (-$54,PC) ; ($1e72c), A0
01E782: 4EBA1556                 jsr     ($1556,PC) ; ($1fcda)
01E786: 4EBA1310                 jsr     ($1310,PC) ; ($1fa98)
01E78A: 6B38                     bmi     $1e7c4
01E78C: 3B6A005E077A             move.w  ($5e,A2), ($77a,A5)
01E792: 026D00FE077A             andi.w  #$fe, ($77a,A5)
01E798: 0C6E00B40014             cmpi.w  #$b4, ($14,A6)
01E79E: 6E24                     bgt     $1e7c4
01E7A0: 4EBA14DE                 jsr     ($14de,PC) ; ($1fc80)
01E7A4: 4EBA1480                 jsr     ($1480,PC) ; ($1fc26)
01E7A8: 4EBA1574                 jsr     ($1574,PC) ; ($1fd1e)
01E7AC: 0C2E00010034             cmpi.b  #$1, ($34,A6)
01E7B2: 6604                     bne     $1e7b8
01E7B4: 60000232                 bra     $1e9e8
01E7B8: 0C2E00020034             cmpi.b  #$2, ($34,A6)
01E7BE: 6604                     bne     $1e7c4
01E7C0: 60000354                 bra     $1eb16
01E7C4: 046E00010014             subi.w  #$1, ($14,A6)
01E7CA: 6700034A                 beq     $1eb16
01E7CE: 4EBA428C                 jsr     ($428c,PC) ; ($22a5c)
01E7D2: 4EBA41C2                 jsr     ($41c2,PC) ; ($22996)
01E7D6: 257C0001E76000DE         move.l  #$1e760, ($de,A2)
01E7DE: 4E75                     rts
01E7E0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E7E6: 426A005A                 clr.w   ($5a,A2)
01E7EA: 4EBA237E                 jsr     ($237e,PC) ; ($20b6a)
01E7EE: 08ED00033B48             bset    #$3, ($3b48,A5)
01E7F4: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01E7FA: 302A005E                 move.w  ($5e,A2), D0
01E7FE: 06000010                 addi.b  #$10, D0
01E802: EA48                     lsr.w   #5, D0
01E804: 354000EC                 move.w  D0, ($ec,A2)
01E808: 41FAFF22                 lea     (-$de,PC) ; ($1e72c), A0
01E80C: 4EBA14CC                 jsr     ($14cc,PC) ; ($1fcda)
01E810: 4EBA1286                 jsr     ($1286,PC) ; ($1fa98)
01E814: 6B38                     bmi     $1e84e
01E816: 3B6A005E077A             move.w  ($5e,A2), ($77a,A5)
01E81C: 026D00FE077A             andi.w  #$fe, ($77a,A5)
01E822: 0C6E00B40014             cmpi.w  #$b4, ($14,A6)
01E828: 6E24                     bgt     $1e84e
01E82A: 4EBA1454                 jsr     ($1454,PC) ; ($1fc80)
01E82E: 4EBA13F6                 jsr     ($13f6,PC) ; ($1fc26)
01E832: 4EBA14EA                 jsr     ($14ea,PC) ; ($1fd1e)
01E836: 0C2E00010034             cmpi.b  #$1, ($34,A6)
01E83C: 6604                     bne     $1e842
01E83E: 600001A8                 bra     $1e9e8
01E842: 0C2E00020034             cmpi.b  #$2, ($34,A6)
01E848: 6604                     bne     $1e84e
01E84A: 600002CA                 bra     $1eb16
01E84E: 046E00010014             subi.w  #$1, ($14,A6)
01E854: 670002C0                 beq     $1eb16
01E858: 4EBA4202                 jsr     ($4202,PC) ; ($22a5c)
01E85C: 4EBA4138                 jsr     ($4138,PC) ; ($22996)
01E860: 257C0001E7EA00DE         move.l  #$1e7ea, ($de,A2)
01E868: 4E75                     rts
01E86A: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E870: 426A005A                 clr.w   ($5a,A2)
01E874: 4EBA2458                 jsr     ($2458,PC) ; ($20cce)
01E878: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01E87E: 303C0080                 move.w  #$80, D0
01E882: 08120000                 btst    #$0, (A2)
01E886: 6602                     bne     $1e88a
01E888: 4440                     neg.w   D0
01E88A: D16D3B4E                 add.w   D0, ($3b4e,A5)
01E88E: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01E894: 302D3B52                 move.w  ($3b52,A5), D0
01E898: 0C400000                 cmpi.w  #$0, D0
01E89C: 6E14                     bgt     $1e8b2
01E89E: 202D3B74                 move.l  ($3b74,A5), D0
01E8A2: 4480                     neg.l   D0
01E8A4: 2B403B74                 move.l  D0, ($3b74,A5)
01E8A8: 3F3C007E                 move.w  #$7e, -(A7)
01E8AC: 4EB81886                 jsr     $1886.w
01E8B0: 548F                     addq.l  #2, A7
01E8B2: 302D3B74                 move.w  ($3b74,A5), D0
01E8B6: D16D3B52                 add.w   D0, ($3b52,A5)
01E8BA: 6A04                     bpl     $1e8c0
01E8BC: 426D3B52                 clr.w   ($3b52,A5)
01E8C0: 046D00013B74             subi.w  #$1, ($3b74,A5)
01E8C6: 4A6D3B74                 tst.w   ($3b74,A5)
01E8CA: 6612                     bne     $1e8de
01E8CC: 3D7C001E0012             move.w  #$1e, ($12,A6)
01E8D2: 3F3C001F                 move.w  #$1f, -(A7)
01E8D6: 4EB809E4                 jsr     $9e4.w
01E8DA: 544F                     addq.w  #2, A7
01E8DC: 605E                     bra     $1e93c
01E8DE: 0C6D01003B52             cmpi.w  #$100, ($3b52,A5)
01E8E4: 6D12                     blt     $1e8f8
01E8E6: 3D7C001E0012             move.w  #$1e, ($12,A6)
01E8EC: 3F3C001F                 move.w  #$1f, -(A7)
01E8F0: 4EB809E4                 jsr     $9e4.w
01E8F4: 544F                     addq.w  #2, A7
01E8F6: 6044                     bra     $1e93c
01E8F8: 4EBA409C                 jsr     ($409c,PC) ; ($22996)
01E8FC: 0C6E000A0014             cmpi.w  #$a, ($14,A6)
01E902: 6F06                     ble     $1e90a
01E904: 046E00010014             subi.w  #$1, ($14,A6)
01E90A: 4EBA118C                 jsr     ($118c,PC) ; ($1fa98)
01E90E: 6A0A                     bpl     $1e91a
01E910: 257C0001E87800DE         move.l  #$1e878, ($de,A2)
01E918: 4E75                     rts
01E91A: 3B6A005E077A             move.w  ($5e,A2), ($77a,A5)
01E920: 026D00FE077A             andi.w  #$fe, ($77a,A5)
01E926: 4EBA1358                 jsr     ($1358,PC) ; ($1fc80)
01E92A: 4EBA12FA                 jsr     ($12fa,PC) ; ($1fc26)
01E92E: 4EBA13EE                 jsr     ($13ee,PC) ; ($1fd1e)
01E932: 257C0001E87800DE         move.l  #$1e878, ($de,A2)
01E93A: 4E75                     rts
01E93C: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E942: 426A005A                 clr.w   ($5a,A2)
01E946: 4EBA22D4                 jsr     ($22d4,PC) ; ($20c1c)
01E94A: 426A0004                 clr.w   ($4,A2)
01E94E: 08ED00033B48             bset    #$3, ($3b48,A5)
01E954: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01E95A: 302A005E                 move.w  ($5e,A2), D0
01E95E: 06000010                 addi.b  #$10, D0
01E962: EA48                     lsr.w   #5, D0
01E964: 354000EC                 move.w  D0, ($ec,A2)
01E968: 41FAFDC2                 lea     (-$23e,PC) ; ($1e72c), A0
01E96C: 4EBA136C                 jsr     ($136c,PC) ; ($1fcda)
01E970: 4A6E0012                 tst.w   ($12,A6)
01E974: 6614                     bne     $1e98a
01E976: 3B7CFFF03B74             move.w  #$fff0, ($3b74,A5)
01E97C: 3F3C001F                 move.w  #$1f, -(A7)
01E980: 4EB80A36                 jsr     $a36.w
01E984: 544F                     addq.w  #2, A7
01E986: 6000FEE2                 bra     $1e86a
01E98A: 046E00010012             subi.w  #$1, ($12,A6)
01E990: 4EBA1106                 jsr     ($1106,PC) ; ($1fa98)
01E994: 6B36                     bmi     $1e9cc
01E996: 3B6A005E077A             move.w  ($5e,A2), ($77a,A5)
01E99C: 026D00FE077A             andi.w  #$fe, ($77a,A5)
01E9A2: 0C6E00B40014             cmpi.w  #$b4, ($14,A6)
01E9A8: 6E22                     bgt     $1e9cc
01E9AA: 4EBA12D4                 jsr     ($12d4,PC) ; ($1fc80)
01E9AE: 4EBA1276                 jsr     ($1276,PC) ; ($1fc26)
01E9B2: 4EBA136A                 jsr     ($136a,PC) ; ($1fd1e)
01E9B6: 0C2E00010034             cmpi.b  #$1, ($34,A6)
01E9BC: 6602                     bne     $1e9c0
01E9BE: 6028                     bra     $1e9e8
01E9C0: 0C2E00020034             cmpi.b  #$2, ($34,A6)
01E9C6: 6604                     bne     $1e9cc
01E9C8: 6000014C                 bra     $1eb16
01E9CC: 046E00010014             subi.w  #$1, ($14,A6)
01E9D2: 67000014                 beq     $1e9e8
01E9D6: 4EBA4084                 jsr     ($4084,PC) ; ($22a5c)
01E9DA: 4EBA3FBA                 jsr     ($3fba,PC) ; ($22996)
01E9DE: 257C0001E93C00DE         move.l  #$1e93c, ($de,A2)
01E9E6: 4E75                     rts
01E9E8: 08AD00033B48             bclr    #$3, ($3b48,A5)
01E9EE: 4EBA10A8                 jsr     ($10a8,PC) ; ($1fa98)
01E9F2: 6A16                     bpl     $1ea0a
01E9F4: 4EB900030460             jsr     $30460.l
01E9FA: 0C411300                 cmpi.w  #$1300, D1
01E9FE: 6E000116                 bgt     $1eb16
01EA02: 3540005E                 move.w  D0, ($5e,A2)
01EA06: 3D41002C                 move.w  D1, ($2c,A6)
01EA0A: 302A005E                 move.w  ($5e,A2), D0
01EA0E: 3B403B68                 move.w  D0, ($3b68,A5)
01EA12: 06000010                 addi.b  #$10, D0
01EA16: EA48                     lsr.w   #5, D0
01EA18: 354000EC                 move.w  D0, ($ec,A2)
01EA1C: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01EA22: 426A005A                 clr.w   ($5a,A2)
01EA26: 422E0034                 clr.b   ($34,A6)
01EA2A: 08D20005                 bset    #$5, (A2)
01EA2E: 4EBA1312                 jsr     ($1312,PC) ; ($1fd42)
01EA32: 0C6A00040058             cmpi.w  #$4, ($58,A2)
01EA38: 6406                     bcc     $1ea40
01EA3A: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01EA40: 4A2E0034                 tst.b   ($34,A6)
01EA44: 6600003E                 bne     $1ea84
01EA48: 0C6A00040058             cmpi.w  #$4, ($58,A2)
01EA4E: 66000034                 bne     $1ea84
01EA52: 4EBA0F24                 jsr     ($f24,PC) ; ($1f978)
01EA56: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01EA5C: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01EA62: 08120000                 btst    #$0, (A2)
01EA66: 6708                     beq     $1ea70
01EA68: 066D00303B4E             addi.w  #$30, ($3b4e,A5)
01EA6E: 6006                     bra     $1ea76
01EA70: 046D00303B4E             subi.w  #$30, ($3b4e,A5)
01EA76: 422D015D                 clr.b   ($15d,A5)
01EA7A: 426D0090                 clr.w   ($90,A5)
01EA7E: 062E00010034             addi.b  #$1, ($34,A6)
01EA84: 4EBA3FD6                 jsr     ($3fd6,PC) ; ($22a5c)
01EA88: 4EBA3F0C                 jsr     ($3f0c,PC) ; ($22996)
01EA8C: 6A0A                     bpl     $1ea98
01EA8E: 257C0001EAB000DE         move.l  #$1eab0, ($de,A2)
01EA96: 4E75                     rts
01EA98: 302A005E                 move.w  ($5e,A2), D0
01EA9C: 322A0040                 move.w  ($40,A2), D1
01EAA0: E449                     lsr.w   #2, D1
01EAA2: 4EBA49A4                 jsr     ($49a4,PC) ; ($23448)
01EAA6: 257C0001EA2A00DE         move.l  #$1ea2a, ($de,A2)
01EAAE: 4E75                     rts
01EAB0: 08920005                 bclr    #$5, (A2)
01EAB4: 426E0012                 clr.w   ($12,A6)
01EAB8: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01EABE: 426A005A                 clr.w   ($5a,A2)
01EAC2: 4A6DFC48                 tst.w   (-$3b8,A5)
01EAC6: 660A                     bne     $1ead2
01EAC8: 257C0002189400E6         move.l  #$21894, ($e6,A2)
01EAD0: 601A                     bra     $1eaec
01EAD2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01EAD8: 660A                     bne     $1eae4
01EADA: 257C0002189C00E6         move.l  #$2189c, ($e6,A2)
01EAE2: 6008                     bra     $1eaec
01EAE4: 257C000218A400E6         move.l  #$218a4, ($e6,A2)
01EAEC: 4EBA3DF4                 jsr     ($3df4,PC) ; ($228e2)
01EAF0: 0C6E003C0012             cmpi.w  #$3c, ($12,A6)
01EAF6: 620E                     bhi     $1eb06
01EAF8: 526E0012                 addq.w  #1, ($12,A6)
01EAFC: 257C0001EAC200DE         move.l  #$1eac2, ($de,A2)
01EB04: 4E75                     rts
01EB06: 357C000C00E2             move.w  #$c, ($e2,A2)
01EB0C: 257C0001EB1600DE         move.l  #$1eb16, ($de,A2)
01EB14: 4E75                     rts
01EB16: 08ED00033B48             bset    #$3, ($3b48,A5)
01EB1C: 426D3B74                 clr.w   ($3b74,A5)
01EB20: 4EBA0F76                 jsr     ($f76,PC) ; ($1fa98)
01EB24: 6A16                     bpl     $1eb3c
01EB26: 4EB900030460             jsr     $30460.l
01EB2C: 0C411300                 cmpi.w  #$1300, D1
01EB30: 6F00FEB6                 ble     $1e9e8
01EB34: 3540005E                 move.w  D0, ($5e,A2)
01EB38: 3D41002C                 move.w  D1, ($2c,A6)
01EB3C: 302A005E                 move.w  ($5e,A2), D0
01EB40: 3B403B68                 move.w  D0, ($3b68,A5)
01EB44: 06000010                 addi.b  #$10, D0
01EB48: EA48                     lsr.w   #5, D0
01EB4A: 354000EC                 move.w  D0, ($ec,A2)
01EB4E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01EB54: 426A005A                 clr.w   ($5a,A2)
01EB58: 422E0034                 clr.b   ($34,A6)
01EB5C: 08D20005                 bset    #$5, (A2)
01EB60: 4EBA14C8                 jsr     ($14c8,PC) ; ($2002a)
01EB64: 0C6A00060058             cmpi.w  #$6, ($58,A2)
01EB6A: 6428                     bcc     $1eb94
01EB6C: 41FAFBBE                 lea     (-$442,PC) ; ($1e72c), A0
01EB70: 4EBA1168                 jsr     ($1168,PC) ; ($1fcda)
01EB74: 4A6D3B52                 tst.w   ($3b52,A5)
01EB78: 671A                     beq     $1eb94
01EB7A: 6A06                     bpl     $1eb82
01EB7C: 426D3B52                 clr.w   ($3b52,A5)
01EB80: 6012                     bra     $1eb94
01EB82: 302D3B52                 move.w  ($3b52,A5), D0
01EB86: D06D3B74                 add.w   ($3b74,A5), D0
01EB8A: 3B403B52                 move.w  D0, ($3b52,A5)
01EB8E: 046D00013B74             subi.w  #$1, ($3b74,A5)
01EB94: 4A2E0034                 tst.b   ($34,A6)
01EB98: 66000024                 bne     $1ebbe
01EB9C: 0C6A00060058             cmpi.w  #$6, ($58,A2)
01EBA2: 6600001A                 bne     $1ebbe
01EBA6: 08AD00033B48             bclr    #$3, ($3b48,A5)
01EBAC: 4EBA0E1E                 jsr     ($e1e,PC) ; ($1f9cc)
01EBB0: 422D015D                 clr.b   ($15d,A5)
01EBB4: 426D0090                 clr.w   ($90,A5)
01EBB8: 062E00010034             addi.b  #$1, ($34,A6)
01EBBE: 4EBA3E9C                 jsr     ($3e9c,PC) ; ($22a5c)
01EBC2: 4EBA3DD2                 jsr     ($3dd2,PC) ; ($22996)
01EBC6: 6A0A                     bpl     $1ebd2
01EBC8: 257C0001EC0000DE         move.l  #$1ec00, ($de,A2)
01EBD0: 4E75                     rts
01EBD2: 0C6A00030058             cmpi.w  #$3, ($58,A2)
01EBD8: 651C                     bcs     $1ebf6
01EBDA: 0C6A00060058             cmpi.w  #$6, ($58,A2)
01EBE0: 6308                     bls     $1ebea
01EBE2: 0C6A00080058             cmpi.w  #$8, ($58,A2)
01EBE8: 660C                     bne     $1ebf6
01EBEA: 302A005E                 move.w  ($5e,A2), D0
01EBEE: 322A0040                 move.w  ($40,A2), D1
01EBF2: 4EBA4854                 jsr     ($4854,PC) ; ($23448)
01EBF6: 257C0001EB5C00DE         move.l  #$1eb5c, ($de,A2)
01EBFE: 4E75                     rts
01EC00: 426E0012                 clr.w   ($12,A6)
01EC04: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01EC0A: 426A005A                 clr.w   ($5a,A2)
01EC0E: 4A6DFC48                 tst.w   (-$3b8,A5)
01EC12: 660A                     bne     $1ec1e
01EC14: 257C0002189400E6         move.l  #$21894, ($e6,A2)
01EC1C: 601A                     bra     $1ec38
01EC1E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01EC24: 660A                     bne     $1ec30
01EC26: 257C0002189C00E6         move.l  #$2189c, ($e6,A2)
01EC2E: 6008                     bra     $1ec38
01EC30: 257C000218A400E6         move.l  #$218a4, ($e6,A2)
01EC38: 4EBA3CA8                 jsr     ($3ca8,PC) ; ($228e2)
01EC3C: 0C6E003C0012             cmpi.w  #$3c, ($12,A6)
01EC42: 620E                     bhi     $1ec52
01EC44: 526E0012                 addq.w  #1, ($12,A6)
01EC48: 257C0001EC0E00DE         move.l  #$1ec0e, ($de,A2)
01EC50: 4E75                     rts
01EC52: 08920005                 bclr    #$5, (A2)
01EC56: 357C000C00E2             move.w  #$c, ($e2,A2)
01EC5C: 257C0001EC6600DE         move.l  #$1ec66, ($de,A2)
01EC64: 4E75                     rts

; Code interval begins at 0x022b32
022B32: 4A40                     tst.w   D0
022B34: 6A02                     bpl     $22b38
022B36: 4440                     neg.w   D0
022B38: 0C6D000A1B9C             cmpi.w  #$a, ($1b9c,A5)
022B3E: 6C02                     bge     $22b42
022B40: 6032                     bra     $22b74
022B42: 48E78080                 movem.l D0/A0, -(A7)
022B46: 4EBACF50                 jsr     (-$30b0,PC) ; ($1fa98)
022B4A: 4CDF0101                 movem.l (A7)+, D0/A0
022B4E: 6B02                     bmi     $22b52
022B50: 6022                     bra     $22b74
022B52: 0C401700                 cmpi.w  #$1700, D0
022B56: 6516                     bcs     $22b6e
022B58: 0C401C00                 cmpi.w  #$1c00, D0
022B5C: 6210                     bhi     $22b6e
022B5E: 0C410700                 cmpi.w  #$700, D1
022B62: 6D0A                     blt     $22b6e
022B64: 0C411900                 cmpi.w  #$1900, D1
022B68: 6E04                     bgt     $22b6e
022B6A: 7000                     moveq   #$0, D0
022B6C: 4E75                     rts
022B6E: 7000                     moveq   #$0, D0
022B70: 5340                     subq.w  #1, D0
022B72: 4E75                     rts
022B74: 082D0006F7B5             btst    #$6, (-$84b,A5)
022B7A: 6702                     beq     $22b7e
022B7C: 601C                     bra     $22b9a
022B7E: 0C401800                 cmpi.w  #$1800, D0
022B82: 65EA                     bcs     $22b6e
022B84: 0C401C00                 cmpi.w  #$1c00, D0
022B88: 62E4                     bhi     $22b6e
022B8A: 0C410700                 cmpi.w  #$700, D1
022B8E: 6DDE                     blt     $22b6e
022B90: 0C411900                 cmpi.w  #$1900, D1
022B94: 6ED8                     bgt     $22b6e
022B96: 7000                     moveq   #$0, D0
022B98: 4E75                     rts
022B9A: 0C401700                 cmpi.w  #$1700, D0
022B9E: 65CE                     bcs     $22b6e
022BA0: 0C401C00                 cmpi.w  #$1c00, D0
022BA4: 62C8                     bhi     $22b6e
022BA6: 0C410700                 cmpi.w  #$700, D1
022BAA: 6DC2                     blt     $22b6e
022BAC: 0C411900                 cmpi.w  #$1900, D1
022BB0: 6EBC                     bgt     $22b6e
022BB2: 7000                     moveq   #$0, D0
022BB4: 4E75                     rts

; Code interval begins at 0x022c06
022C06: 4A40                     tst.w   D0
022C08: 6A02                     bpl     $22c0c
022C0A: 4440                     neg.w   D0
022C0C: 0C401C00                 cmpi.w  #$1c00, D0
022C10: 6204                     bhi     $22c16
022C12: 7000                     moveq   #$0, D0
022C14: 4E75                     rts
022C16: 7000                     moveq   #$0, D0
022C18: 5340                     subq.w  #1, D0
022C1A: 4E75                     rts

; ROM DATA 0x01e72c..0x01e74c exclusive: Acht paren hand-/baloffsets tijdens vasthouden
; SHA256 daa95e47adb384c4270b77a7641440d62d3883c11cd46cf6287292f706d69f1b
01E72C: 004000000040004000000040FFC00040 dc.w $0040, $0000, $0040, $0040, $0000, $0040, $FFC0, $0040
01E73C: FFC00000FFC0FFC00000FFC00040FFC0 dc.w $FFC0, $0000, $FFC0, $FFC0, $0000, $FFC0, $0040, $FFC0

; ROM DATA 0x01ce90..0x01ceb0 exclusive: Acht paren hand-/baloffsets tijdens duikvangst
; SHA256 b36507972656c315ed0ac18b064a3238586ceca63ba25e286b34d3a3fcf7ebda
01CE90: 00C0000000C000C0000000C0FF4000C0 dc.w $00C0, $0000, $00C0, $00C0, $0000, $00C0, $FF40, $00C0
01CEA0: FF400000FF40FF400000FF4000C0FF40 dc.w $FF40, $0000, $FF40, $FF40, $0000, $FF40, $00C0, $FF40
