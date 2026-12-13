015B18: 4A2D 0126      tst.b   ($126,A5)
015B1C: 6706           beq     $15b24
015B1E: 357C 0001 000A move.w  #$1, ($a,A2)
015B24: 3F3C 0067      move.w  #$67, -(A7)
015B28: 4EB8 1886      jsr     $1886.w
015B2C: 548F           addq.l  #2, A7
015B2E: 08D2 0007      bset    #$7, (A2)
015B32: 08D2 0005      bset    #$5, (A2)
015B36: 3012           move.w  (A2), D0
015B38: 426A 0088      clr.w   ($88,A2)
015B3C: 426A 0096      clr.w   ($96,A2)
015B40: 356A 005C 005E move.w  ($5c,A2), ($5e,A2)
015B46: 6100 014A      bsr     $15c92
015B4A: 206D 1B8A      movea.l ($1b8a,A5), A0
015B4E: 1028 005F      move.b  ($5f,A0), D0
015B52: 902A 005F      sub.b   ($5f,A2), D0
015B56: 0600 0020      addi.b  #$20, D0
015B5A: 0C00 0040      cmpi.b  #$40, D0
015B5E: 6206           bhi     $15b66
015B60: 3C3C 8002      move.w  #$8002, D6
015B64: 6004           bra     $15b6a
015B66: 3C3C 8006      move.w  #$8006, D6
015B6A: 357C 0010 0088 move.w  #$10, ($88,A2)
015B70: 47FA FF9E      lea     (-$62,PC) ; ($15b10), A3
015B74: 49FA 0020      lea     ($20,PC) ; ($15b96), A4
015B78: 4EBA 1AA0      jsr     ($1aa0,PC) ; ($1761a)
015B7C: 6100 0134      bsr     $15cb2
015B80: 426A 000A      clr.w   ($a,A2)
015B84: 0892 0007      bclr    #$7, (A2)
015B88: 0892 0005      bclr    #$5, (A2)
015B8C: 4A2A 009E      tst.b   ($9e,A2)
015B90: 6600 F016      bne     $14ba8
015B94: 4E75           rts
