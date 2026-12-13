00F6F2: 3B7C 00B8 0786 move.w  #$b8, ($786,A5)
00F6F8: 4EBA FFBC      jsr     (-$44,PC) ; ($f6b6)
00F6FC: 6416           bcc     $f714
00F6FE: 2007           move.l  D7, D0
00F700: 4840           swap    D0
00F702: 0C40 1000      cmpi.w  #$1000, D0
00F706: 6B0C           bmi     $f714
00F708: 7008           moveq   #$8, D0
00F70A: 4EB8 52BE      jsr     $52be.w
00F70E: 3B7C 00BA 0786 move.w  #$ba, ($786,A5)
00F714: 4EBA 14F0      jsr     ($14f0,PC) ; ($10c06)
00F718: 7002           moveq   #$2, D0
00F71A: 4A2D 07A1      tst.b   ($7a1,A5)
00F71E: 6604           bne     $f724
00F720: D000           add.b   D0, D0
00F722: 6010           bra     $f734
00F724: 41ED 06C2      lea     ($6c2,A5), A0
00F728: 1212           move.b  (A2), D1
00F72A: 0241 0001      andi.w  #$1, D1
00F72E: 11BC 0005 1000 move.b  #$5, (A0,D1.w)
00F734: 3B40 0778      move.w  D0, ($778,A5)
00F738: 47FA FFA6      lea     (-$5a,PC) ; ($f6e0), A3
00F73C: 3E1B           move.w  (A3)+, D7
00F73E: 5347           subq.w  #1, D7
00F740: 6E10           bgt     $f752
00F742: 544B           addq.w  #2, A3
00F744: 3E1B           move.w  (A3)+, D7
00F746: 6A0A           bpl     $f752
00F748: 536D 0778      subq.w  #1, ($778,A5)
00F74C: 6F2E           ble     $f77c
00F74E: D6C7           adda.w  D7, A3
00F750: 60EA           bra     $f73c
00F752: 4EBA 1526      jsr     ($1526,PC) ; ($10c7a)
00F756: 4EBA 15FA      jsr     ($15fa,PC) ; ($10d52)
00F75A: 4EBA E378      jsr     (-$1c88,PC) ; ($dad4)
00F75E: 2005           move.l  D5, D0
00F760: 302D FC48      move.w  (-$3b8,A5), D0
00F764: 303B 0320 FF74 move.w  (-$8c,PC,D0.w*2), D0
00F76A: D053           add.w   (A3), D0
00F76C: 4EB8 31A0      jsr     $31a0.w
00F770: 3F3C 0001      move.w  #$1, -(A7)
00F774: 4EB8 0974      jsr     $974.w
00F778: 544F           addq.w  #2, A7
00F77A: 60C2           bra     $f73e
00F77C: 4A2D 07A1      tst.b   ($7a1,A5)
00F780: 6600 0270      bne     $f9f2
00F784: 6000 FE52      bra     $f5d8
