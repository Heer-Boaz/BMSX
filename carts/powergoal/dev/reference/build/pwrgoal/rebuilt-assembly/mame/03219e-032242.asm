03219E: 4A2D 3B48      tst.b   ($3b48,A5)
0321A2: 6B00 FA4C      bmi     $31bf0
0321A6: 0C6A 00F0 0072 cmpi.w  #$f0, ($72,A2)
0321AC: 6200 FA42      bhi     $31bf0
0321B0: 302A 000A      move.w  ($a,A2), D0
0321B4: 0640 0020      addi.w  #$20, D0
0321B8: B06D 3B52      cmp.w   ($3b52,A5), D0
0321BC: 6E00 FA32      bgt     $31bf0
0321C0: 0640 0220      addi.w  #$220, D0
0321C4: B06D 3B52      cmp.w   ($3b52,A5), D0
0321C8: 6D00 FA26      blt     $31bf0
0321CC: 6000 FA08      bra     $31bd6
0321D0: 4CAA 001C 0006 movem.w ($6,A2), D2-D4
0321D6: 4EB8 45FA      jsr     $45fa.w
0321DA: 3202           move.w  D2, D1
0321DC: 0641 00E0      addi.w  #$e0, D1
0321E0: 0C41 01C0      cmpi.w  #$1c0, D1
0321E4: 6454           bcc     $3223a
0321E6: 3203           move.w  D3, D1
0321E8: 0641 0080      addi.w  #$80, D1
0321EC: 0C41 0180      cmpi.w  #$180, D1
0321F0: 6448           bcc     $3223a
0321F2: 2540 0054      move.l  D0, ($54,A2)
0321F6: 7A00           moveq   #$0, D5
0321F8: 0C80 0002 0000 cmpi.l  #$20000, D0
0321FE: 6404           bcc     $32204
032200: D080           add.l   D0, D0
032202: 7A03           moveq   #$3, D5
032204: 4EB8 4730      jsr     $4730.w
032208: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
03220E: 302A 0020      move.w  ($20,A2), D0
032212: 4840           swap    D0
032214: 302A 005E      move.w  ($5e,A2), D0
032218: EA48           lsr.w   #5, D0
03221A: 303B 0320 0026 move.w  ($26,PC,D0.w*2), D0
032220: D06A 005A      add.w   ($5a,A2), D0
032224: DA6D FC48      add.w   (-$3b8,A5), D5
032228: D07B 5320 0028 add.w   ($28,PC,D5.w*2), D0
03222E: 4EB8 31A0      jsr     $31a0.w
032232: 7A00           moveq   #$0, D5
032234: 4EF9 0001 77FA jmp     $177fa.l
03223A: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
032240: 4E75           rts
