030EF0: 4EB9 0003 00B6      jsr     $300b6.l
030EF6: 6000 0040           bra     $30f38
030EFA: 4EB9 0003 00F4      jsr     $300f4.l
030F00: 6036                bra     $30f38
030F02: 4CAD 0003 3BCC      movem.w ($3bcc,A5), D0-D1
030F08: 4A2B 0017           tst.b   ($17,A3)
030F0C: 6706                beq     $30f14
030F0E: 4CAD 0003 3BD0      movem.w ($3bd0,A5), D0-D1
030F14: 0C41 1600           cmpi.w  #$1600, D1
030F18: 6300 00FA           bls     $31014
030F1C: 0600 0010           addi.b  #$10, D0
030F20: 0240 00E0           andi.w  #$e0, D0
030F24: 0C41 0E80           cmpi.w  #$e80, D1
030F28: 6304                bls     $30f2e
030F2A: 323C 0E80           move.w  #$e80, D1
030F2E: 357C 0028 008A      move.w  #$28, ($8a,A2)
030F34: 3541 008C           move.w  D1, ($8c,A2)
030F38: 257C 0003 0F80 00BE move.l  #$30f80, ($be,A2)
030F40: 7200                moveq   #$0, D1
030F42: 122A 0048           move.b  ($48,A2), D1
030F46: E449                lsr.w   #2, D1
030F48: D26B 001A           add.w   ($1a,A3), D1
030F4C: 4441                neg.w   D1
030F4E: 0641 0014           addi.w  #$14, D1
030F52: 3541 00BA           move.w  D1, ($ba,A2)
030F56: 3540 00D8           move.w  D0, ($d8,A2)
030F5A: 3200                move.w  D0, D1
030F5C: 926A 005C           sub.w   ($5c,A2), D1
030F60: 0601 0098           addi.b  #-$68, D1
030F64: 0C01 0030           cmpi.b  #$30, D1
030F68: 6216                bhi     $30f80
030F6A: 516A 00BA           subq.w  #8, ($ba,A2)
030F6E: 3540 005C           move.w  D0, ($5c,A2)
030F72: 0600 0080           addi.b  #-$80, D0
030F76: 3540 005E           move.w  D0, ($5e,A2)
030F7A: 4EF9 0001 5442      jmp     $15442.l
030F80: 536A 00BA           subq.w  #1, ($ba,A2)
030F84: 6B00 0016           bmi     $30f9c
030F88: 4EB9 0003 02E0      jsr     $302e0.l
030F8E: 3540 005C           move.w  D0, ($5c,A2)
030F92: 342A 0042           move.w  ($42,A2), D2
030F96: 4EF9 0002 F9F0      jmp     $2f9f0.l
030F9C: 356A 00D8 005C      move.w  ($d8,A2), ($5c,A2)
030FA2: 0C6A 0440 008C      cmpi.w  #$440, ($8c,A2)
030FA8: 63FF FFFE 47E6      bls     $15790; (2+)
030FAE: 322D E860           move.w  (-$17a0,A5), D1
030FB2: 0241 0007           andi.w  #$7, D1
030FB6: 0C41 0001           cmpi.w  #$1, D1
030FBA: 62FF FFFE 47FC      bhi     $157b8; (2+)
030FC0: 302A 005C           move.w  ($5c,A2), D0
030FC4: EA48                lsr.w   #5, D0
030FC6: 4A41                tst.w   D1
030FC8: 6704                beq     $30fce
030FCA: 0640 0008           addi.w  #$8, D0
030FCE: 157B 0120 0034 0029 move.b  ($34,PC,D0.w), ($29,A2)
030FD6: 4EB9 0001 57B8      jsr     $157b8.l
030FDC: 157C 00FF 0029      move.b  #$ff, ($29,A2)
030FE2: 4E75                rts
