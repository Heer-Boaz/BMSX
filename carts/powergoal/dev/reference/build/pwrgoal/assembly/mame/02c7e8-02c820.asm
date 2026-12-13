02C7E8: 4A2D 06EB tst.b   ($6eb,A5)
02C7EC: 6730      beq     $2c81e
02C7EE: 4A2D 06EA tst.b   ($6ea,A5)
02C7F2: 662A      bne     $2c81e
02C7F4: 2F02      move.l  D2, -(A7)
02C7F6: 7203      moveq   #$3, D1
02C7F8: 41ED 3DC8 lea     ($3dc8,A5), A0
02C7FC: 0300      btst    D1, D0
02C7FE: 6714      beq     $2c814
02C800: 1428 0002 move.b  ($2,A0), D2
02C804: 0202 0070 andi.b  #$70, D2
02C808: 0C02 0070 cmpi.b  #$70, D2
02C80C: 6706      beq     $2c814
02C80E: 50ED 06EA st      ($6ea,A5)
02C812: 6008      bra     $2c81c
02C814: 41E8 FF80 lea     (-$80,A0), A0
02C818: 51C9 FFE2 dbra    D1, $2c7fc
02C81C: 241F      move.l  (A7)+, D2
02C81E: 4E75      rts
