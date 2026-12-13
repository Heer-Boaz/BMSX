00D1EE: 2B6D 014C 06E6 move.l  ($14c,A5), ($6e6,A5)
00D1F4: 426D 06EA      clr.w   ($6ea,A5)
00D1F8: 2B47 06E6      move.l  D7, ($6e6,A5)
00D1FC: 082D 0005 3B49 btst    #$5, ($3b49,A5)
00D202: 6700 015A      beq     $d35e
00D206: 082D 0006 3B48 btst    #$6, ($3b48,A5)
00D20C: 56C0           sne     D0
00D20E: 122D 06E6      move.b  ($6e6,A5), D1
00D212: B101           eor.b   D0, D1
00D214: 6A00 0092      bpl     $d2a8
