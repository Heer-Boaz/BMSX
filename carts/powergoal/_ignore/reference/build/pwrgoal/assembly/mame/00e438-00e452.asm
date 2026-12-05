00E438: 3F3C 0001      move.w  #$1, -(A7)
00E43C: 4EB8 0974      jsr     $974.w
00E440: 544F           addq.w  #2, A7
00E442: 4A6D 0162      tst.w   ($162,A5)
00E446: 66F0           bne     $e438
00E448: 4878 0B18      pea     $b18.w
00E44C: 4EF9 0003 A1C2 jmp     $3a1c2.l
