00F7A0: 3B7C 00B8 0786 move.w  #$b8, ($786,A5)
00F7A6: 4EBA FF0E      jsr     (-$f2,PC) ; ($f6b6)
00F7AA: 6416           bcc     $f7c2
00F7AC: 2007           move.l  D7, D0
00F7AE: 4840           swap    D0
00F7B0: 0C40 1000      cmpi.w  #$1000, D0
00F7B4: 6B0C           bmi     $f7c2
00F7B6: 7008           moveq   #$8, D0
00F7B8: 4EB8 52BE      jsr     $52be.w
00F7BC: 3B7C 00BA 0786 move.w  #$ba, ($786,A5)
00F7C2: 4EBA 1442      jsr     ($1442,PC) ; ($10c06)
00F7C6: 7078           moveq   #$78, D0
00F7C8: 4A2D 07A1      tst.b   ($7a1,A5)
00F7CC: 6604           bne     $f7d2
00F7CE: D040           add.w   D0, D0
00F7D0: 6010           bra     $f7e2
00F7D2: 41ED 06C2      lea     ($6c2,A5), A0
00F7D6: 1212           move.b  (A2), D1
00F7D8: 0241 0001      andi.w  #$1, D1
00F7DC: 11BC 0005 1000 move.b  #$5, (A0,D1.w)
00F7E2: 3B40 0778      move.w  D0, ($778,A5)
00F7E6: 47FA FFA6      lea     (-$5a,PC) ; ($f78e), A3
00F7EA: 3E1B           move.w  (A3)+, D7
00F7EC: 5347           subq.w  #1, D7
00F7EE: 6E0A           bgt     $f7fa
00F7F0: 544B           addq.w  #2, A3
00F7F2: 3E1B           move.w  (A3)+, D7
00F7F4: 6A04           bpl     $f7fa
00F7F6: D6C7           adda.w  D7, A3
00F7F8: 60F0           bra     $f7ea
00F7FA: 4EBA 147E      jsr     ($147e,PC) ; ($10c7a)
00F7FE: 4EBA 1552      jsr     ($1552,PC) ; ($10d52)
00F802: 4EBA E2D0      jsr     (-$1d30,PC) ; ($dad4)
00F806: 302D FC48      move.w  (-$3b8,A5), D0
00F80A: 303B 0320 FF7C move.w  (-$84,PC,D0.w*2), D0
00F810: D053           add.w   (A3), D0
00F812: 4EBA 15C2      jsr     ($15c2,PC) ; ($10dd6)
00F816: 3F3C 0001      move.w  #$1, -(A7)
00F81A: 4EB8 0974      jsr     $974.w
00F81E: 544F           addq.w  #2, A7
00F820: 536D 0778      subq.w  #1, ($778,A5)
00F824: 6EC6           bgt     $f7ec
00F826: 4A2D 07A1      tst.b   ($7a1,A5)
00F82A: 6600 01C6      bne     $f9f2
00F82E: 6000 FDA8      bra     $f5d8
