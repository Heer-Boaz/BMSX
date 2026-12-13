008D6A: 082D 0004 F7B5 btst    #$4, (-$84b,A5)
008D70: 675A           beq     $8dcc
008D72: 4A2D 033B      tst.b   ($33b,A5)
008D76: 6756           beq     $8dce
008D78: 41FA FFD0      lea     (-$30,PC) ; ($8d4a), A0
008D7C: 7804           moveq   #$4, D4
008D7E: 4A6D FC4A      tst.w   (-$3b6,A5)
008D82: 6606           bne     $8d8a
008D84: 322D FC54      move.w  (-$3ac,A5), D1
008D88: 600C           bra     $8d96
008D8A: 41E8 000A      lea     ($a,A0), A0
008D8E: 322D FC56      move.w  (-$3aa,A5), D1
008D92: 6A02           bpl     $8d96
008D94: 7200           moveq   #$0, D1
008D96: 3418           move.w  (A0)+, D2
008D98: 3602           move.w  D2, D3
008D9A: D643           add.w   D3, D3
008D9C: 3001           move.w  D1, D0
008D9E: D042           add.w   D2, D0
008DA0: 9043           sub.w   D3, D0
008DA2: 54CC FFF2      dbcc    D4, $8d96
008DA6: 303B 42B8      move.w  (-$48,PC,D4.w*2), D0
008DAA: B02D 033C      cmp.b   ($33c,A5), D0
008DAE: 671C           beq     $8dcc
008DB0: 4A2D 033C      tst.b   ($33c,A5)
008DB4: 660A           bne     $8dc0
008DB6: 3F3C 0098      move.w  #$98, -(A7)
008DBA: 4EB8 1886      jsr     $1886.w
008DBE: 548F           addq.l  #2, A7
008DC0: 1B40 033C      move.b  D0, ($33c,A5)
008DC4: 3F00           move.w  D0, -(A7)
008DC6: 4EB8 1886      jsr     $1886.w
008DCA: 548F           addq.l  #2, A7
008DCC: 4E75           rts
008DCE: 4A2D 033C      tst.b   ($33c,A5)
008DD2: 67F8           beq     $8dcc
008DD4: 41FA FF88      lea     (-$78,PC) ; ($8d5e), A0
008DD8: 7005           moveq   #$5, D0
008DDA: 3F18           move.w  (A0)+, -(A7)
008DDC: 4EB8 1A4E      jsr     $1a4e.w
008DE0: 548F           addq.l  #2, A7
008DE2: 51C8 FFF6      dbra    D0, $8dda
008DE6: 426D 033B      clr.w   ($33b,A5)
008DEA: 4E75           rts
