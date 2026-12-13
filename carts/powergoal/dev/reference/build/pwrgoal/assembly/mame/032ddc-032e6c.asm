032DDC: 4EBA 000E      jsr     ($e,PC) ; ($32dec)
032DE0: 3F3C 0001      move.w  #$1, -(A7)
032DE4: 4EB8 0974      jsr     $974.w
032DE8: 544F           addq.w  #2, A7
032DEA: 4E75           rts
032DEC: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
032DF2: 4EB8 4580      jsr     $4580.w
032DF6: 3202           move.w  D2, D1
032DF8: 0641 00E0      addi.w  #$e0, D1
032DFC: 0C41 01C0      cmpi.w  #$1c0, D1
032E00: 6462           bcc     $32e64
032E02: 3203           move.w  D3, D1
032E04: 0641 0080      addi.w  #$80, D1
032E08: 0C41 0180      cmpi.w  #$180, D1
032E0C: 6456           bcc     $32e64
032E0E: 2540 0054      move.l  D0, ($54,A2)
032E12: 7A00           moveq   #$0, D5
032E14: 4EB8 4730      jsr     $4730.w
032E18: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
032E1E: 302A 0020      move.w  ($20,A2), D0
032E22: 4840           swap    D0
032E24: 302A 0088      move.w  ($88,A2), D0
032E28: E448           lsr.w   #2, D0
032E2A: 0C40 0001      cmpi.w  #$1, D0
032E2E: 6404           bcc     $32e34
032E30: 303C 0001      move.w  #$1, D0
032E34: D06A 0058      add.w   ($58,A2), D0
032E38: 0C40 0050      cmpi.w  #$50, D0
032E3C: 6502           bcs     $32e40
032E3E: 4240           clr.w   D0
032E40: 3540 0058      move.w  D0, ($58,A2)
032E44: 0240 0078      andi.w  #$78, D0
032E48: 322A 005E      move.w  ($5e,A2), D1
032E4C: 0601 0010      addi.b  #$10, D1
032E50: EA49           lsr.w   #5, D1
032E52: D041           add.w   D1, D0
032E54: DA6D FC48      add.w   (-$3b8,A5), D5
032E58: D07B 5320 0012 add.w   ($12,PC,D5.w*2), D0
032E5E: 4EF9 0000 31A0 jmp     $31a0.l
032E64: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
032E6A: 4E75           rts
