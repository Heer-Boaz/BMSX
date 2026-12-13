017960: 4CAA 001C 0006 movem.w ($6,A2), D2-D4
017966: 3F00           move.w  D0, -(A7)
017968: 4EB8 45FA      jsr     $45fa.w
01796C: 600C           bra     $1797a
01796E: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
017974: 3F00           move.w  D0, -(A7)
017976: 4EB8 4580      jsr     $4580.w
01797A: 3202           move.w  D2, D1
01797C: 0641 00E0      addi.w  #$e0, D1
017980: 0C41 01C0      cmpi.w  #$1c0, D1
017984: 6434           bcc     $179ba
017986: 3203           move.w  D3, D1
017988: 0641 0080      addi.w  #$80, D1
01798C: 0C41 0180      cmpi.w  #$180, D1
017990: 6428           bcc     $179ba
017992: 2540 0054      move.l  D0, ($54,A2)
017996: 4EB8 4730      jsr     $4730.w
01799A: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
0179A0: 3548 0052      move.w  A0, ($52,A2)
0179A4: 302A 0020      move.w  ($20,A2), D0
0179A8: 4840           swap    D0
0179AA: 302A 005E      move.w  ($5e,A2), D0
0179AE: 0600 0010      addi.b  #$10, D0
0179B2: EA48           lsr.w   #5, D0
0179B4: D05F           add.w   (A7)+, D0
0179B6: 4EF8 31A0      jmp     $31a0.w
0179BA: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
0179C0: 548F           addq.l  #2, A7
0179C2: 4E75           rts
0179C4: 4CAA 001C 0006 movem.w ($6,A2), D2-D4
0179CA: 4EB8 45FA      jsr     $45fa.w
0179CE: 600A           bra     $179da
0179D0: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
0179D6: 4EB8 4580      jsr     $4580.w
0179DA: 3202           move.w  D2, D1
0179DC: 0641 00E0      addi.w  #$e0, D1
0179E0: 0C41 01C0      cmpi.w  #$1c0, D1
0179E4: 644C           bcc     $17a32
0179E6: 3203           move.w  D3, D1
0179E8: 0641 0080      addi.w  #$80, D1
0179EC: 0C41 0180      cmpi.w  #$180, D1
0179F0: 6440           bcc     $17a32
0179F2: 2540 0054      move.l  D0, ($54,A2)
0179F6: 322D FC48      move.w  (-$3b8,A5), D1
0179FA: 670C           beq     $17a08
0179FC: 0C80 0002 0000 cmpi.l  #$20000, D0
017A02: 6404           bcc     $17a08
017A04: D080           add.l   D0, D0
017A06: 7203           moveq   #$3, D1
017A08: 3233 1200      move.w  (A3,D1.w*2), D1
017A0C: DA41           add.w   D1, D5
017A0E: 4EB8 4730      jsr     $4730.w
017A12: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
017A18: 3548 0052      move.w  A0, ($52,A2)
017A1C: 302A 0020      move.w  ($20,A2), D0
017A20: 4840           swap    D0
017A22: 302A 005E      move.w  ($5e,A2), D0
017A26: 0600 0010      addi.b  #$10, D0
017A2A: EA48           lsr.w   #5, D0
017A2C: D045           add.w   D5, D0
017A2E: 4EF8 31A0      jmp     $31a0.w
017A32: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
017A38: 4E75           rts
