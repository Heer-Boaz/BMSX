01086E: 41ED 23C8      lea     ($23c8,A5), A0
010872: 6104           bsr     $10878
010874: 41ED 2EC8      lea     ($2ec8,A5), A0
010878: 7209           moveq   #$9, D1
01087A: 6002           bra     $1087e
01087C: 720A           moveq   #$a, D1
01087E: B1CA           cmpa.l  A2, A0
010880: 6718           beq     $1089a
010882: 4A50           tst.w   (A0)
010884: 6F14           ble     $1089a
010886: 08E8 0000 003D bset    #$0, ($3d,A0)
01088C: 3140 003E      move.w  D0, ($3e,A0)
010890: 3F28 0022      move.w  ($22,A0), -(A7)
010894: 4EB8 0B8A      jsr     $b8a.w
010898: 544F           addq.w  #2, A7
01089A: 41E8 0100      lea     ($100,A0), A0
01089E: 51C9 FFDE      dbra    D1, $1087e
0108A2: 4E75           rts
0108A4: 7C0A           moveq   #$a, D6
0108A6: 7000           moveq   #$0, D0
0108A8: 6004           bra     $108ae
