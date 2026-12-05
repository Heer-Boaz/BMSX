; State10 tijdens doelpunt: originele body/contact, planners en echte wachtlus
; C: logic/recovered_keeper_state6.c :: powergoal_keeper_state10_continue
; Contract: coroutine; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01e006, 0x01e018, 0x01e066, 0x01e07c, 0x01e0c0, 0x01e0e0, 0x01e0fa, 0x01e134, 0x01e176
; Separately reached complete state10 program. Clear flags5/7 and reset only at1e006; each1e018 draws release_recovery using ADD.B16 thenLSR.W of actor70, then original213aa contact/claim. Exact shot position1400..1c00, plan48 and signed lofted mode/speed/timer/distance guards retained. Real requested states7/2/1/5 or packed0501d914 leave via true RTS. With matchstate2 and no other guard, save1e018 repeatedly; there is no invented end timer. Original registered keepercallback1bedc later enters1bdf8 unless actor3d bit0 takes55e0. That controller interruption is external and separately captured.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01e006
01E006: 357CFFFF0058             move.w  #$ffff, ($58,A2)
01E00C: 426A005A                 clr.w   ($5a,A2)
01E010: 08920005                 bclr    #$5, (A2)
01E014: 08920007                 bclr    #$7, (A2)
01E018: 4A6DFC48                 tst.w   (-$3b8,A5)
01E01C: 660A                     bne     $1e028
01E01E: 257C0002189400E6         move.l  #$21894, ($e6,A2)
01E026: 601A                     bra     $1e042
01E028: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
01E02E: 660A                     bne     $1e03a
01E030: 257C0002189C00E6         move.l  #$2189c, ($e6,A2)
01E038: 6008                     bra     $1e042
01E03A: 257C000218A400E6         move.l  #$218a4, ($e6,A2)
01E042: 302A0070                 move.w  ($70,A2), D0
01E046: 06000010                 addi.b  #$10, D0
01E04A: EA48                     lsr.w   #5, D0
01E04C: 354000EC                 move.w  D0, ($ec,A2)
01E050: 4EBA4890                 jsr     ($4890,PC) ; ($228e2)
01E054: 4EBA3354                 jsr     ($3354,PC) ; ($213aa)
01E058: 6A0C                     bpl     $1e066
01E05A: 4EB90002B22A             jsr     $2b22a.l
01E060: 1B7C00FF015D             move.b  #$ff, ($15d,A5)
01E066: 4A2E0035                 tst.b   ($35,A6)
01E06A: 6710                     beq     $1e07c
01E06C: 357C000700E2             move.w  #$7, ($e2,A2)
01E072: 257C0001E07C00DE         move.l  #$1e07c, ($de,A2)
01E07A: 4E75                     rts
01E07C: 082D00043B48             btst    #$4, ($3b48,A5)
01E082: 673C                     beq     $1e0c0
01E084: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E08A: 4EBA4B7A                 jsr     ($4b7a,PC) ; ($22c06)
01E08E: 6B0000E6                 bmi     $1e176
01E092: 302D3B4E                 move.w  ($3b4e,A5), D0
01E096: 6A02                     bpl     $1e09a
01E098: 4440                     neg.w   D0
01E09A: 0C401400                 cmpi.w  #$1400, D0
01E09E: 650000D6                 bcs     $1e176
01E0A2: 4EBA4E46                 jsr     ($4e46,PC) ; ($22eea)
01E0A6: 0C2E00480003             cmpi.b  #$48, ($3,A6)
01E0AC: 670000C8                 beq     $1e176
01E0B0: 357C000200E2             move.w  #$2, ($e2,A2)
01E0B6: 257C0001E0C000DE         move.l  #$1e0c0, ($de,A2)
01E0BE: 4E75                     rts
01E0C0: 082D00053B48             btst    #$5, ($3b48,A5)
01E0C6: 6632                     bne     $1e0fa
01E0C8: 082A00060001             btst    #$6, ($1,A2)
01E0CE: 6710                     beq     $1e0e0
01E0D0: 257C0001D91400DE         move.l  #$1d914, ($de,A2)
01E0D8: 157C000500DE             move.b  #$5, ($de,A2)
01E0DE: 4E75                     rts
01E0E0: 0C6D00020090             cmpi.w  #$2, ($90,A5)
01E0E6: 6700008E                 beq     $1e176
01E0EA: 357C000100E2             move.w  #$1, ($e2,A2)
01E0F0: 257C0001E0FA00DE         move.l  #$1e0fa, ($de,A2)
01E0F8: 4E75                     rts
01E0FA: 4EBA4B20                 jsr     ($4b20,PC) ; ($22c1c)
01E0FE: 48AE00030006             movem.w D0-D1, ($6,A6)
01E104: 0C2E00FF0003             cmpi.b  #-$1, ($3,A6)
01E10A: 6728                     beq     $1e134
01E10C: 0C2E00100003             cmpi.b  #$10, ($3,A6)
01E112: 6D20                     blt     $1e134
01E114: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E11A: 4EBA4AEA                 jsr     ($4aea,PC) ; ($22c06)
01E11E: 6B14                     bmi     $1e134
01E120: 4EBA50AC                 jsr     ($50ac,PC) ; ($231ce)
01E124: 357C000200E2             move.w  #$2, ($e2,A2)
01E12A: 257C0001E13400DE         move.l  #$1e134, ($de,A2)
01E132: 4E75                     rts
01E134: 0C6D00203B6A             cmpi.w  #$20, ($3b6a,A5)
01E13A: 6C3A                     bge     $1e176
01E13C: 4A6D1B88                 tst.w   ($1b88,A5)
01E140: 6A34                     bpl     $1e176
01E142: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E148: 4EBA4A94                 jsr     ($4a94,PC) ; ($22bde)
01E14C: 6B28                     bmi     $1e176
01E14E: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01E154: 906A0006                 sub.w   ($6,A2), D0
01E158: 926A0008                 sub.w   ($8,A2), D1
01E15C: 4EB84EA8                 jsr     $4ea8.w
01E160: 0C410600                 cmpi.w  #$600, D1
01E164: 6E10                     bgt     $1e176
01E166: 357C000500E2             move.w  #$5, ($e2,A2)
01E16C: 257C0001E17600DE         move.l  #$1e176, ($de,A2)
01E174: 4E75                     rts
01E176: 257C0001E01800DE         move.l  #$1e018, ($de,A2)
01E17E: 4E75                     rts

; ROM DATA 0x021894..0x0218ac exclusive: Three existing release_recovery body tables; no new animation format.
; SHA256 5f49073f4924b283c54f0a14c35c87337067930eee4f44b1e6a467f3b5064166
021894: 000A1E51FFFFFFFF000A1F29FFFFFFFF dc.w $000A, $1E51, $FFFF, $FFFF, $000A, $1F29, $FFFF, $FFFF
0218A4: 000A21E8FFFFFFFF                 dc.w $000A, $21E8, $FFFF, $FFFF
