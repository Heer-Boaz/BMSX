016C16: 426A 0088      clr.w   ($88,A2)
016C1A: 0C6D 0003 0090 cmpi.w  #$3, ($90,A5)
016C20: 6708           beq     $16c2a
016C22: 7E00           moveq   #$0, D7
016C24: 1E2A 0046      move.b  ($46,A2), D7
016C28: 6004           bra     $16c2e
016C2A: 3E3C 0078      move.w  #$78, D7
016C2E: 47F9 0001 6C06 lea     $16c06.l, A3
016C34: 7A00           moveq   #$0, D5
016C36: 6100 0E02      bsr     $17a3a
016C3A: 3F3C 0001      move.w  #$1, -(A7)
016C3E: 4EB8 0974      jsr     $974.w
016C42: 544F           addq.w  #2, A7
016C44: 51CF FFE8      dbra    D7, $16c2e
016C48: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
016C4E: 49FA FEF8      lea     (-$108,PC) ; ($16b48), A4
016C52: 47FA FFBA      lea     (-$46,PC) ; ($16c0e), A3
016C56: 4EBA 06CA      jsr     ($6ca,PC) ; ($17322)
016C5A: 426A 003C      clr.w   ($3c,A2)
016C5E: 0252 3FFF      andi.w  #$3fff, (A2)
016C62: 0892 0007      bclr    #$7, (A2)
016C66: 4EFA DF40      jmp     (-$20c0,PC) ; ($14ba8)
