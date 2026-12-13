007BA2: 7C50      moveq   #$50, D6
007BA4: 4EB8 4580 jsr     $4580.w
007BA8: 4EBA 005E jsr     ($5e,PC) ; ($7c08)
007BAC: 4EB8 4730 jsr     $4730.w
007BB0: 302D FC48 move.w  (-$3b8,A5), D0
007BB4: 303B 02DE move.w  (-$22,PC,D0.w*2), D0
007BB8: 322A 0030 move.w  ($30,A2), D1
007BBC: E649      lsr.w   #3, D1
007BBE: D26A 0036 add.w   ($36,A2), D1
007BC2: B246      cmp.w   D6, D1
007BC4: 6502      bcs     $7bc8
007BC6: 4241      clr.w   D1
007BC8: 3541 0036 move.w  D1, ($36,A2)
007BCC: 0201 00F8 andi.b  #$f8, D1
007BD0: D041      add.w   D1, D0
007BD2: 6018      bra     $7bec
