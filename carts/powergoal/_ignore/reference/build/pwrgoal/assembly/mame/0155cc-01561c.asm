0155CC: 426A 0088      clr.w   ($88,A2)
0155D0: 426A 0004      clr.w   ($4,A2)
0155D4: 47F9 0001 55C4 lea     $155c4.l, A3
0155DA: 4A2A 00AD      tst.b   ($ad,A2)
0155DE: 6616           bne     $155f6
0155E0: 157C 0011 00AD move.b  #$11, ($ad,A2)
0155E6: 522A 00AC      addq.b  #1, ($ac,A2)
0155EA: 0C2A 0003 00AC cmpi.b  #$3, ($ac,A2)
0155F0: 6D04           blt     $155f6
0155F2: 422A 00AC      clr.b   ($ac,A2)
0155F6: 532A 00AD      subq.b  #1, ($ad,A2)
0155FA: 7200           moveq   #$0, D1
0155FC: 122A 00AC      move.b  ($ac,A2), D1
015600: 7A00           moveq   #$0, D5
015602: 4A41           tst.w   D1
015604: 6706           beq     $1560c
015606: 5341           subq.w  #1, D1
015608: 5045           addq.w  #8, D5
01560A: 60F6           bra     $15602
01560C: 6100 23C2      bsr     $179d0
015610: 3F3C 0001      move.w  #$1, -(A7)
015614: 4EB8 0974      jsr     $974.w
015618: 544F           addq.w  #2, A7
01561A: 4E75           rts
