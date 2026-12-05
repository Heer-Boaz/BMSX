00FF04: 3B7C 00B8 0786 move.w  #$b8, ($786,A5)
00FF0A: 4EBA 0C6E      jsr     ($c6e,PC) ; ($10b7a)
00FF0E: 7010           moveq   #$10, D0
00FF10: D02A 005F      add.b   ($5f,A2), D0
00FF14: EA08           lsr.b   #5, D0
00FF16: 5500           subq.b  #2, D0
00FF18: 6606           bne     $ff20
00FF1A: 3A3C 0006      move.w  #$6, D5
00FF1E: 600C           bra     $ff2c
00FF20: 6A06           bpl     $ff28
00FF22: 0885 001F      bclr    #$1f, D5
00FF26: 6004           bra     $ff2c
00FF28: 08C5 001F      bset    #$1f, D5
00FF2C: 156A 005F 005D move.b  ($5f,A2), ($5d,A2)
00FF32: 3B7C 001E 0778 move.w  #$1e, ($778,A5)
00FF38: 1B6A 0089 077A move.b  ($89,A2), ($77a,A5)
00FF3E: 422D 077B      clr.b   ($77b,A5)
00FF42: 47FA FF98      lea     (-$68,PC) ; ($fedc), A3
00FF46: 49FA 005E      lea     ($5e,PC) ; ($ffa6), A4
00FF4A: 3E1B           move.w  (A3)+, D7
00FF4C: 5347           subq.w  #1, D7
00FF4E: 6E08           bgt     $ff58
00FF50: 544B           addq.w  #2, A3
00FF52: 3E1B           move.w  (A3)+, D7
00FF54: 6A02           bpl     $ff58
00FF56: 4E94           jsr     (A4)
00FF58: 4EBA 0D20      jsr     ($d20,PC) ; ($10c7a)
00FF5C: 046D 00C0 077A subi.w  #$c0, ($77a,A5)
00FF62: 6A04           bpl     $ff68
00FF64: 426D 077A      clr.w   ($77a,A5)
00FF68: 156D 077A 0089 move.b  ($77a,A5), ($89,A2)
00FF6E: 4EB8 4580      jsr     $4580.w
00FF72: 4EB8 4730      jsr     $4730.w
00FF76: 2005           move.l  D5, D0
00FF78: 302D FC48      move.w  (-$3b8,A5), D0
00FF7C: 303B 0320 FF58 move.w  (-$a8,PC,D0.w*2), D0
00FF82: D053           add.w   (A3), D0
00FF84: D045           add.w   D5, D0
00FF86: 4EB8 31A0      jsr     $31a0.w
00FF8A: 3F3C 0001      move.w  #$1, -(A7)
00FF8E: 4EB8 0974      jsr     $974.w
00FF92: 544F           addq.w  #2, A7
00FF94: 60B6           bra     $ff4c
