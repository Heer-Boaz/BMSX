0070E0: EDD2 0010      bfffo   D0, (A2) {0:16}; (2+)
0070E4: 6714           beq     $70fa
0070E6: B02A 003C      cmp.b   ($3c,A2), D0
0070EA: 670E           beq     $70fa
0070EC: 51ED 0150      sf      ($150,A5)
0070F0: 1540 003C      move.b  D0, ($3c,A2)
0070F4: 4EFB 0521 FFAA jmp     ([-$56,PC,D0.w*4])
0070FA: 4879 0000 70E0 pea     $70e0.l
007100: 4EB8 0B7E      jsr     $b7e.w
007104: 584F           addq.w  #4, A7
007106: 4E75           rts
007108: 303C 0000      move.w  #$0, D0
00710C: 906A 0006      sub.w   ($6,A2), D0
007110: 323C 1200      move.w  #$1200, D1
007114: 926A 0008      sub.w   ($8,A2), D1
007118: 4EB8 4EA8      jsr     $4ea8.w
00711C: 7000           moveq   #$0, D0
00711E: 3001           move.w  D1, D0
007120: 80FC 003C      divu.w  #$3c, D0
007124: 0C40 0010      cmpi.w  #$10, D0
007128: 6C02           bge     $712c
00712A: 7010           moveq   #$10, D0
00712C: 3540 0032      move.w  D0, ($32,A2)
007130: 3E3C 1200      move.w  #$1200, D7
007134: 4847           swap    D7
007136: 3E3C 0000      move.w  #$0, D7
00713A: 4EBA 0B24      jsr     ($b24,PC) ; ($7c60)
00713E: 357C 00C0 000C move.w  #$c0, ($c,A2)
007144: 322A 002E      move.w  ($2e,A2), D1
007148: 026A 00FC 002E andi.w  #$fc, ($2e,A2)
00714E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
007154: 4EBA 0A20      jsr     ($a20,PC) ; ($7b76)
007158: 3F3C 0001      move.w  #$1, -(A7)
00715C: 4EB8 0974      jsr     $974.w
007160: 544F           addq.w  #2, A7
007162: 4EBA 0AC0      jsr     ($ac0,PC) ; ($7c24)
007166: 66E6           bne     $714e
007168: 426A 0030      clr.w   ($30,A2)
00716C: 357C 00C0 002E move.w  #$c0, ($2e,A2)
007172: 526D 06DE      addq.w  #1, ($6de,A5)
007176: 6000 FE30      bra     $6fa8
