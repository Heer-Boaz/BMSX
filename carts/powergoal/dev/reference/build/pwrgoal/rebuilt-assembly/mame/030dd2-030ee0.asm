030DD2: 4EB9 0002 FF98      jsr     $2ff98.l
030DD8: 6700 00C0           beq     $30e9a
030DDC: 257C 0003 0E2C 00BE move.l  #$30e2c, ($be,A2)
030DE4: 7000                moveq   #$0, D0
030DE6: 102A 0048           move.b  ($48,A2), D0
030DEA: E448                lsr.w   #2, D0
030DEC: D06B 001A           add.w   ($1a,A3), D0
030DF0: 4440                neg.w   D0
030DF2: 0640 0012           addi.w  #$12, D0
030DF6: 3540 00BA           move.w  D0, ($ba,A2)
030DFA: 4EB9 0002 FFCC      jsr     $2ffcc.l
030E00: 3540 00D8           move.w  D0, ($d8,A2)
030E04: 3200                move.w  D0, D1
030E06: 926A 005C           sub.w   ($5c,A2), D1
030E0A: 0601 0098           addi.b  #-$68, D1
030E0E: 0C01 0030           cmpi.b  #$30, D1
030E12: 6218                bhi     $30e2c
030E14: 046A 0008 00BA      subi.w  #$8, ($ba,A2)
030E1A: 3540 005C           move.w  D0, ($5c,A2)
030E1E: 0600 0080           addi.b  #-$80, D0
030E22: 3540 005E           move.w  D0, ($5e,A2)
030E26: 4EF9 0001 5442      jmp     $15442.l
030E2C: 536A 00BA           subq.w  #1, ($ba,A2)
030E30: 6B00 0016           bmi     $30e48
030E34: 4EB9 0003 02E0      jsr     $302e0.l
030E3A: 3540 005C           move.w  D0, ($5c,A2)
030E3E: 342A 0042           move.w  ($42,A2), D2
030E42: 4EF9 0002 F9F0      jmp     $2f9f0.l
030E48: 356A 00D8 005C      move.w  ($d8,A2), ($5c,A2)
030E4E: 322D E860           move.w  (-$17a0,A5), D1
030E52: 0241 0003           andi.w  #$3, D1
030E56: 0C41 0001           cmpi.w  #$1, D1
030E5A: 6216                bhi     $30e72
030E5C: 302A 005C           move.w  ($5c,A2), D0
030E60: EA48                lsr.w   #5, D0
030E62: 4A41                tst.w   D1
030E64: 6704                beq     $30e6a
030E66: 0640 0008           addi.w  #$8, D0
030E6A: 157B 0120 0198 0029 move.b  ($198,PC,D0.w), ($29,A2)
030E72: 4EB9 0001 57B8      jsr     $157b8.l
030E78: 157C 00FF 0029      move.b  #$ff, ($29,A2)
030E7E: 4A2D 3B48           tst.b   ($3b48,A5)
030E82: 6B00 03F8           bmi     $3127c
030E86: 2072 0162 0066 003C movea.l ([$66,A2],$3c), A0
030E8E: 317C 0000 00C2      move.w  #$0, ($c2,A0)
030E94: 214A 00C4           move.l  A2, ($c4,A0)
030E98: 4E75                rts
030E9A: 302D 1B9C           move.w  ($1b9c,A5), D0
030E9E: D06B 001A           add.w   ($1a,A3), D0
030EA2: D040                add.w   D0, D0
030EA4: 4440                neg.w   D0
030EA6: 0640 00F0           addi.w  #$f0, D0
030EAA: B06D 3B84           cmp.w   ($3b84,A5), D0
030EAE: 6324                bls     $30ed4
030EB0: 4A6A 0078           tst.w   ($78,A2)
030EB4: 6B00 015E           bmi     $31014
030EB8: 302A 007E           move.w  ($7e,A2), D0
030EBC: 902A 005D           sub.b   ($5d,A2), D0
030EC0: 0600 0008           addi.b  #$8, D0
030EC4: E848                lsr.w   #4, D0
030EC6: 303B 0320 011C      move.w  ($11c,PC,D0.w*2), D0
030ECC: B06A 0080           cmp.w   ($80,A2), D0
030ED0: 6500 0142           bcs     $31014
030ED4: 4EB9 0003 0012      jsr     $30012.l
030EDA: 4EFB 0521 0004      jmp     ([$4,PC,D0.w*4])
