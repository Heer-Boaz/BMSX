02B288: 4A6D 3B48      tst.w   ($3b48,A5)
02B28C: 6A1A           bpl     $2b2a8
02B28E: B5ED 1B8A      cmpa.l  ($1b8a,A5), A2
02B292: 6614           bne     $2b2a8
02B294: 08AA 0006 0001 bclr    #$6, ($1,A2)
02B29A: 022D 0047 3B48 andi.b  #$47, ($3b48,A5)
02B2A0: 426D 3B84      clr.w   ($3b84,A5)
02B2A4: 51ED 3BCA      sf      ($3bca,A5)
02B2A8: 4E75           rts
