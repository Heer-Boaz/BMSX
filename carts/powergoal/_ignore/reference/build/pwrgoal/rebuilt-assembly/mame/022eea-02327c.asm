022EEA: 422E 0037      clr.b   ($37,A6)
022EEE: 422E 0033      clr.b   ($33,A6)
022EF2: 422E 0036      clr.b   ($36,A6)
022EF6: 4EB8 4EF4      jsr     $4ef4.w
022EFA: 650E           bcs     $22f0a
022EFC: 4EBA 0508      jsr     ($508,PC) ; ($23406)
022F00: 6A08           bpl     $22f0a
022F02: 1D7C 0048 0003 move.b  #$48, ($3,A6)
022F08: 4E75           rts
022F0A: 48AE 0003 0016 movem.w D0-D1, ($16,A6)
022F10: 0C6D 0010 3B74 cmpi.w  #$10, ($3b74,A5)
022F16: 6C06           bge     $22f1e
022F18: 1D7C 0001 0036 move.b  #$1, ($36,A6)
022F1E: 0C6D 0150 3B52 cmpi.w  #$150, ($3b52,A5)
022F24: 6D04           blt     $22f2a
022F26: 422E 0036      clr.b   ($36,A6)
022F2A: 48E7 2000      movem.l D2, -(A7)
022F2E: 3400           move.w  D0, D2
022F30: 6A02           bpl     $22f34
022F32: 4442           neg.w   D2
022F34: 0C42 1800      cmpi.w  #$1800, D2
022F38: 640C           bcc     $22f46
022F3A: 1D7C 0048 0003 move.b  #$48, ($3,A6)
022F40: 4CDF 0004      movem.l (A7)+, D2
022F44: 4E75           rts
022F46: 0C42 1C00      cmpi.w  #$1c00, D2
022F4A: 650A           bcs     $22f56
022F4C: 4EBA 04B8      jsr     ($4b8,PC) ; ($23406)
022F50: 48AE 0003 0016 movem.w D0-D1, ($16,A6)
022F56: 0C41 1580      cmpi.w  #$1580, D1
022F5A: 650C           bcs     $22f68
022F5C: 1D7C 0048 0003 move.b  #$48, ($3,A6)
022F62: 4CDF 0004      movem.l (A7)+, D2
022F66: 4E75           rts
022F68: 0C41 0A80      cmpi.w  #$a80, D1
022F6C: 640C           bcc     $22f7a
022F6E: 1D7C 0048 0003 move.b  #$48, ($3,A6)
022F74: 4CDF 0004      movem.l (A7)+, D2
022F78: 4E75           rts
022F7A: 4CDF 0004      movem.l (A7)+, D2
022F7E: 906A 0006      sub.w   ($6,A2), D0
022F82: 926A 0008      sub.w   ($8,A2), D1
022F86: 4EB8 4EA8      jsr     $4ea8.w
022F8A: 3540 005E      move.w  D0, ($5e,A2)
022F8E: 3D41 001C      move.w  D1, ($1c,A6)
022F92: 4CAE 0003 0016 movem.w ($16,A6), D0-D1
022F98: 906D 3B4E      sub.w   ($3b4e,A5), D0
022F9C: 926D 3B50      sub.w   ($3b50,A5), D1
022FA0: 4EB8 4EA8      jsr     $4ea8.w
022FA4: 7000           moveq   #$0, D0
022FA6: 3001           move.w  D1, D0
022FA8: 4A6D 3B6A      tst.w   ($3b6a,A5)
022FAC: 6704           beq     $22fb2
022FAE: 80ED 3B6A      divu.w  ($3b6a,A5), D0
022FB2: 3D40 001E      move.w  D0, ($1e,A6)
022FB6: 4A2D 3BCA      tst.b   ($3bca,A5)
022FBA: 6722           beq     $22fde
022FBC: 4A2E 0036      tst.b   ($36,A6)
022FC0: 661C           bne     $22fde
022FC2: 4EBA 0176      jsr     ($176,PC) ; ($2313a)
022FC6: 4CAE 0003 0016 movem.w ($16,A6), D0-D1
022FCC: 4EBA FC10      jsr     (-$3f0,PC) ; ($22bde)
022FD0: 6A08           bpl     $22fda
022FD2: 1D7C 0048 0003 move.b  #$48, ($3,A6)
022FD8: 4E75           rts
022FDA: 302E 001E      move.w  ($1e,A6), D0
022FDE: 7200           moveq   #$0, D1
022FE0: 322E 001C      move.w  ($1c,A6), D1
022FE4: 4A6A 0040      tst.w   ($40,A2)
022FE8: 6704           beq     $22fee
022FEA: 82EA 0040      divu.w  ($40,A2), D1
022FEE: 3D41 0020      move.w  D1, ($20,A6)
022FF2: B041           cmp.w   D1, D0
022FF4: 6D54           blt     $2304a
022FF6: 4EB8 4F84      jsr     $4f84.w
022FFA: 3D40 001A      move.w  D0, ($1a,A6)
022FFE: 0C40 01A0      cmpi.w  #$1a0, D0
023002: 6E04           bgt     $23008
023004: 7200           moveq   #$0, D1
023006: 6026           bra     $2302e
023008: 0440 0220      subi.w  #$220, D0
02300C: 0C40 01F0      cmpi.w  #$1f0, D0
023010: 6F04           ble     $23016
023012: 7200           moveq   #$0, D1
023014: 6018           bra     $2302e
023016: 41F9 0002 27DC lea     $227dc.l, A0
02301C: 41E8 000A      lea     ($a,A0), A0
023020: 7201           moveq   #$1, D1
023022: B050           cmp.w   (A0), D0
023024: 6D08           blt     $2302e
023026: 5241           addq.w  #1, D1
023028: 41E8 0002      lea     ($2,A0), A0
02302C: 60F4           bra     $23022
02302E: 3D41 0024      move.w  D1, ($24,A6)
023032: D26E 0020      add.w   ($20,A6), D1
023036: 302E 001E      move.w  ($1e,A6), D0
02303A: 9041           sub.w   D1, D0
02303C: 6D0C           blt     $2304a
02303E: 3D40 0022      move.w  D0, ($22,A6)
023042: 1D7C 0040 0003 move.b  #$40, ($3,A6)
023048: 4E75           rts
02304A: 302E 001E      move.w  ($1e,A6), D0
02304E: 4EB8 4F84      jsr     $4f84.w
023052: 3D40 001A      move.w  D0, ($1a,A6)
023056: 41F9 0002 2816 lea     $22816.l, A0
02305C: 41E8 000A      lea     ($a,A0), A0
023060: 7201           moveq   #$1, D1
023062: 0440 0180      subi.w  #$180, D0
023066: 6E04           bgt     $2306c
023068: 7200           moveq   #$0, D1
02306A: 6016           bra     $23082
02306C: 0C40 00EF      cmpi.w  #$ef, D0
023070: 6F04           ble     $23076
023072: 7200           moveq   #$0, D1
023074: 600C           bra     $23082
023076: B050           cmp.w   (A0), D0
023078: 6D08           blt     $23082
02307A: 5241           addq.w  #1, D1
02307C: 41E8 0002      lea     ($2,A0), A0
023080: 60F4           bra     $23076
023082: 3D41 0024      move.w  D1, ($24,A6)
023086: C2EA 00FA      mulu.w  ($fa,A2), D1
02308A: 302E 001C      move.w  ($1c,A6), D0
02308E: 9041           sub.w   D1, D0
023090: 6B2C           bmi     $230be
023092: 4A6A 0040      tst.w   ($40,A2)
023096: 670A           beq     $230a2
023098: 0280 0000 FFFF andi.l  #$ffff, D0
02309E: 80EA 0040      divu.w  ($40,A2), D0
0230A2: 3D40 0020      move.w  D0, ($20,A6)
0230A6: D06E 0024      add.w   ($24,A6), D0
0230AA: 322E 001E      move.w  ($1e,A6), D1
0230AE: 9240           sub.w   D0, D1
0230B0: 6B3A           bmi     $230ec
0230B2: 3D41 0022      move.w  D1, ($22,A6)
0230B6: 1D7C 0041 0003 move.b  #$41, ($3,A6)
0230BC: 4E75           rts
0230BE: 426E 0020      clr.w   ($20,A6)
0230C2: 302E 001E      move.w  ($1e,A6), D0
0230C6: 906E 0024      sub.w   ($24,A6), D0
0230CA: 6B20           bmi     $230ec
0230CC: 3D40 0022      move.w  D0, ($22,A6)
0230D0: 7000           moveq   #$0, D0
0230D2: 302E 001C      move.w  ($1c,A6), D0
0230D6: 4A6E 0024      tst.w   ($24,A6)
0230DA: 6704           beq     $230e0
0230DC: 80EE 0024      divu.w  ($24,A6), D0
0230E0: 3D40 0026      move.w  D0, ($26,A6)
0230E4: 1D7C 0042 0003 move.b  #$42, ($3,A6)
0230EA: 4E75           rts
0230EC: 7000           moveq   #$0, D0
0230EE: 302E 001C      move.w  ($1c,A6), D0
0230F2: 4A6A 00FA      tst.w   ($fa,A2)
0230F6: 6704           beq     $230fc
0230F8: 80EA 00FA      divu.w  ($fa,A2), D0
0230FC: 906E 0024      sub.w   ($24,A6), D0
023100: 6B1C           bmi     $2311e
023102: 3D40 0020      move.w  D0, ($20,A6)
023106: D06E 0024      add.w   ($24,A6), D0
02310A: 322E 001E      move.w  ($1e,A6), D1
02310E: 9240           sub.w   D0, D1
023110: 6B0C           bmi     $2311e
023112: 3D41 0022      move.w  D1, ($22,A6)
023116: 1D7C 0043 0003 move.b  #$43, ($3,A6)
02311C: 4E75           rts
02311E: 426E 0022      clr.w   ($22,A6)
023122: 302E 001E      move.w  ($1e,A6), D0
023126: 0440 001E      subi.w  #$1e, D0
02312A: 6C02           bge     $2312e
02312C: 7000           moveq   #$0, D0
02312E: 3D40 0020      move.w  D0, ($20,A6)
023132: 1D7C 0044 0003 move.b  #$44, ($3,A6)
023138: 4E75           rts
02313A: 4CAD 0030 3B4E movem.w ($3b4e,A5), D4-D5
023140: 0C6E 003C 001E cmpi.w  #$3c, ($1e,A6)
023146: 6F06           ble     $2314e
023148: 3D7C 003C 001E move.w  #$3c, ($1e,A6)
02314E: 362D 3B68      move.w  ($3b68,A5), D3
023152: 342E 001E      move.w  ($1e,A6), D2
023156: 7C00           moveq   #$0, D6
023158: 7000           moveq   #$0, D0
02315A: 1003           move.b  D3, D0
02315C: 4EB9 0000 201A jsr     $201a.l
023162: 48C0           ext.l   D0
023164: 0680 0000 0001 addi.l  #$1, D0
02316A: D080           add.l   D0, D0
02316C: E480           asr.l   #2, D0
02316E: C1ED 3B6A      muls.w  ($3b6a,A5), D0
023172: D080           add.l   D0, D0
023174: D080           add.l   D0, D0
023176: 4840           swap    D0
023178: D840           add.w   D0, D4
02317A: 48C1           ext.l   D1
02317C: 0681 0000 0001 addi.l  #$1, D1
023182: D281           add.l   D1, D1
023184: E481           asr.l   #2, D1
023186: C3ED 3B6A      muls.w  ($3b6a,A5), D1
02318A: D281           add.l   D1, D1
02318C: D281           add.l   D1, D1
02318E: 4841           swap    D1
023190: DA41           add.w   D1, D5
023192: 5246           addq.w  #1, D6
023194: 0246 0003      andi.w  #$3, D6
023198: 4A46           tst.w   D6
02319A: 660C           bne     $231a8
02319C: 4A2D 3BCA      tst.b   ($3bca,A5)
0231A0: 6A04           bpl     $231a6
0231A2: 5303           subq.b  #1, D3
0231A4: 6002           bra     $231a8
0231A6: 5203           addq.b  #1, D3
0231A8: 51CA FFAE      dbra    D2, $23158
0231AC: 48AE 0030 0016 movem.w D4-D5, ($16,A6)
0231B2: 4CAE 0003 0016 movem.w ($16,A6), D0-D1
0231B8: 906A 0006      sub.w   ($6,A2), D0
0231BC: 926A 0008      sub.w   ($8,A2), D1
0231C0: 4EB8 4EA8      jsr     $4ea8.w
0231C4: 3540 005E      move.w  D0, ($5e,A2)
0231C8: 3D41 001C      move.w  D1, ($1c,A6)
0231CC: 4E75           rts
0231CE: 422E 0037      clr.b   ($37,A6)
0231D2: 1D7C 0001 0033 move.b  #$1, ($33,A6)
0231D8: 4CAE 0003 0016 movem.w ($16,A6), D0-D1
0231DE: 906A 0006      sub.w   ($6,A2), D0
0231E2: 926A 0008      sub.w   ($8,A2), D1
0231E6: 4EB8 4EA8      jsr     $4ea8.w
0231EA: 3540 005E      move.w  D0, ($5e,A2)
0231EE: 3D41 001C      move.w  D1, ($1c,A6)
0231F2: 4CAE 0003 0016 movem.w ($16,A6), D0-D1
0231F8: 906D 3B4E      sub.w   ($3b4e,A5), D0
0231FC: 926D 3B50      sub.w   ($3b50,A5), D1
023200: 4EB8 4EA8      jsr     $4ea8.w
023204: 7000           moveq   #$0, D0
023206: 3001           move.w  D1, D0
023208: 4A6D 3B6A      tst.w   ($3b6a,A5)
02320C: 6704           beq     $23212
02320E: 80ED 3B6A      divu.w  ($3b6a,A5), D0
023212: 3D40 001E      move.w  D0, ($1e,A6)
023216: 7200           moveq   #$0, D1
023218: 322E 001C      move.w  ($1c,A6), D1
02321C: 4A6A 0040      tst.w   ($40,A2)
023220: 6704           beq     $23226
023222: 82EA 0040      divu.w  ($40,A2), D1
023226: 3D41 0020      move.w  D1, ($20,A6)
02322A: 302E 001A      move.w  ($1a,A6), D0
02322E: 0C40 0180      cmpi.w  #$180, D0
023232: 6E04           bgt     $23238
023234: 7200           moveq   #$0, D1
023236: 6026           bra     $2325e
023238: 0440 0180      subi.w  #$180, D0
02323C: 0C40 0220      cmpi.w  #$220, D0
023240: 6F04           ble     $23246
023242: 7200           moveq   #$0, D1
023244: 6018           bra     $2325e
023246: 41F9 0002 27DC lea     $227dc.l, A0
02324C: 41E8 000A      lea     ($a,A0), A0
023250: 7201           moveq   #$1, D1
023252: B050           cmp.w   (A0), D0
023254: 6D08           blt     $2325e
023256: 5241           addq.w  #1, D1
023258: 41E8 0002      lea     ($2,A0), A0
02325C: 60F4           bra     $23252
02325E: 3D41 0024      move.w  D1, ($24,A6)
023262: D26E 0020      add.w   ($20,A6), D1
023266: 302E 001E      move.w  ($1e,A6), D0
02326A: 9041           sub.w   D1, D0
02326C: 6D00 FDE8      blt     $23056
023270: 3D40 0022      move.w  D0, ($22,A6)
023274: 1D7C 0040 0003 move.b  #$40, ($3,A6)
02327A: 4E75           rts
