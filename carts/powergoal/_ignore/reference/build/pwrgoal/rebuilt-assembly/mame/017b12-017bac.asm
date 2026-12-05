017B12: 4A32 0162 0066 0019 tst.b   ([$66,A2],$19)
017B1A: 6626                bne     $17b42
017B1C: 0C6D 0018 3B84      cmpi.w  #$18, ($3b84,A5)
017B22: 6F5A                ble     $17b7e
017B24: 1028 0048           move.b  ($48,A0), D0
017B28: E200                asr.b   #1, D0
017B2A: D028 0046           add.b   ($46,A0), D0
017B2E: 322D 8114           move.w  (-$7eec,A5), D1
017B32: 0201 001F           andi.b  #$1f, D1
017B36: 0601 0004           addi.b  #$4, D1
017B3A: D22A 0046           add.b   ($46,A2), D1
017B3E: B200                cmp.b   D0, D1
017B40: 633C                bls     $17b7e
017B42: 4EF9 0003 2BD8      jmp     $32bd8.l
017B48: 4A32 0162 0066 0019 tst.b   ([$66,A2],$19)
017B50: 6626                bne     $17b78
017B52: 0C6D 0018 3B84      cmpi.w  #$18, ($3b84,A5)
017B58: 6F24                ble     $17b7e
017B5A: 1028 0048           move.b  ($48,A0), D0
017B5E: E200                asr.b   #1, D0
017B60: D028 0046           add.b   ($46,A0), D0
017B64: 322D 8114           move.w  (-$7eec,A5), D1
017B68: 0201 000F           andi.b  #$f, D1
017B6C: 0601 0002           addi.b  #$2, D1
017B70: D22A 0046           add.b   ($46,A2), D1
017B74: B200                cmp.b   D0, D1
017B76: 6306                bls     $17b7e
017B78: 4EF9 0003 2BD8      jmp     $32bd8.l
017B7E: 302A 007E           move.w  ($7e,A2), D0
017B82: 0600 0080           addi.b  #-$80, D0
017B86: 9028 005F           sub.b   ($5f,A0), D0
017B8A: 6B08                bmi     $17b94
017B8C: 117C 0001 00FD      move.b  #$1, ($fd,A0)
017B92: 6006                bra     $17b9a
017B94: 117C 00FF 00FD      move.b  #$ff, ($fd,A0)
017B9A: 302A 007E           move.w  ($7e,A2), D0
017B9E: 902A 005F           sub.b   ($5f,A2), D0
017BA2: 6A00 DA90           bpl     $15634
017BA6: 4EF9 0001 563C      jmp     $1563c.l
