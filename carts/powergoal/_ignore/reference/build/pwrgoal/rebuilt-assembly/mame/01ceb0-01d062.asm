01CEB0: 3F3C 006D           move.w  #$6d, -(A7)
01CEB4: 4EB8 1886           jsr     $1886.w
01CEB8: 548F                addq.l  #2, A7
01CEBA: 426A 000A           clr.w   ($a,A2)
01CEBE: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CEC4: 426A 005A           clr.w   ($5a,A2)
01CEC8: 4EBA 3E62           jsr     ($3e62,PC) ; ($20d2c)
01CECC: 426A 0004           clr.w   ($4,A2)
01CED0: 4EBA 5B8A           jsr     ($5b8a,PC) ; ($22a5c)
01CED4: 4EBA 5AC0           jsr     ($5ac0,PC) ; ($22996)
01CED8: 6B0A                bmi     $1cee4
01CEDA: 257C 0001 CECC 00DE move.l  #$1cecc, ($de,A2)
01CEE2: 4E75                rts
01CEE4: 302A 0006           move.w  ($6,A2), D0
01CEE8: 6A02                bpl     $1ceec
01CEEA: 4440                neg.w   D0
01CEEC: 0640 0100           addi.w  #$100, D0
01CEF0: 4EBA 5D14           jsr     ($5d14,PC) ; ($22c06)
01CEF4: 6B00 FBD8           bmi     $1cace
01CEF8: 257C 0001 E60A 00DE move.l  #$1e60a, ($de,A2)
01CF00: 157C 000D 00DE      move.b  #$d, ($de,A2)
01CF06: 4E75                rts
01CF08: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CF0E: 426A 005A           clr.w   ($5a,A2)
01CF12: 4EBA 38EC           jsr     ($38ec,PC) ; ($20800)
01CF16: 422E 0032           clr.b   ($32,A6)
01CF1A: 4A2E 0036           tst.b   ($36,A6)
01CF1E: 671C                beq     $1cf3c
01CF20: 426A 000A           clr.w   ($a,A2)
01CF24: 082D 0000 8115      btst    #$0, (-$7eeb,A5)
01CF2A: 670E                beq     $1cf3a
01CF2C: 303C 0000           move.w  #$0, D0
01CF30: 4CAA 001C 0006      movem.w ($6,A2), D2-D4
01CF36: 4EB8 52BE           jsr     $52be.w
01CF3A: 6012                bra     $1cf4e
01CF3C: 41FA 58D8           lea     ($58d8,PC) ; ($22816), A0
01CF40: 41E8 000A           lea     ($a,A0), A0
01CF44: 302E 0012           move.w  ($12,A6), D0
01CF48: 3570 0200 000A      move.w  (A0,D0.w*2), ($a,A2)
01CF4E: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
01CF54: 4EB8 4580           jsr     $4580.w
01CF58: 4EB8 4716           jsr     $4716.w
01CF5C: 203C 0000 03D5      move.l  #$3d5, D0
01CF62: 4EB9 0000 3220      jsr     $3220.l
01CF68: 4EBA 4464           jsr     ($4464,PC) ; ($213ce)
01CF6C: 6A12                bpl     $1cf80
01CF6E: 3F3C 006F           move.w  #$6f, -(A7)
01CF72: 4EB8 1886           jsr     $1886.w
01CF76: 548F                addq.l  #2, A7
01CF78: 4EBA 47F6           jsr     ($47f6,PC) ; ($21770)
01CF7C: 4EBA 46B0           jsr     ($46b0,PC) ; ($2162e)
01CF80: 4EBA 48F0           jsr     ($48f0,PC) ; ($21872)
01CF84: 302A 005E           move.w  ($5e,A2), D0
01CF88: 322E 0026           move.w  ($26,A6), D1
01CF8C: 4EBA 64BA           jsr     ($64ba,PC) ; ($23448)
01CF90: 4EB9 0001 6F6E      jsr     $16f6e.l
01CF96: 0C6E 001E 0012      cmpi.w  #$1e, ($12,A6)
01CF9C: 6500 0006           bcs     $1cfa4
01CFA0: 6000 FDF2           bra     $1cd94
01CFA4: 4EBA 59F0           jsr     ($59f0,PC) ; ($22996)
01CFA8: 0C6E 001E 0012      cmpi.w  #$1e, ($12,A6)
01CFAE: 6C06                bge     $1cfb6
01CFB0: 526E 0012           addq.w  #1, ($12,A6)
01CFB4: 6006                bra     $1cfbc
01CFB6: 3D7C 001E 0012      move.w  #$1e, ($12,A6)
01CFBC: 257C 0001 CF1A 00DE move.l  #$1cf1a, ($de,A2)
01CFC4: 4E75                rts
01CFC6: 4EBA 454C           jsr     ($454c,PC) ; ($21514)
01CFCA: 357C FFFF 0058      move.w  #$ffff, ($58,A2)
01CFD0: 426A 005A           clr.w   ($5a,A2)
01CFD4: 41FA 5806           lea     ($5806,PC) ; ($227dc), A0
01CFD8: 41E8 000A           lea     ($a,A0), A0
01CFDC: 302E 0012           move.w  ($12,A6), D0
01CFE0: 3570 0200 000A      move.w  (A0,D0.w*2), ($a,A2)
01CFE6: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
01CFEC: 4EB8 4580           jsr     $4580.w
01CFF0: 4EB8 4716           jsr     $4716.w
01CFF4: 203C 0000 03D5      move.l  #$3d5, D0
01CFFA: 4EB9 0000 3220      jsr     $3220.l
01D000: 4EBA 43A8           jsr     ($43a8,PC) ; ($213aa)
01D004: 6A12                bpl     $1d018
01D006: 3F3C 006F           move.w  #$6f, -(A7)
01D00A: 4EB8 1886           jsr     $1886.w
01D00E: 548F                addq.l  #2, A7
01D010: 4EBA 475E           jsr     ($475e,PC) ; ($21770)
01D014: 4EBA 4618           jsr     ($4618,PC) ; ($2162e)
01D018: 302A 005E           move.w  ($5e,A2), D0
01D01C: 322E 0026           move.w  ($26,A6), D1
01D020: 4EBA 6426           jsr     ($6426,PC) ; ($23448)
01D024: 4EB9 0001 6F6E      jsr     $16f6e.l
01D02A: 0C6E 0018 0012      cmpi.w  #$18, ($12,A6)
01D030: 651E                bcs     $1d050
01D032: 426A 000A           clr.w   ($a,A2)
01D036: 4A6D 0090           tst.w   ($90,A5)
01D03A: 6710                beq     $1d04c
01D03C: 357C 0001 00E2      move.w  #$1, ($e2,A2)
01D042: 257C 0001 D04C 00DE move.l  #$1d04c, ($de,A2)
01D04A: 4E75                rts
01D04C: 6000 FD46           bra     $1cd94
01D050: 4EBA 5890           jsr     ($5890,PC) ; ($228e2)
01D054: 526E 0012           addq.w  #1, ($12,A6)
01D058: 257C 0001 CFD4 00DE move.l  #$1cfd4, ($de,A2)
01D060: 4E75                rts
