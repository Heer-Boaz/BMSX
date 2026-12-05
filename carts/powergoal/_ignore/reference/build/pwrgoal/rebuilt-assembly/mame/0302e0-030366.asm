0302E0: 0C6A 0380 0008 cmpi.w  #$380, ($8,A2)
0302E6: 6D46           blt     $3032e
0302E8: 0C6A 1C80 0008 cmpi.w  #$1c80, ($8,A2)
0302EE: 6E3E           bgt     $3032e
0302F0: 0C6A E540 0006 cmpi.w  #-$1ac0, ($6,A2)
0302F6: 6D36           blt     $3032e
0302F8: 0C6A 1AC0 0006 cmpi.w  #$1ac0, ($6,A2)
0302FE: 6E2E           bgt     $3032e
030300: 302A 00D8      move.w  ($d8,A2), D0
030304: 902A 005D      sub.b   ($5d,A2), D0
030308: 6B12           bmi     $3031c
03030A: 0C00 000E      cmpi.b  #$e, D0
03030E: 6F1E           ble     $3032e
030310: 302A 005C      move.w  ($5c,A2), D0
030314: 0600 000E      addi.b  #$e, D0
030318: 7200           moveq   #$0, D1
03031A: 4E75           rts
03031C: 0C00 00F2      cmpi.b  #-$e, D0
030320: 6C0C           bge     $3032e
030322: 302A 005C      move.w  ($5c,A2), D0
030326: 0400 000E      subi.b  #$e, D0
03032A: 7200           moveq   #$0, D1
03032C: 4E75           rts
03032E: 302A 00D8      move.w  ($d8,A2), D0
030332: 72FF           moveq   #-$1, D1
030334: 4E75           rts
030336: 0C41 0400      cmpi.w  #$400, D1
03033A: 6426           bcc     $30362
03033C: 0600 0010      addi.b  #$10, D0
030340: 0240 00E0      andi.w  #$e0, D0
030344: 3400           move.w  D0, D2
030346: E64A           lsr.w   #3, D2
030348: E049           lsr.w   #8, D1
03034A: D441           add.w   D1, D2
03034C: 343B 2320 0018 move.w  ($18,PC,D2.w*2), D2
030352: 6B0E           bmi     $30362
030354: 3540 005C      move.w  D0, ($5c,A2)
030358: 4EBB 2521 004C jsr     ([$4c,PC,D2.w*4])
03035E: 7000           moveq   #$0, D0
030360: 4E75           rts
030362: 70FF           moveq   #-$1, D0
030364: 4E75           rts
