00D3F2: 4EF8 0B18      jmp     $b18.w
00D3F6: 3F3C 0001      move.w  #$1, -(A7)
00D3FA: 4EB8 0974      jsr     $974.w
00D3FE: 544F           addq.w  #2, A7
00D400: 4A10           tst.b   (A0)
00D402: 6BF2           bmi     $d3f6
00D404: 4A68 000A      tst.w   ($a,A0)
00D408: 6EEC           bgt     $d3f6
00D40A: 4E75           rts
00D40C: 3F3C 009E      move.w  #$9e, -(A7)
00D410: 4EB8 1886      jsr     $1886.w
00D414: 548F           addq.l  #2, A7
00D416: 3F3C 0089      move.w  #$89, -(A7)
00D41A: 4EB8 1886      jsr     $1886.w
00D41E: 548F           addq.l  #2, A7
00D420: 4E75           rts
00D422: 3F3C 009E      move.w  #$9e, -(A7)
00D426: 4EB8 1A4E      jsr     $1a4e.w
00D42A: 548F           addq.l  #2, A7
00D42C: 3F3C 0089      move.w  #$89, -(A7)
00D430: 4EB8 1A4E      jsr     $1a4e.w
00D434: 548F           addq.l  #2, A7
00D436: 4E75           rts
00D438: 082D 0004 F7B5 btst    #$4, (-$84b,A5)
00D43E: 670A           beq     $d44a
00D440: 3F3C 00A8      move.w  #$a8, -(A7)
00D444: 4EB8 1886      jsr     $1886.w
00D448: 548F           addq.l  #2, A7
00D44A: 4E75           rts
00D44C: 3F3C 00A8      move.w  #$a8, -(A7)
00D450: 4EB8 1A4E      jsr     $1a4e.w
00D454: 548F           addq.l  #2, A7
00D456: 4E75           rts
