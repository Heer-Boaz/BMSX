032EE8: 426A 0058      clr.w   ($58,A2)
032EEC: 47FA 0042      lea     ($42,PC) ; ($32f30), A3
032EF0: 7A00           moveq   #$0, D5
032EF2: 536A 0058      subq.w  #1, ($58,A2)
032EF6: 6A08           bpl     $32f00
032EF8: 355B 0058      move.w  (A3)+, ($58,A2)
032EFC: 6B28           bmi     $32f26
032EFE: 3A1B           move.w  (A3)+, D5
032F00: 3005           move.w  D5, D0
032F02: E748           lsl.w   #3, D0
032F04: 0C45 0002      cmpi.w  #$2, D5
032F08: 6406           bcc     $32f10
032F0A: 0640 1044      addi.w  #$1044, D0
032F0E: 6004           bra     $32f14
032F10: 0640 0F7C      addi.w  #$f7c, D0
032F14: 4EB9 0001 796E jsr     $1796e.l
032F1A: 3F3C 0001      move.w  #$1, -(A7)
032F1E: 4EB8 0974      jsr     $974.w
032F22: 544F           addq.w  #2, A7
032F24: 60CC           bra     $32ef2
032F26: 0892 0007      bclr    #$7, (A2)
032F2A: 0892 0005      bclr    #$5, (A2)
032F2E: 4E75           rts
