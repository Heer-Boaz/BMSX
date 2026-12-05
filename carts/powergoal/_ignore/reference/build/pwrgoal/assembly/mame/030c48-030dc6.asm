030C48: 4A2B 0016           tst.b   ($16,A3)
030C4C: 6608                bne     $30c56
030C4E: 302A 00C2           move.w  ($c2,A2), D0
030C52: 6A00 0478           bpl     $310cc
030C56: 4A2D 3B48           tst.b   ($3b48,A5)
030C5A: 6B74                bmi     $30cd0
030C5C: 302A 0024           move.w  ($24,A2), D0
030C60: B06B 0024           cmp.w   ($24,A3), D0
030C64: 6600 04B8           bne     $3111e
030C68: 4A2B 0016           tst.b   ($16,A3)
030C6C: 6600 04F2           bne     $31160
030C70: 322D 0122           move.w  ($122,A5), D1
030C74: 5341                subq.w  #1, D1
030C76: D241                add.w   D1, D1
030C78: 7400                moveq   #$0, D2
030C7A: 142A 004A           move.b  ($4a,A2), D2
030C7E: E24A                lsr.w   #1, D2
030C80: D42A 0047           add.b   ($47,A2), D2
030C84: E24A                lsr.w   #1, D2
030C86: D242                add.w   D2, D1
030C88: 302D 8114           move.w  (-$7eec,A5), D0
030C8C: 0240 003F           andi.w  #$3f, D0
030C90: B041                cmp.w   D1, D0
030C92: 630C                bls     $30ca0
030C94: 0240 001F           andi.w  #$1f, D0
030C98: B041                cmp.w   D1, D0
030C9A: 6326                bls     $30cc2
030C9C: 6000 04C2           bra     $31160
030CA0: 4EB9 0002 FF98      jsr     $2ff98.l
030CA6: 6600 0564           bne     $3120c
030CAA: 302A 0006           move.w  ($6,A2), D0
030CAE: 0640 1380           addi.w  #$1380, D0
030CB2: 0C40 2700           cmpi.w  #$2700, D0
030CB6: 620A                bhi     $30cc2
030CB8: 4EB9 0003 0012      jsr     $30012.l
030CBE: 6600 0560           bne     $31220
030CC2: 4EB9 0002 FE82      jsr     $2fe82.l
030CC8: 6600 0522           bne     $311ec
030CCC: 6000 0492           bra     $31160
030CD0: 082A 0006 0001      btst    #$6, ($1,A2)
030CD6: 6700 0446           beq     $3111e
030CDA: 4A2B 0016           tst.b   ($16,A3)
030CDE: 66FF FFFF EE2A      bne     $2fb0a; (2+)
030CE4: 0C6A 0040 00BC      cmpi.w  #$40, ($bc,A2)
030CEA: 6606                bne     $30cf2
030CEC: 4EF2 0161 00BE      jmp     ([$be,A2])
030CF2: 357C 0040 00BC      move.w  #$40, ($bc,A2)
030CF8: 257C 0003 0D04 00BE move.l  #$30d04, ($be,A2)
030D00: 426A 00BA           clr.w   ($ba,A2)
030D04: 4A6A 00BA           tst.w   ($ba,A2)
030D08: 6600 030A           bne     $31014
030D0C: 4EB9 0002 FE82      jsr     $2fe82.l
030D12: 6700 00BE           beq     $30dd2
030D16: 257C 0003 0D6E 00BE move.l  #$30d6e, ($be,A2)
030D1E: 7000                moveq   #$0, D0
030D20: 102A 0048           move.b  ($48,A2), D0
030D24: D02A 004A           add.b   ($4a,A2), D0
030D28: E648                lsr.w   #3, D0
030D2A: D06B 001A           add.w   ($1a,A3), D0
030D2E: 4440                neg.w   D0
030D30: 0640 000C           addi.w  #$c, D0
030D34: 3540 00BA           move.w  D0, ($ba,A2)
030D38: 4EB9 0002 FECE      jsr     $2fece.l
030D3E: 3540 00D8           move.w  D0, ($d8,A2)
030D42: 3541 008A           move.w  D1, ($8a,A2)
030D46: 3200                move.w  D0, D1
030D48: 926A 005C           sub.w   ($5c,A2), D1
030D4C: 0601 0098           addi.b  #-$68, D1
030D50: 0C01 0030           cmpi.b  #$30, D1
030D54: 6218                bhi     $30d6e
030D56: 357C 0000 00BA      move.w  #$0, ($ba,A2)
030D5C: 3540 005C           move.w  D0, ($5c,A2)
030D60: 0600 0080           addi.b  #-$80, D0
030D64: 3540 005E           move.w  D0, ($5e,A2)
030D68: 4EF9 0001 5442      jmp     $15442.l
030D6E: 536A 00BA           subq.w  #1, ($ba,A2)
030D72: 6B00 0016           bmi     $30d8a
030D76: 4EB9 0003 02E0      jsr     $302e0.l
030D7C: 3540 005C           move.w  D0, ($5c,A2)
030D80: 342A 0042           move.w  ($42,A2), D2
030D84: 4EF9 0002 F9F0      jmp     $2f9f0.l
030D8A: 356A 00D8 005C      move.w  ($d8,A2), ($5c,A2)
030D90: 322D E860           move.w  (-$17a0,A5), D1
030D94: 0241 0003           andi.w  #$3, D1
030D98: 0C41 0001           cmpi.w  #$1, D1
030D9C: 6216                bhi     $30db4
030D9E: 302A 005C           move.w  ($5c,A2), D0
030DA2: EA48                lsr.w   #5, D0
030DA4: 4A41                tst.w   D1
030DA6: 6704                beq     $30dac
030DA8: 0640 0008           addi.w  #$8, D0
030DAC: 157B 0120 0256 0029 move.b  ($256,PC,D0.w), ($29,A2)
030DB4: 302A 008A           move.w  ($8a,A2), D0
030DB8: 4EBB 0521 000C      jsr     ([$c,PC,D0.w*4])
030DBE: 157C 00FF 0029      move.b  #$ff, ($29,A2)
030DC4: 4E75                rts
