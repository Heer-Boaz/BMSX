00D15C: 4EF8 0B18      jmp     $b18.w
00D160: E8ED 0042 3B49 bftst   ($3b49,A5) {1:2}; (2+)
00D166: 67F4           beq     $d15c
00D168: 426D 06D6      clr.w   ($6d6,A5)
00D16C: 4EBA 02CA      jsr     ($2ca,PC) ; ($d438)
00D170: 51ED 033B      sf      ($33b,A5)
00D174: 50ED 015E      st      ($15e,A5)
00D178: 50ED 015D      st      ($15d,A5)
00D17C: 246D 1B8A      movea.l ($1b8a,A5), A2
00D180: 4EB9 0002 B288 jsr     $2b288.l
00D186: 08ED 0003 3B48 bset    #$3, ($3b48,A5)
00D18C: 2E2D 3B4E      move.l  ($3b4e,A5), D7
00D190: 4EB9 0000 8276 jsr     $8276.l
00D196: 526D 06DC      addq.w  #1, ($6dc,A5)
00D19A: 4A2D 011D      tst.b   ($11d,A5)
00D19E: 6A58           bpl     $d1f8
00D1A0: 0C6D 0028 06DC cmpi.w  #$28, ($6dc,A5)
00D1A6: 6500 0046      bcs     $d1ee
00D1AA: 302D E860      move.w  (-$17a0,A5), D0
00D1AE: 0240 0003      andi.w  #$3, D0
00D1B2: 6600 003A      bne     $d1ee
