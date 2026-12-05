032E78: 302D FC48      move.w  (-$3b8,A5), D0
032E7C: 303B 0320 0016 move.w  ($16,PC,D0.w*2), D0
032E82: 4EB9 0001 796E jsr     $1796e.l
032E88: 3F3C 0001      move.w  #$1, -(A7)
032E8C: 4EB8 0974      jsr     $974.w
032E90: 544F           addq.w  #2, A7
032E92: 4E75           rts
