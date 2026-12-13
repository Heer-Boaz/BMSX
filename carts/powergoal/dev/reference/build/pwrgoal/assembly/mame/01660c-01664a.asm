01660C: 4A2A 00AD      tst.b   ($ad,A2)
016610: 6616           bne     $16628
016612: 157C 0002 00AD move.b  #$2, ($ad,A2)
016618: 522A 00AC      addq.b  #1, ($ac,A2)
01661C: 0C2A 000A 00AC cmpi.b  #$a, ($ac,A2)
016622: 6D04           blt     $16628
016624: 422A 00AC      clr.b   ($ac,A2)
016628: 532A 00AD      subq.b  #1, ($ad,A2)
01662C: 303C 1BD4      move.w  #$1bd4, D0
016630: 7200           moveq   #$0, D1
016632: 322A 005E      move.w  ($5e,A2), D1
016636: 0601 0010      addi.b  #$10, D1
01663A: EA41           asr.w   #5, D1
01663C: C3FC 000A      muls.w  #$a, D1
016640: D041           add.w   D1, D0
016642: 7200           moveq   #$0, D1
016644: 122A 00AC      move.b  ($ac,A2), D1
016648: D041           add.w   D1, D0
