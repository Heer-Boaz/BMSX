016AB2: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
016AB8: 08D2 0007      bset    #$7, (A2)
016ABC: 4EB9 0002 B288 jsr     $2b288.l
016AC2: 7801           moveq   #$1, D4
016AC4: 357C 0020 009A move.w  #$20, ($9a,A2)
016ACA: 426A 0058      clr.w   ($58,A2)
016ACE: 43FA 01A8      lea     ($1a8,PC) ; ($16c78), A1
016AD2: 47FA FFD6      lea     (-$2a,PC) ; ($16aaa), A3
016AD6: 49FA 0078      lea     ($78,PC) ; ($16b50), A4
016ADA: 3C1C           move.w  (A4)+, D6
016ADC: 4A6A 0058      tst.w   ($58,A2)
016AE0: 671C           beq     $16afe
016AE2: 4A44           tst.w   D4
016AE4: 6718           beq     $16afe
016AE6: D86A 009A      add.w   ($9a,A2), D4
016AEA: 6B06           bmi     $16af2
016AEC: 596A 009A      subq.w  #4, ($9a,A2)
016AF0: 600C           bra     $16afe
016AF2: 7800           moveq   #$0, D4
016AF4: 3F3C 006D      move.w  #$6d, -(A7)
016AF8: 4EB8 1886      jsr     $1886.w
016AFC: 548F           addq.l  #2, A7
016AFE: 357C 0010 0088 move.w  #$10, ($88,A2)
016B04: 4EBA 042A      jsr     ($42a,PC) ; ($16f30)
016B08: 3E11           move.w  (A1), D7
016B0A: 7A00           moveq   #$0, D5
016B0C: 4A47           tst.w   D7
016B0E: 6706           beq     $16b16
016B10: 5347           subq.w  #1, D7
016B12: 5045           addq.w  #8, D5
016B14: 60F6           bra     $16b0c
016B16: 3544 000A      move.w  D4, ($a,A2)
016B1A: 48E7 0E58      movem.l D4-D6/A1/A3-A4, -(A7)
016B1E: 6100 0EA4      bsr     $179c4
016B22: 7A00           moveq   #$0, D5
016B24: 4EBA 0CD4      jsr     ($cd4,PC) ; ($177fa)
016B28: 4CDF 1A70      movem.l (A7)+, D4-D6/A1/A3-A4
016B2C: 3F3C 0001      move.w  #$1, -(A7)
016B30: 4EB8 0974      jsr     $974.w
016B34: 544F           addq.w  #2, A7
016B36: 51CE FFA4      dbra    D6, $16adc
016B3A: 5489           addq.l  #2, A1
016B3C: 526A 0058      addq.w  #1, ($58,A2)
016B40: 3C1C           move.w  (A4)+, D6
016B42: 6A98           bpl     $16adc
016B44: 6000 00D0      bra     $16c16
