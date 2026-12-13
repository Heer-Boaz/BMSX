007BEC: 4EBA 001A      jsr     ($1a,PC) ; ($7c08)
007BF0: 7210           moveq   #$10, D1
007BF2: D22A 002D      add.b   ($2d,A2), D1
007BF6: EA49           lsr.w   #5, D1
007BF8: D240           add.w   D0, D1
007BFA: 7000           moveq   #$0, D0
007BFC: 3001           move.w  D1, D0
007BFE: 48AA 000C 0028 movem.w D2-D3, ($28,A2)
007C04: 4EF8 31A0      jmp     $31a0.w
007C08: 3202           move.w  D2, D1
007C0A: 0641 00E0      addi.w  #$e0, D1
007C0E: 0C41 01C0      cmpi.w  #$1c0, D1
007C12: 640C           bcc     $7c20
007C14: 3203           move.w  D3, D1
007C16: 0641 0070      addi.w  #$70, D1
007C1A: 0C41 0170      cmpi.w  #$170, D1
007C1E: 6502           bcs     $7c22
007C20: 584F           addq.w  #4, A7
007C22: 4E75           rts
007C24: 302A 000C      move.w  ($c,A2), D0
007C28: 322A 002E      move.w  ($2e,A2), D1
007C2C: 4EB8 4FB8      jsr     $4fb8.w
007C30: 6710           beq     $7c42
007C32: D000           add.b   D0, D0
007C34: D000           add.b   D0, D0
007C36: D12A 002F      add.b   D0, ($2f,A2)
007C3A: 356A 002E 002C move.w  ($2e,A2), ($2c,A2)
007C40: 4A00           tst.b   D0
007C42: 4E75           rts
007C44: 4CAA 0003 002E movem.w ($2e,A2), D0-D1
007C4A: 4EB8 2062      jsr     $2062.w
007C4E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
007C54: D440           add.w   D0, D2
007C56: D641           add.w   D1, D3
007C58: 48AA 000C 0006 movem.w D2-D3, ($6,A2)
007C5E: 4E75           rts
007C60: 3007           move.w  D7, D0
007C62: 4847           swap    D7
007C64: 3207           move.w  D7, D1
007C66: 4847           swap    D7
007C68: 906A 0006      sub.w   ($6,A2), D0
007C6C: 926A 0008      sub.w   ($8,A2), D1
007C70: 4EB8 4EA8      jsr     $4ea8.w
007C74: 3540 002E      move.w  D0, ($2e,A2)
007C78: 3540 002C      move.w  D0, ($2c,A2)
007C7C: 3541 000E      move.w  D1, ($e,A2)
007C80: 7400           moveq   #$0, D2
007C82: 342A 0030      move.w  ($30,A2), D2
007C86: 5242           addq.w  #1, D2
007C88: 3602           move.w  D2, D3
007C8A: 5202           addq.b  #1, D2
007C8C: 7000           moveq   #$0, D0
007C8E: E24B           lsr.w   #1, D3
007C90: 6402           bcc     $7c94
007C92: D143           addx.w  D3, D0
007C94: C4C3           mulu.w  D3, D2
007C96: D440           add.w   D0, D2
007C98: 302A 0032      move.w  ($32,A2), D0
007C9C: B242           cmp.w   D2, D1
007C9E: 41EA 0030      lea     ($30,A2), A0
007CA2: 6F0A           ble     $7cae
007CA4: 5250           addq.w  #1, (A0)
007CA6: B050           cmp.w   (A0), D0
007CA8: 6E0A           bgt     $7cb4
007CAA: 3080           move.w  D0, (A0)
007CAC: 6006           bra     $7cb4
007CAE: 5350           subq.w  #1, (A0)
007CB0: 6E02           bgt     $7cb4
007CB2: 4250           clr.w   (A0)
007CB4: 3550 0004      move.w  (A0), ($4,A2)
007CB8: 0C6A 0010 000E cmpi.w  #$10, ($e,A2)
007CBE: 6F2A           ble     $7cea
007CC0: 302A 002E      move.w  ($2e,A2), D0
007CC4: 3210           move.w  (A0), D1
007CC6: 4EB8 2062      jsr     $2062.w
007CCA: D16A 0006      add.w   D0, ($6,A2)
007CCE: D36A 0008      add.w   D1, ($8,A2)
007CD2: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
007CD8: 4EBA FEC8      jsr     (-$138,PC) ; ($7ba2)
007CDC: 3F3C 0001      move.w  #$1, -(A7)
007CE0: 4EB8 0974      jsr     $974.w
007CE4: 544F           addq.w  #2, A7
007CE6: 6000 FF78      bra     $7c60
007CEA: 4847           swap    D7
007CEC: 2547 0006      move.l  D7, ($6,A2)
007CF0: 426A 0004      clr.w   ($4,A2)
007CF4: 42AA 0030      clr.l   ($30,A2)
007CF8: 4E75           rts
