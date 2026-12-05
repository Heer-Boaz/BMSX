; Keeperafweer: oorspronkelijke caller, herstel en state9-terugloop
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c45a, 0x01c5e0, 0x01c83a, 0x01c964, 0x01cbd0, 0x01cbea, 0x01cd94, 0x01cdb4, 0x01cdc8, 0x01de34, 0x01de46, 0x01deaa, 0x01deda, 0x01df32, 0x01df4a, 0x01df94, 0x01dfcc, 0x01dfe4
; Dit record koppelt uitsluitend de nieuwe afweerdelen van de grotere C-continuation aan de nieuwe 9.172 vergelijkingen. De bestaande release/catch/normal-delen staan bij het legacy keeperrecord. Callers 1c478/1c4ac/1c858 schrijven 1cbd0 en keren met RTS terug; 1c5fe/1c62c/1c97c springen dezelfde update naar 1cbd0. Recoil tekent body en grondschaduw vóór beweging; get-up eindigt via de echte state9-dispatch. De interne staart 1dff4 ontvangt D0 uit 4ea8, identiek aan het eerder opgeslagen +5e-woord; een willekeurige losse ingang 1dff4 blijft zonder expliciet D0-contract extern.
; Validation: build/pwrgoal/keeper-deflect/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c45a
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

; Code interval begins at 0x01c5e0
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

; Code interval begins at 0x01c83a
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

; Code interval begins at 0x01c964
01C964: 4A2E0037                 tst.b   ($37,A6)
01C968: 6716                     beq     $1c980
01C96A: 3F3C006F                 move.w  #$6f, -(A7)
01C96E: 4EB81886                 jsr     $1886.w
01C972: 548F                     addq.l  #2, A7
01C974: 422E0032                 clr.b   ($32,A6)
01C978: 4EBA4CB4                 jsr     ($4cb4,PC) ; ($2162e)
01C97C: 60000252                 bra     $1cbd0

; Code interval begins at 0x01cbd0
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

; Code interval begins at 0x01cd94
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
