00CD64: 487A 0000      pea     ($0,PC) ; ($cd66)
00CD68: 43ED 06F2      lea     ($6f2,A5), A1
00CD6C: 322D 06F0      move.w  ($6f0,A5), D1
00CD70: 6A12           bpl     $cd84
00CD72: 4EF8 0B18      jmp     $b18.w
00CD76: 487A 0000      pea     ($0,PC) ; ($cd78)
00CD7A: 43ED 0736      lea     ($736,A5), A1
00CD7E: 322D 0734      move.w  ($734,A5), D1
00CD82: 6BEE           bmi     $cd72
00CD84: 3401           move.w  D1, D2
00CD86: 2059           movea.l (A1)+, A0
00CD88: 3019           move.w  (A1)+, D0
00CD8A: 6728           beq     $cdb4
00CD8C: 4A50           tst.w   (A0)
00CD8E: 6F24           ble     $cdb4
00CD90: 4A68 000A      tst.w   ($a,A0)
00CD94: 661E           bne     $cdb4
00CD96: 08E8 0000 003D bset    #$0, ($3d,A0)
00CD9C: 3140 003E      move.w  D0, ($3e,A0)
00CDA0: 3F28 0022      move.w  ($22,A0), -(A7)
00CDA4: 4EB8 0B8A      jsr     $b8a.w
00CDA8: 544F           addq.w  #2, A7
00CDAA: 6508           bcs     $cdb4
00CDAC: 5342           subq.w  #1, D2
00CDAE: 6FFF FFFF 3D68 ble     $b18; (2+)
00CDB4: 51C9 FFD0      dbra    D1, $cd86
00CDB8: 3F3C 0001      move.w  #$1, -(A7)
00CDBC: 4EB8 0974      jsr     $974.w
00CDC0: 544F           addq.w  #2, A7
00CDC2: 4E75           rts
00CDC4: 51ED 06EC      sf      ($6ec,A5)
00CDC8: 7200           moveq   #$0, D1
00CDCA: 302A 002C      move.w  ($2c,A2), D0
00CDCE: 0C40 0003      cmpi.w  #$3, D0
00CDD2: 6604           bne     $cdd8
00CDD4: 7201           moveq   #$1, D1
00CDD6: 6012           bra     $cdea
00CDD8: 0C40 0006      cmpi.w  #$6, D0
00CDDC: 6604           bne     $cde2
00CDDE: 7202           moveq   #$2, D1
00CDE0: 6008           bra     $cdea
00CDE2: 0C40 0009      cmpi.w  #$9, D0
00CDE6: 6602           bne     $cdea
00CDE8: 7203           moveq   #$3, D1
00CDEA: 1B41 06EC      move.b  D1, ($6ec,A5)
00CDEE: 4E75           rts
