010296: 3B7C 00B8 0786 move.w  #$b8, ($786,A5)
01029C: 4EBA 0968      jsr     ($968,PC) ; ($10c06)
0102A0: 357C 0018 0088 move.w  #$18, ($88,A2)
0102A6: 426D 077A      clr.w   ($77a,A5)
0102AA: 3B7C 0003 0778 move.w  #$3, ($778,A5)
0102B0: 47FA FFB0      lea     (-$50,PC) ; ($10262), A3
0102B4: 3A2A 005C      move.w  ($5c,A2), D5
0102B8: 3E1B           move.w  (A3)+, D7
0102BA: 5347           subq.w  #1, D7
0102BC: 6E10           bgt     $102ce
0102BE: 544B           addq.w  #2, A3
0102C0: 3E1B           move.w  (A3)+, D7
0102C2: 6A0A           bpl     $102ce
0102C4: 536D 0778      subq.w  #1, ($778,A5)
0102C8: 6F54           ble     $1031e
0102CA: D6C7           adda.w  D7, A3
0102CC: 60EA           bra     $102b8
0102CE: 7000           moveq   #$0, D0
0102D0: 102D 077A      move.b  ($77a,A5), D0
0102D4: 066D 02AA 077A addi.w  #$2aa, ($77a,A5)
0102DA: 4EB8 200A      jsr     $200a.w
0102DE: 48C0           ext.l   D0
0102E0: ED80           asl.l   #6, D0
0102E2: 4840           swap    D0
0102E4: 3205           move.w  D5, D1
0102E6: 4A85           tst.l   D5
0102E8: 6A04           bpl     $102ee
0102EA: D200           add.b   D0, D1
0102EC: 6002           bra     $102f0
0102EE: 9200           sub.b   D0, D1
0102F0: 3541 005C      move.w  D1, ($5c,A2)
0102F4: 4EBA 0984      jsr     ($984,PC) ; ($10c7a)
0102F8: 4EBA 0A58      jsr     ($a58,PC) ; ($10d52)
0102FC: 4EBA D7D6      jsr     (-$282a,PC) ; ($dad4)
010300: 2005           move.l  D5, D0
010302: 302D FC48      move.w  (-$3b8,A5), D0
010306: 303B 0320 FF54 move.w  (-$ac,PC,D0.w*2), D0
01030C: D053           add.w   (A3), D0
01030E: 4EB8 31A0      jsr     $31a0.w
010312: 3F3C 0001      move.w  #$1, -(A7)
010316: 4EB8 0974      jsr     $974.w
01031A: 544F           addq.w  #2, A7
01031C: 609C           bra     $102ba
01031E: 3545 005C      move.w  D5, ($5c,A2)
010322: 357C 0020 0088 move.w  #$20, ($88,A2)
010328: 6000 F2AE      bra     $f5d8
