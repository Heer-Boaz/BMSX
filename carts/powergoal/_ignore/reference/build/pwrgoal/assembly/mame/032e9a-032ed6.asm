032E9A: 426A 0058      clr.w   ($58,A2)
032E9E: 47FA 0036      lea     ($36,PC) ; ($32ed6), A3
032EA2: 7A00           moveq   #$0, D5
032EA4: 536A 0058      subq.w  #1, ($58,A2)
032EA8: 6A08           bpl     $32eb2
032EAA: 355B 0058      move.w  (A3)+, ($58,A2)
032EAE: 6B1C           bmi     $32ecc
032EB0: 3A1B           move.w  (A3)+, D5
032EB2: 3005           move.w  D5, D0
032EB4: E748           lsl.w   #3, D0
032EB6: 0640 0F7C      addi.w  #$f7c, D0
032EBA: 4EB9 0001 796E jsr     $1796e.l
032EC0: 3F3C 0001      move.w  #$1, -(A7)
032EC4: 4EB8 0974      jsr     $974.w
032EC8: 544F           addq.w  #2, A7
032ECA: 60D8           bra     $32ea4
032ECC: 0892 0007      bclr    #$7, (A2)
032ED0: 0892 0005      bclr    #$5, (A2)
032ED4: 4E75           rts
