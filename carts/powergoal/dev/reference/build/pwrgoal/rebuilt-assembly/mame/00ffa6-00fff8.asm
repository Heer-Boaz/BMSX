00FFA6: 536D 0778      subq.w  #1, ($778,A5)
00FFAA: 6F08           ble     $ffb4
00FFAC: 584F           addq.w  #4, A7
00FFAE: D6C7           adda.w  D7, A3
00FFB0: 6000 FF98      bra     $ff4a
00FFB4: 49FA 0006      lea     ($6,PC) ; ($ffbc), A4
00FFB8: 6000 FF90      bra     $ff4a
00FFBC: 47FA FFDE      lea     (-$22,PC) ; ($ff9c), A3
00FFC0: 3E1B           move.w  (A3)+, D7
00FFC2: 5347           subq.w  #1, D7
00FFC4: 6E06           bgt     $ffcc
00FFC6: 544B           addq.w  #2, A3
00FFC8: 3E1B           move.w  (A3)+, D7
00FFCA: 6728           beq     $fff4
00FFCC: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
00FFD2: 4EB8 4580      jsr     $4580.w
00FFD6: 4EB8 4730      jsr     $4730.w
00FFDA: 302D FC48      move.w  (-$3b8,A5), D0
00FFDE: 303B 02B6      move.w  (-$4a,PC,D0.w*2), D0
00FFE2: D053           add.w   (A3), D0
00FFE4: 4EBA 0DF0      jsr     ($df0,PC) ; ($10dd6)
00FFE8: 3F3C 0001      move.w  #$1, -(A7)
00FFEC: 4EB8 0974      jsr     $974.w
00FFF0: 544F           addq.w  #2, A7
00FFF2: 60CE           bra     $ffc2
00FFF4: 6000 F5FA      bra     $f5f0
