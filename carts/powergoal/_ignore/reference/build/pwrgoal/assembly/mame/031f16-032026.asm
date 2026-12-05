031F16: 357C FFFF 008A move.w  #$ffff, ($8a,A2)
031F1C: 6004           bra     $31f22
031F1E: 426A 008A      clr.w   ($8a,A2)
031F22: 3B7C 0011 0836 move.w  #$11, ($836,A5)
031F28: 08D2 0005      bset    #$5, (A2)
031F2C: 426A 0088      clr.w   ($88,A2)
031F30: 426A 0004      clr.w   ($4,A2)
031F34: 302A 005C      move.w  ($5c,A2), D0
031F38: 0600 0010      addi.b  #$10, D0
031F3C: 0240 00C0      andi.w  #$c0, D0
031F40: 3540 005E      move.w  D0, ($5e,A2)
031F44: 426A 000A      clr.w   ($a,A2)
031F48: 426A 009A      clr.w   ($9a,A2)
031F4C: 7E2A           moveq   #$2a, D7
031F4E: 357C 0004 0058 move.w  #$4, ($58,A2)
031F54: 357C 0000 005A move.w  #$0, ($5a,A2)
031F5A: 536A 0058      subq.w  #1, ($58,A2)
031F5E: 6B10           bmi     $31f70
031F60: 4EBA 026E      jsr     ($26e,PC) ; ($321d0)
031F64: 3F3C 0001      move.w  #$1, -(A7)
031F68: 4EB8 0974      jsr     $974.w
031F6C: 544F           addq.w  #2, A7
031F6E: 60EA           bra     $31f5a
031F70: 357C 0008 0058 move.w  #$8, ($58,A2)
031F76: 357C 0001 005A move.w  #$1, ($5a,A2)
031F7C: 4A2D 3B48      tst.b   ($3b48,A5)
031F80: 6B4E           bmi     $31fd0
031F82: 536A 0058      subq.w  #1, ($58,A2)
031F86: 6B18           bmi     $31fa0
031F88: 4EBA FEE6      jsr     (-$11a,PC) ; ($31e70)
031F8C: 4EBA 0242      jsr     ($242,PC) ; ($321d0)
031F90: 4EBA 020C      jsr     ($20c,PC) ; ($3219e)
031F94: 3F3C 0001      move.w  #$1, -(A7)
031F98: 4EB8 0974      jsr     $974.w
031F9C: 544F           addq.w  #2, A7
031F9E: 60DC           bra     $31f7c
031FA0: 357C 0008 0058 move.w  #$8, ($58,A2)
031FA6: 357C 0002 005A move.w  #$2, ($5a,A2)
031FAC: 4A2D 3B48      tst.b   ($3b48,A5)
031FB0: 6B1E           bmi     $31fd0
031FB2: 536A 0058      subq.w  #1, ($58,A2)
031FB6: 6B18           bmi     $31fd0
031FB8: 4EBA FEB6      jsr     (-$14a,PC) ; ($31e70)
031FBC: 4EBA 0212      jsr     ($212,PC) ; ($321d0)
031FC0: 4EBA 01DC      jsr     ($1dc,PC) ; ($3219e)
031FC4: 3F3C 0001      move.w  #$1, -(A7)
031FC8: 4EB8 0974      jsr     $974.w
031FCC: 544F           addq.w  #2, A7
031FCE: 60DC           bra     $31fac
031FD0: 357C 0003 0058 move.w  #$3, ($58,A2)
031FD6: 357C 0002 005A move.w  #$2, ($5a,A2)
031FDC: 536A 0058      subq.w  #1, ($58,A2)
031FE0: 6B74           bmi     $32056
031FE2: 4EBA FE8C      jsr     (-$174,PC) ; ($31e70)
031FE6: 4EBA 01E8      jsr     ($1e8,PC) ; ($321d0)
031FEA: 082A 0006 0001 btst    #$6, ($1,A2)
031FF0: 6728           beq     $3201a
031FF2: 302A 005E      move.w  ($5e,A2), D0
031FF6: 0600 0010      addi.b  #$10, D0
031FFA: EA48           lsr.w   #5, D0
031FFC: 3200           move.w  D0, D1
031FFE: D040           add.w   D0, D0
032000: D041           add.w   D1, D0
032002: 41FB 0320 0022 lea     ($22,PC,D0.w*2), A0
032008: 4CAA 0007 0006 movem.w ($6,A2), D0-D2
03200E: D058           add.w   (A0)+, D0
032010: D258           add.w   (A0)+, D1
032012: D450           add.w   (A0), D2
032014: 48AD 0007 3B4E movem.w D0-D2, ($3b4e,A5)
03201A: 3F3C 0001      move.w  #$1, -(A7)
03201E: 4EB8 0974      jsr     $974.w
032022: 544F           addq.w  #2, A7
032024: 60B6           bra     $31fdc
