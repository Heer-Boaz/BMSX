00557C: 302D 0090      move.w  ($90,A5), D0
005580: 0C40 0008      cmpi.w  #$8, D0
005584: 6C06           bge     $558c
005586: 4EFB 0521 FFD4 jmp     ([-$2c,PC,D0.w*4])
00558C: 4EF8 0B18      jmp     $b18.w
