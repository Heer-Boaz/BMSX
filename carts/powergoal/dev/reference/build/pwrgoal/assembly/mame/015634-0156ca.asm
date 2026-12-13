015634: 47F9 0001 561C lea     $1561c.l, A3
01563A: 6006           bra     $15642
01563C: 47F9 0001 5624 lea     $15624.l, A3
015642: 302D FC48      move.w  (-$3b8,A5), D0
015646: 3A3B 02E4      move.w  (-$1c,PC,D0.w*2), D5
01564A: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
015650: 4EBA 1A8A      jsr     ($1a8a,PC) ; ($170dc)
015654: 4EB9 0000 DAD4 jsr     $dad4.l
01565A: 302D FC48      move.w  (-$3b8,A5), D0
01565E: 3033 0200      move.w  (A3,D0.w*2), D0
015662: 4A6A 00B2      tst.w   ($b2,A2)
015666: 662E           bne     $15696
015668: 357C 000C 00B2 move.w  #$c, ($b2,A2)
01566E: 4A2A 00AE      tst.b   ($ae,A2)
015672: 6606           bne     $1567a
015674: 50EA 00AF      st      ($af,A2)
015678: 600C           bra     $15686
01567A: 082A 0001 00AE btst    #$1, ($ae,A2)
015680: 6704           beq     $15686
015682: 51EA 00AF      sf      ($af,A2)
015686: 4A2A 00AF      tst.b   ($af,A2)
01568A: 6706           beq     $15692
01568C: 522A 00AE      addq.b  #1, ($ae,A2)
015690: 6004           bra     $15696
015692: 532A 00AE      subq.b  #1, ($ae,A2)
015696: 536A 00B2      subq.w  #1, ($b2,A2)
01569A: 7200           moveq   #$0, D1
01569C: 122A 00AE      move.b  ($ae,A2), D1
0156A0: C3FC 0008      muls.w  #$8, D1
0156A4: D041           add.w   D1, D0
0156A6: 3F00           move.w  D0, -(A7)
0156A8: 302A 0020      move.w  ($20,A2), D0
0156AC: 4840           swap    D0
0156AE: 302A 005E      move.w  ($5e,A2), D0
0156B2: 0600 0010      addi.b  #$10, D0
0156B6: EA48           lsr.w   #5, D0
0156B8: D05F           add.w   (A7)+, D0
0156BA: 4EB8 31A0      jsr     $31a0.w
0156BE: 3F3C 0001      move.w  #$1, -(A7)
0156C2: 4EB8 0974      jsr     $974.w
0156C6: 544F           addq.w  #2, A7
0156C8: 4E75           rts
