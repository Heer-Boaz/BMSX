031E42: 4A2D 3B48      tst.b   ($3b48,A5)
031E46: 6B00 FDA8      bmi     $31bf0
031E4A: 0C6A 00F0 0072 cmpi.w  #$f0, ($72,A2)
031E50: 6200 FD9E      bhi     $31bf0
031E54: 302A 000A      move.w  ($a,A2), D0
031E58: B06D 3B52      cmp.w   ($3b52,A5), D0
031E5C: 6E00 FD92      bgt     $31bf0
031E60: 0640 0260      addi.w  #$260, D0
031E64: B06D 3B52      cmp.w   ($3b52,A5), D0
031E68: 6D00 FD86      blt     $31bf0
031E6C: 6000 FD68      bra     $31bd6
031E70: DF6A 009A      add.w   D7, ($9a,A2)
031E74: 302A 009A      move.w  ($9a,A2), D0
031E78: E240           asr.w   #1, D0
031E7A: 3540 000A      move.w  D0, ($a,A2)
031E7E: 5747           subq.w  #3, D7
031E80: 4E75           rts
031E82: 4CAA 001C 0006 movem.w ($6,A2), D2-D4
031E88: 4EB8 45FA      jsr     $45fa.w
031E8C: 3202           move.w  D2, D1
031E8E: 0641 00E0      addi.w  #$e0, D1
031E92: 0C41 01C0      cmpi.w  #$1c0, D1
031E96: 6452           bcc     $31eea
031E98: 3203           move.w  D3, D1
031E9A: 0641 0080      addi.w  #$80, D1
031E9E: 0C41 0180      cmpi.w  #$180, D1
031EA2: 6446           bcc     $31eea
031EA4: 2540 0054      move.l  D0, ($54,A2)
031EA8: 7A00           moveq   #$0, D5
031EAA: 0C80 0002 0000 cmpi.l  #$20000, D0
031EB0: 6404           bcc     $31eb6
031EB2: D080           add.l   D0, D0
031EB4: 7A03           moveq   #$3, D5
031EB6: 4EB8 4730      jsr     $4730.w
031EBA: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
031EC0: 302A 0020      move.w  ($20,A2), D0
031EC4: 4840           swap    D0
031EC6: 302A 005E      move.w  ($5e,A2), D0
031ECA: E848           lsr.w   #4, D0
031ECC: 0240 000C      andi.w  #$c, D0
031ED0: D06A 005A      add.w   ($5a,A2), D0
031ED4: DA6D FC48      add.w   (-$3b8,A5), D5
031ED8: D07B 5320 0018 add.w   ($18,PC,D5.w*2), D0
031EDE: 4EB8 31A0      jsr     $31a0.w
031EE2: 7A00           moveq   #$0, D5
031EE4: 4EF9 0001 77FA jmp     $177fa.l
031EEA: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
031EF0: 4E75           rts
