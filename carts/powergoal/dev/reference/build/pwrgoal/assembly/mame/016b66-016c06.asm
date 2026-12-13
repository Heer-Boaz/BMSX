016B66: 357C 0002 0088 move.w  #$2, ($88,A2)
016B6C: 302A 005E      move.w  ($5e,A2), D0
016B70: 0600 0080      addi.b  #-$80, D0
016B74: 3540 005C      move.w  D0, ($5c,A2)
016B78: 08D2 0007      bset    #$7, (A2)
016B7C: 4EB9 0002 B288 jsr     $2b288.l
016B82: 7801           moveq   #$1, D4
016B84: 357C 0020 009A move.w  #$20, ($9a,A2)
016B8A: 426A 0058      clr.w   ($58,A2)
016B8E: 43FA 00E8      lea     ($e8,PC) ; ($16c78), A1
016B92: 47FA FFCA      lea     (-$36,PC) ; ($16b5e), A3
016B96: 49FA 00D2      lea     ($d2,PC) ; ($16c6a), A4
016B9A: 3C1C           move.w  (A4)+, D6
016B9C: 4A6A 0058      tst.w   ($58,A2)
016BA0: 671C           beq     $16bbe
016BA2: 4A44           tst.w   D4
016BA4: 6718           beq     $16bbe
016BA6: D86A 009A      add.w   ($9a,A2), D4
016BAA: 6B06           bmi     $16bb2
016BAC: 596A 009A      subq.w  #4, ($9a,A2)
016BB0: 600C           bra     $16bbe
016BB2: 7800           moveq   #$0, D4
016BB4: 3F3C 006D      move.w  #$6d, -(A7)
016BB8: 4EB8 1886      jsr     $1886.w
016BBC: 548F           addq.l  #2, A7
016BBE: 4EBA 0378      jsr     ($378,PC) ; ($16f38)
016BC2: 3E11           move.w  (A1), D7
016BC4: 7A00           moveq   #$0, D5
016BC6: 4A47           tst.w   D7
016BC8: 6706           beq     $16bd0
016BCA: 5347           subq.w  #1, D7
016BCC: 5045           addq.w  #8, D5
016BCE: 60F6           bra     $16bc6
016BD0: 3544 000A      move.w  D4, ($a,A2)
016BD4: 48E7 0E58      movem.l D4-D6/A1/A3-A4, -(A7)
016BD8: 6100 0DEA      bsr     $179c4
016BDC: 7A00           moveq   #$0, D5
016BDE: 4EBA 0C1A      jsr     ($c1a,PC) ; ($177fa)
016BE2: 4CDF 1A70      movem.l (A7)+, D4-D6/A1/A3-A4
016BE6: 3F3C 0001      move.w  #$1, -(A7)
016BEA: 4EB8 0974      jsr     $974.w
016BEE: 544F           addq.w  #2, A7
016BF0: 51CE FFAA      dbra    D6, $16b9c
016BF4: 5489           addq.l  #2, A1
016BF6: 526A 0058      addq.w  #1, ($58,A2)
016BFA: 3C1C           move.w  (A4)+, D6
016BFC: 6A9E           bpl     $16b9c
016BFE: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
016C04: 6010           bra     $16c16
