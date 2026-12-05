00FE08: 3B7C 00B8 0786      move.w  #$b8, ($786,A5)
00FE0E: 4EBA 0D6A           jsr     ($d6a,PC) ; ($10b7a)
00FE12: 4EBA 0DCE           jsr     ($dce,PC) ; ($10be2)
00FE16: 7040                moveq   #$40, D0
00FE18: 0C6A 1000 0008      cmpi.w  #$1000, ($8,A2)
00FE1E: 6A06                bpl     $fe26
00FE20: 4400                neg.b   D0
00FE22: 3A3C 0003           move.w  #$3, D5
00FE26: 3540 005E           move.w  D0, ($5e,A2)
00FE2A: 3540 005C           move.w  D0, ($5c,A2)
00FE2E: 4EB8 1FBE           jsr     $1fbe.w
00FE32: 0240 000C           andi.w  #$c, D0
00FE36: 207B 00C0           movea.l (-$40,PC,D0.w), A0
00FE3A: 3B58 0778           move.w  (A0)+, ($778,A5)
00FE3E: 2C08                move.l  A0, D6
00FE40: 49FA 005A           lea     ($5a,PC) ; ($fe9c), A4
00FE44: 2B7C 0000 FD4E 0782 move.l  #$fd4e, ($782,A5)
00FE4C: 600C                bra     $fe5a
00FE4E: 3E1B                move.w  (A3)+, D7
00FE50: 5347                subq.w  #1, D7
00FE52: 6E16                bgt     $fe6a
00FE54: 544B                addq.w  #2, A3
00FE56: 3E1B                move.w  (A3)+, D7
00FE58: 660A                bne     $fe64
00FE5A: CD88                exg     D6, A0
00FE5C: 47D0                lea     (A0), A3
00FE5E: D6D8                adda.w  (A0)+, A3
00FE60: CD88                exg     D6, A0
00FE62: 60EA                bra     $fe4e
00FE64: 6A04                bpl     $fe6a
00FE66: 4887                ext.w   D7
00FE68: 4E94                jsr     (A4)
00FE6A: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
00FE70: 4EB8 4580           jsr     $4580.w
00FE74: 4EB8 4730           jsr     $4730.w
00FE78: 2005                move.l  D5, D0
00FE7A: 302D FC48           move.w  (-$3b8,A5), D0
00FE7E: 3035 0325 0782      move.w  ([$782,A5],D0.w*2), D0
00FE84: D053                add.w   (A3), D0
00FE86: D045                add.w   D5, D0
00FE88: 4EB8 31A0           jsr     $31a0.w
00FE8C: 3F3C 0001           move.w  #$1, -(A7)
00FE90: 4EB8 0974           jsr     $974.w
00FE94: 544F                addq.w  #2, A7
00FE96: 60B8                bra     $fe50
00FE98: 6000 F756           bra     $f5f0
00FE9C: 3F3C 0086           move.w  #$86, -(A7)
00FEA0: 4EB8 1886           jsr     $1886.w
00FEA4: 548F                addq.l  #2, A7
00FEA6: 536D 0778           subq.w  #1, ($778,A5)
00FEAA: 6E08                bgt     $feb4
00FEAC: CD88                exg     D6, A0
00FEAE: 49D0                lea     (A0), A4
00FEB0: D8D8                adda.w  (A0)+, A4
00FEB2: CD88                exg     D6, A0
00FEB4: 4E75                rts
00FEB6: 584F                addq.w  #4, A7
00FEB8: 47FA FDCC           lea     (-$234,PC) ; ($fc86), A3
00FEBC: 7E00                moveq   #$0, D7
00FEBE: 2B7C 0000 FC56 0782 move.l  #$fc56, ($782,A5)
00FEC6: 4A45                tst.w   D5
00FEC8: 6704                beq     $fece
00FECA: 3A3C 0004           move.w  #$4, D5
00FECE: 49FA FE70           lea     (-$190,PC) ; ($fd40), A4
00FED2: 6000 FE00           bra     $fcd4
