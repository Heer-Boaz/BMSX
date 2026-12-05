; Keeperduik: oorspronkelijke vangst, afweer, opstaan en held-state13
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01cace, 0x01cb66, 0x01cbbc, 0x01cc36, 0x01cc52, 0x01cc6e, 0x01cc90, 0x01cce6, 0x01cd94, 0x01cdb4, 0x01cdc8, 0x01cddc, 0x01ce02, 0x01ce38, 0x01ce72, 0x01ceb0, 0x01cecc, 0x01cee4, 0x01cf08, 0x01cf1a
; Dit record dekt uitsluitend de M9-uitbreiding van de grotere C-continuation. De code op1ce90..1ceb0 is een offsettabel en valt buiten de coderanges. Alle nieuwe ingangen gebruiken A2=actor, A6=58-byte context en A5=410000; geen verborgen inkomende D-registers. De catch-lus tekent bal/body/schaduw vóór contact en beweging. Een gevangen bal gaat bij teller30 dezelfde interval naar1ceb0, zodat beide spriteparen en de schaduw behouden blijven. Een gemiste vangst bewaart1cd94 en keert eerst met RTS terug. De alternatieve afweerbranch gaat dezelfde interval naar1cd94. Terminale get-up vraagt echte state9 of encoded held-state13 aan;1cace verplaatst de dragende keeper21 updates voordat state13 wordt aangevraagd. De bestaande release- en gewone low-catch-scopes houden hun eigen rapporten.
; Validation: build/pwrgoal/keeper-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01cace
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

; Code interval begins at 0x01cc36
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

; ROM DATA 0x01ce90..0x01ceb0 exclusive: Acht X/Y-offsetparen voor balpositie tijdens de oorspronkelijke duikvangst
; SHA256 b36507972656c315ed0ac18b064a3238586ceca63ba25e286b34d3a3fcf7ebda
01CE90: 00C0000000C000C0000000C0FF4000C0 dc.w $00C0, $0000, $00C0, $00C0, $0000, $00C0, $FF40, $00C0
01CEA0: FF400000FF40FF400000FF4000C0FF40 dc.w $FF40, $0000, $FF40, $FF40, $0000, $FF40, $00C0, $FF40
