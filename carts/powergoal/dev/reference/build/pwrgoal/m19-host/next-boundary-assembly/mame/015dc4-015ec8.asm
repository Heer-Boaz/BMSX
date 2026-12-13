015DC4: 3F3C 007F      move.w  #$7f, -(A7)
015DC8: 4EB8 1886      jsr     $1886.w
015DCC: 548F           addq.l  #2, A7
015DCE: 3F3C 0089      move.w  #$89, -(A7)
015DD2: 4EB8 1886      jsr     $1886.w
015DD6: 548F           addq.l  #2, A7
015DD8: 08D2 0007      bset    #$7, (A2)
015DDC: 08ED 0003 3B48 bset    #$3, ($3b48,A5)
015DE2: 357C 0028 009A move.w  #$28, ($9a,A2)
015DE8: 357C 003A 009C move.w  #$3a, ($9c,A2)
015DEE: 3B7C 0001 3B52 move.w  #$1, ($3b52,A5)
015DF4: 7801           moveq   #$1, D4
015DF6: 426A 0058      clr.w   ($58,A2)
015DFA: 356A 005C 005E move.w  ($5c,A2), ($5e,A2)
015E00: 47FA FF9A      lea     (-$66,PC) ; ($15d9c), A3
015E04: 49FA 00C2      lea     ($c2,PC) ; ($15ec8), A4
015E08: 3C1C           move.w  (A4)+, D6
015E0A: 576A 009C      subq.w  #3, ($9c,A2)
015E0E: 4A2D 3B48      tst.b   ($3b48,A5)
015E12: 6A0E           bpl     $15e22
015E14: 302A 009C      move.w  ($9c,A2), D0
015E18: D16D 3B52      add.w   D0, ($3b52,A5)
015E1C: 6A04           bpl     $15e22
015E1E: 426D 3B52      clr.w   ($3b52,A5)
015E22: 0C6A 0002 0058 cmpi.w  #$2, ($58,A2)
015E28: 6D1C           blt     $15e46
015E2A: 4A44           tst.w   D4
015E2C: 6718           beq     $15e46
015E2E: D86A 009A      add.w   ($9a,A2), D4
015E32: 6B06           bmi     $15e3a
015E34: 576A 009A      subq.w  #3, ($9a,A2)
015E38: 600C           bra     $15e46
015E3A: 4244           clr.w   D4
015E3C: 3F3C 0074      move.w  #$74, -(A7)
015E40: 4EB8 1886      jsr     $1886.w
015E44: 548F           addq.l  #2, A7
015E46: 357C 0018 0088 move.w  #$18, ($88,A2)
015E4C: 4EBA 10E2      jsr     ($10e2,PC) ; ($16f30)
015E50: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
015E56: 4A2D 3B48      tst.b   ($3b48,A5)
015E5A: 6A2A           bpl     $15e86
015E5C: 48AD 000C 3B4E movem.w D2-D3, ($3b4e,A5)
015E62: 302A 005E      move.w  ($5e,A2), D0
015E66: 0600 0010      addi.b  #$10, D0
015E6A: EA48           lsr.w   #5, D0
015E6C: 0240 000F      andi.w  #$f, D0
015E70: 41F9 0001 5DA4 lea     $15da4.l, A0
015E76: 3230 0400      move.w  (A0,D0.w*4), D1
015E7A: D36D 3B4E      add.w   D1, ($3b4e,A5)
015E7E: 3230 0402      move.w  ($2,A0,D0.w*4), D1
015E82: D36D 3B50      add.w   D1, ($3b50,A5)
015E86: 3E2A 0058      move.w  ($58,A2), D7
015E8A: 7A00           moveq   #$0, D5
015E8C: 4A47           tst.w   D7
015E8E: 6706           beq     $15e96
015E90: 5347           subq.w  #1, D7
015E92: 5045           addq.w  #8, D5
015E94: 60F6           bra     $15e8c
015E96: 3544 000A      move.w  D4, ($a,A2)
015E9A: 48E7 0E18      movem.l D4-D6/A3-A4, -(A7)
015E9E: 6100 1B24      bsr     $179c4
015EA2: 7A00           moveq   #$0, D5
015EA4: 4EBA 1954      jsr     ($1954,PC) ; ($177fa)
015EA8: 4CDF 1870      movem.l (A7)+, D4-D6/A3-A4
015EAC: 3F3C 0001      move.w  #$1, -(A7)
015EB0: 4EB8 0974      jsr     $974.w
015EB4: 544F           addq.w  #2, A7
015EB6: 51CE FF52      dbra    D6, $15e0a
015EBA: 526A 0058      addq.w  #1, ($58,A2)
015EBE: 3C1C           move.w  (A4)+, D6
015EC0: 6A00 FF48      bpl     $15e0a
015EC4: 6000 017C      bra     $16042
