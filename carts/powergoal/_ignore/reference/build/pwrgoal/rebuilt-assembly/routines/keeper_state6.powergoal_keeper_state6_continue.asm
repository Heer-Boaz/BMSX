; State6: oorspronkelijke eigenaar volgen, contact met liveA3, callback en volledig bezit-herstel
; C: logic/recovered_keeper_state6.c :: powergoal_keeper_state6_continue
; Contract: coroutine; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01d914, 0x01d96e, 0x01d9ec, 0x01da04, 0x01da12, 0x01da52, 0x01daac, 0x01dae2, 0x01db0c, 0x01db50, 0x01db68, 0x01db98, 0x01dba8, 0x01dbc4, 0x01dbda, 0x01dc02, 0x01dc18, 0x01dc46, 0x01dc62, 0x01dc96, 0x01dcce, 0x01dd1c, 0x01dd26, 0x01dd62, 0x01dd7e
; Complete bounded state6 coroutine and reached1d914 recovery tail. A2actor/A6context/A5globals; saved liveA3 holds the opponent across claim2b22a and original yields. Close distance saves1dc02 and really RTS before ownership changes. STOP victim task; claim; sequence21f14; six victim21380 calls from initialized ordinary sequence; at index2 pendingbit2/+82, RESUME then b8a request then6c. End packs0501d914, does not run recovery until next dispatch. Recovery ends in true packed0d01e60a, or delegates outside via0201cace to the separately proved original carrying routine. Own-owner branch packs0d01e600. Match/ball guards retain actual state1/2/9/10/12 requests and RTS. Event bodies are external; original integer/memory/animation/planning bytes execute in oracle.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01d914
01D914: 4A6D0090                 tst.w   ($90,A5)
01D918: 6754                     beq     $1d96e
01D91A: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01D920: 426A005A                 clr.w   ($5a,A2)
01D924: 4A6DFC48                 tst.w   (-$3b8,A5)
01D928: 660A                     bne     $1d934
01D92A: 257C000218AC00E6         move.l  #$218ac, ($e6,A2)
01D932: 601A                     bra     $1d94e
01D934: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01D93A: 660A                     bne     $1d946
01D93C: 257C000218BC00E6         move.l  #$218bc, ($e6,A2)
01D944: 6008                     bra     $1d94e
01D946: 257C000218CC00E6         move.l  #$218cc, ($e6,A2)
01D94E: 4EBA4F92                 jsr     ($4f92,PC) ; ($228e2)
01D952: 08AA00060001             bclr    #$6, ($1,A2)
01D958: 08AD00073B48             bclr    #$7, ($3b48,A5)
01D95E: 357C000100E2             move.w  #$1, ($e2,A2)
01D964: 257C0001D96E00DE         move.l  #$1d96e, ($de,A2)
01D96C: 4E75                     rts
01D96E: 3F3C001F                 move.w  #$1f, -(A7)
01D972: 4EB809E4                 jsr     $9e4.w
01D976: 544F                     addq.w  #2, A7
01D978: 303C0005                 move.w  #$5, D0
01D97C: 4EB85514                 jsr     $5514.w
01D980: 426A000A                 clr.w   ($a,A2)
01D984: 302A0006                 move.w  ($6,A2), D0
01D988: 4EBA527C                 jsr     ($527c,PC) ; ($22c06)
01D98C: 6A76                     bpl     $1da04
01D98E: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01D994: 426A005A                 clr.w   ($5a,A2)
01D998: 4A6DFC48                 tst.w   (-$3b8,A5)
01D99C: 660A                     bne     $1d9a8
01D99E: 257C00021F2400E6         move.l  #$21f24, ($e6,A2)
01D9A6: 601A                     bra     $1d9c2
01D9A8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01D9AE: 660A                     bne     $1d9ba
01D9B0: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01D9B8: 6008                     bra     $1d9c2
01D9BA: 257C00021F2C00E6         move.l  #$21f2c, ($e6,A2)
01D9C2: 4A6DFC48                 tst.w   (-$3b8,A5)
01D9C6: 660A                     bne     $1d9d2
01D9C8: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01D9D0: 601A                     bra     $1d9ec
01D9D2: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01D9D8: 660A                     bne     $1d9e4
01D9DA: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01D9E2: 6008                     bra     $1d9ec
01D9E4: 257C000226F000F6         move.l  #$226f0, ($f6,A2)
01D9EC: 4EBA5040                 jsr     ($5040,PC) ; ($22a2e)
01D9F0: 4EBA4EF0                 jsr     ($4ef0,PC) ; ($228e2)
01D9F4: 257C0001CACE00DE         move.l  #$1cace, ($de,A2)
01D9FC: 157C000200DE             move.b  #$2, ($de,A2)
01DA02: 4E75                     rts
01DA04: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01DA0A: 426A005A                 clr.w   ($5a,A2)
01DA0E: 4EBA3688                 jsr     ($3688,PC) ; ($21098)
01DA12: 426A0004                 clr.w   ($4,A2)
01DA16: 4EBA5044                 jsr     ($5044,PC) ; ($22a5c)
01DA1A: 4EBA4F7A                 jsr     ($4f7a,PC) ; ($22996)
01DA1E: 6B32                     bmi     $1da52
01DA20: 426D3B6A                 clr.w   ($3b6a,A5)
01DA24: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01DA2A: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01DA30: 302A000A                 move.w  ($a,A2), D0
01DA34: 06400040                 addi.w  #$40, D0
01DA38: 3B403B52                 move.w  D0, ($3b52,A5)
01DA3C: 302A00EC                 move.w  ($ec,A2), D0
01DA40: 41FA0CEA                 lea     ($cea,PC) ; ($1e72c), A0
01DA44: 4EBA2294                 jsr     ($2294,PC) ; ($1fcda)
01DA48: 257C0001DA1200DE         move.l  #$1da12, ($de,A2)
01DA50: 4E75                     rts
01DA52: 257C0001E60A00DE         move.l  #$1e60a, ($de,A2)
01DA5A: 157C000D00DE             move.b  #$d, ($de,A2)
01DA60: 4E75                     rts

; Code interval begins at 0x01daac
01DAAC: 08920007                 bclr    #$7, (A2)
01DAB0: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01DAB6: 426A005A                 clr.w   ($5a,A2)
01DABA: 08920005                 bclr    #$5, (A2)
01DABE: 266D1B8A                 movea.l ($1b8a,A5), A3
01DAC2: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DAC8: 906A0006                 sub.w   ($6,A2), D0
01DACC: 926A0008                 sub.w   ($8,A2), D1
01DAD0: 4EB84DCE                 jsr     $4dce.w
01DAD4: 3D40000A                 move.w  D0, ($a,A6)
01DAD8: 06000010                 addi.b  #$10, D0
01DADC: EA48                     lsr.w   #5, D0
01DADE: 354000EC                 move.w  D0, ($ec,A2)
01DAE2: 102D8115                 move.b  (-$7eeb,A5), D0
01DAE6: 02000007                 andi.b  #$7, D0
01DAEA: 6620                     bne     $1db0c
01DAEC: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DAF2: 906A0006                 sub.w   ($6,A2), D0
01DAF6: 926A0008                 sub.w   ($8,A2), D1
01DAFA: 4EB84DCE                 jsr     $4dce.w
01DAFE: 3D40000A                 move.w  D0, ($a,A6)
01DB02: 06000010                 addi.b  #$10, D0
01DB06: EA48                     lsr.w   #5, D0
01DB08: 354000EC                 move.w  D0, ($ec,A2)
01DB0C: 4A6DFC48                 tst.w   (-$3b8,A5)
01DB10: 660A                     bne     $1db1c
01DB12: 257C0002193000E6         move.l  #$21930, ($e6,A2)
01DB1A: 601A                     bra     $1db36
01DB1C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01DB22: 660A                     bne     $1db2e
01DB24: 257C0002195C00E6         move.l  #$2195c, ($e6,A2)
01DB2C: 6008                     bra     $1db36
01DB2E: 257C0002198800E6         move.l  #$21988, ($e6,A2)
01DB36: 4EBA4DAA                 jsr     ($4daa,PC) ; ($228e2)
01DB3A: 4A6D0090                 tst.w   ($90,A5)
01DB3E: 6710                     beq     $1db50
01DB40: 357C000100E2             move.w  #$1, ($e2,A2)
01DB46: 257C0001DB5000DE         move.l  #$1db50, ($de,A2)
01DB4E: 4E75                     rts
01DB50: 082D00053B48             btst    #$5, ($3b48,A5)
01DB56: 6710                     beq     $1db68
01DB58: 357C000C00E2             move.w  #$c, ($e2,A2)
01DB5E: 257C0001DB6800DE         move.l  #$1db68, ($de,A2)
01DB66: 4E75                     rts
01DB68: 082D00043B48             btst    #$4, ($3b48,A5)
01DB6E: 6738                     beq     $1dba8
01DB70: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DB76: 4EBA508E                 jsr     ($508e,PC) ; ($22c06)
01DB7A: 6B2C                     bmi     $1dba8
01DB7C: 4EBA536C                 jsr     ($536c,PC) ; ($22eea)
01DB80: 0C2E00480003             cmpi.b  #$48, ($3,A6)
01DB86: 6610                     bne     $1db98
01DB88: 357C000A00E2             move.w  #$a, ($e2,A2)
01DB8E: 257C0001DB9800DE         move.l  #$1db98, ($de,A2)
01DB96: 4E75                     rts
01DB98: 357C000200E2             move.w  #$2, ($e2,A2)
01DB9E: 257C0001DBA800DE         move.l  #$1dba8, ($de,A2)
01DBA6: 4E75                     rts
01DBA8: 266D1B8A                 movea.l ($1b8a,A5), A3
01DBAC: 082B00060001             btst    #$6, ($1,A3)
01DBB2: 6610                     bne     $1dbc4
01DBB4: 357C000100E2             move.w  #$1, ($e2,A2)
01DBBA: 257C0001DBC400DE         move.l  #$1dbc4, ($de,A2)
01DBC2: 4E75                     rts
01DBC4: 4A6D0090                 tst.w   ($90,A5)
01DBC8: 6710                     beq     $1dbda
01DBCA: 357C000100E2             move.w  #$1, ($e2,A2)
01DBD0: 257C0001DBDA00DE         move.l  #$1dbda, ($de,A2)
01DBD8: 4E75                     rts
01DBDA: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DBE0: 906A0006                 sub.w   ($6,A2), D0
01DBE4: 926A0008                 sub.w   ($8,A2), D1
01DBE8: 4EB84EA8                 jsr     $4ea8.w
01DBEC: 3540005E                 move.w  D0, ($5e,A2)
01DBF0: 0C410080                 cmpi.w  #$80, D1
01DBF4: 6C00016C                 bge     $1dd62
01DBF8: 257C0001DC0200DE         move.l  #$1dc02, ($de,A2)
01DC00: 4E75                     rts
01DC02: 4A6D0090                 tst.w   ($90,A5)
01DC06: 6710                     beq     $1dc18
01DC08: 357C000100E2             move.w  #$1, ($e2,A2)
01DC0E: 257C0001DC1800DE         move.l  #$1dc18, ($de,A2)
01DC16: 4E75                     rts
01DC18: 426A0004                 clr.w   ($4,A2)
01DC1C: 266D1B8A                 movea.l ($1b8a,A5), A3
01DC20: B5CB                     cmpa.l  A3, A2
01DC22: 6622                     bne     $1dc46
01DC24: 3F3C001F                 move.w  #$1f, -(A7)
01DC28: 4EB809E4                 jsr     $9e4.w
01DC2C: 544F                     addq.w  #2, A7
01DC2E: 303C0005                 move.w  #$5, D0
01DC32: 4EB85514                 jsr     $5514.w
01DC36: 257C0001E60000DE         move.l  #$1e600, ($de,A2)
01DC3E: 157C000D00DE             move.b  #$d, ($de,A2)
01DC44: 4E75                     rts
01DC46: E9D301C1                 bfextu  (A3) {7:1}, D0; (2+)
01DC4A: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01DC4E: 9240                     sub.w   D0, D1
01DC50: 6610                     bne     $1dc62
01DC52: 357C000100E2             move.w  #$1, ($e2,A2)
01DC58: 257C0001DC6200DE         move.l  #$1dc62, ($de,A2)
01DC60: 4E75                     rts
01DC62: 08AB00060001             bclr    #$6, ($1,A3)
01DC68: 3F2B0022                 move.w  ($22,A3), -(A7)
01DC6C: 4EB809E4                 jsr     $9e4.w
01DC70: 544F                     addq.w  #2, A7
01DC72: 4EB90002B22A             jsr     $2b22a.l
01DC78: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01DC7E: 08AD00033B48             bclr    #$3, ($3b48,A5)
01DC84: 376A00080008             move.w  ($8,A2), ($8,A3)
01DC8A: 376A005E005E             move.w  ($5e,A2), ($5e,A3)
01DC90: 062B0080005F             addi.b  #-$80, ($5f,A3)
01DC96: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01DC9C: 426A005A                 clr.w   ($5a,A2)
01DCA0: 4A6DFC48                 tst.w   (-$3b8,A5)
01DCA4: 660A                     bne     $1dcb0
01DCA6: 257C00021F1400E6         move.l  #$21f14, ($e6,A2)
01DCAE: 601A                     bra     $1dcca
01DCB0: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01DCB6: 660A                     bne     $1dcc2
01DCB8: 257C00021F1400E6         move.l  #$21f14, ($e6,A2)
01DCC0: 6008                     bra     $1dcca
01DCC2: 257C00021F1400E6         move.l  #$21f14, ($e6,A2)
01DCCA: 422E0034                 clr.b   ($34,A6)
01DCCE: 4EBA4C12                 jsr     ($4c12,PC) ; ($228e2)
01DCD2: 6B52                     bmi     $1dd26
01DCD4: 0C6A00020058             cmpi.w  #$2, ($58,A2)
01DCDA: 6C04                     bge     $1dce0
01DCDC: 4EBA36A2                 jsr     ($36a2,PC) ; ($21380)
01DCE0: 0C6A00020058             cmpi.w  #$2, ($58,A2)
01DCE6: 6634                     bne     $1dd1c
01DCE8: 4A2E0034                 tst.b   ($34,A6)
01DCEC: 662E                     bne     $1dd1c
01DCEE: 08EB0002003D             bset    #$2, ($3d,A3)
01DCF4: 274A0082                 move.l  A2, ($82,A3)
01DCF8: 3F2B0022                 move.w  ($22,A3), -(A7)
01DCFC: 4EB80A36                 jsr     $a36.w
01DD00: 544F                     addq.w  #2, A7
01DD02: 3F2B0022                 move.w  ($22,A3), -(A7)
01DD06: 4EB80B8A                 jsr     $b8a.w
01DD0A: 544F                     addq.w  #2, A7
01DD0C: 3F3C006C                 move.w  #$6c, -(A7)
01DD10: 4EB81886                 jsr     $1886.w
01DD14: 548F                     addq.l  #2, A7
01DD16: 062E00010034             addi.b  #$1, ($34,A6)
01DD1C: 257C0001DCCE00DE         move.l  #$1dcce, ($de,A2)
01DD24: 4E75                     rts
01DD26: 08120000                 btst    #$0, (A2)
01DD2A: 6708                     beq     $1dd34
01DD2C: 08ED00063B48             bset    #$6, ($3b48,A5)
01DD32: 6006                     bra     $1dd3a
01DD34: 08AD00063B48             bclr    #$6, ($3b48,A5)
01DD3A: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01DD40: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01DD46: 3B7C01003B52             move.w  #$100, ($3b52,A5)
01DD4C: 08ED00033B48             bset    #$3, ($3b48,A5)
01DD52: 257C0001D91400DE         move.l  #$1d914, ($de,A2)
01DD5A: 157C000500DE             move.b  #$5, ($de,A2)
01DD60: 4E75                     rts
01DD62: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01DD68: 4EBA4E74                 jsr     ($4e74,PC) ; ($22bde)
01DD6C: 6A10                     bpl     $1dd7e
01DD6E: 357C000900E2             move.w  #$9, ($e2,A2)
01DD74: 257C0001DD7E00DE         move.l  #$1dd7e, ($de,A2)
01DD7C: 4E75                     rts
01DD7E: 302A005E                 move.w  ($5e,A2), D0
01DD82: 322B0042                 move.w  ($42,A3), D1
01DD86: 5041                     addq.w  #8, D1
01DD88: 4EBA56BE                 jsr     ($56be,PC) ; ($23448)
01DD8C: 257C0001DAE200DE         move.l  #$1dae2, ($de,A2)
01DD94: 4E75                     rts

; ROM DATA 0x021f14..0x021f24 exclusive: Three duration/base pairs2:21fa,2:2202,16:220a plus zero sentinel;23 normal table draws,24 initialized interpreter intervals including terminator.
; SHA256 ec5bf5a65c1eb3e74f2f492bf9380bea3f66460acd96e5d151cabaf9a40e2bc8
021F14: 000221FA000222020010220A00000000 dc.w $0002, $21FA, $0002, $2202, $0010, $220A, $0000, $0000

; ROM DATA 0x021930..0x0219b4 exclusive: Three ready body tables, one for each original LOD class.
; SHA256 238e285a546a5d7de734ad0145834ff2bc36cf019cc43bee35091bd1cd78e0df
021930: 00011DAD00011DB500011DBD00011DC5 dc.w $0001, $1DAD, $0001, $1DB5, $0001, $1DBD, $0001, $1DC5
021940: 00011DCD00011DD500011DDD00011DE5 dc.w $0001, $1DCD, $0001, $1DD5, $0001, $1DDD, $0001, $1DE5
021950: 00011DED00011DF5FFFFFFFF00011EA9 dc.w $0001, $1DED, $0001, $1DF5, $FFFF, $FFFF, $0001, $1EA9
021960: 00011EB100011EB900011EC100011EC9 dc.w $0001, $1EB1, $0001, $1EB9, $0001, $1EC1, $0001, $1EC9
021970: 00011ED100011ED900011EE100011EE9 dc.w $0001, $1ED1, $0001, $1ED9, $0001, $1EE1, $0001, $1EE9
021980: 00011EF1FFFFFFFF000121240001212C dc.w $0001, $1EF1, $FFFF, $FFFF, $0001, $2124, $0001, $212C
021990: 000121340001213C000121440001214C dc.w $0001, $2134, $0001, $213C, $0001, $2144, $0001, $214C
0219A0: 000121540001215C000121640001216C dc.w $0001, $2154, $0001, $215C, $0001, $2164, $0001, $216C
0219B0: FFFFFFFF                         dc.w $FFFF, $FFFF

; ROM DATA 0x0218ac..0x0218dc exclusive: Standingbody tables on match-state conflict.
; SHA256 461ba4d8852c58ef16fa7feaab27b7b1ebaa39ce88bd76530e8da8312ed2e6fa
0218AC: 000F1D17000F1D1F000F1D27FFFFFFFF dc.w $000F, $1D17, $000F, $1D1F, $000F, $1D27, $FFFF, $FFFF
0218BC: 000F1E91000F1E99000F1EA1FFFFFFFF dc.w $000F, $1E91, $000F, $1E99, $000F, $1EA1, $FFFF, $FFFF
0218CC: 000A2054000A205C000A2064FFFFFFFF dc.w $000A, $2054, $000A, $205C, $000A, $2064, $FFFF, $FFFF

; ROM DATA 0x021f24..0x021f34 exclusive: Two existing held-ball body tables for outside recovery.
; SHA256 ef4e343b1832046e14c1291749cc970fac10383aaa9898e3643d372345ce5b1b
021F24: 00281FA7FFFFFFFF00281FA7FFFFFFFF dc.w $0028, $1FA7, $FFFF, $FFFF, $0028, $1FA7, $FFFF, $FFFF

; ROM DATA 0x0226f0..0x0226f2 exclusive: Direction-adjusted hand-ball base for outside recovery.
; SHA256 3612ddaf46e149a4f583faf0face846585148f59e0ce2645594df83b5dc807e8
0226F0: 2321                             dc.w $2321

; ROM DATA 0x022528..0x0225d0 exclusive: Six plain body recovery tables selected by21098; each28 bytes.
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

; ROM DATA 0x022794..0x0227dc exclusive: Six frame-indexed plain ball-overlay tables selected by21098; each12 bytes.
; SHA256 d7d7f8a1189bec22a5be45be3954a005bbeac530fb78931c48317de5f9af1b38
022794: 23D523D623D723D823D923DA23DB23DC dc.w $23D5, $23D6, $23D7, $23D8, $23D9, $23DA, $23DB, $23DC
0227A4: 23DD23DE23DF23E023E123E223E323E4 dc.w $23DD, $23DE, $23DF, $23E0, $23E1, $23E2, $23E3, $23E4
0227B4: 23E523E623E723E823E923EA23EB23EC dc.w $23E5, $23E6, $23E7, $23E8, $23E9, $23EA, $23EB, $23EC
0227C4: 23ED23EE23EF23F023F123F223F323F4 dc.w $23ED, $23EE, $23EF, $23F0, $23F1, $23F2, $23F3, $23F4
0227D4: 23F523F623F723F8                 dc.w $23F5, $23F6, $23F7, $23F8
