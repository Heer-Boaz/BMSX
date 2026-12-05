001FBE: 302D E860 move.w  (-$17a0,A5), D0
001FC2: 0A40 9630 eori.w  #$9630, D0
001FC6: 0440 6553 subi.w  #$6553, D0
001FCA: E558      rol.w   #2, D0
001FCC: 3B40 E860 move.w  D0, (-$17a0,A5)
001FD0: 4E75      rts
