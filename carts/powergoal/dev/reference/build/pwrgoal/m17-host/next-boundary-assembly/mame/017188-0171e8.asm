017188: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
01718E: 4EB8 4580      jsr     $4580.w
017192: 3202           move.w  D2, D1
017194: 0641 00E0      addi.w  #$e0, D1
017198: 0C41 01C0      cmpi.w  #$1c0, D1
01719C: 6442           bcc     $171e0
01719E: 3203           move.w  D3, D1
0171A0: 0641 0080      addi.w  #$80, D1
0171A4: 0C41 0180      cmpi.w  #$180, D1
0171A8: 6436           bcc     $171e0
0171AA: 2540 0054      move.l  D0, ($54,A2)
0171AE: 322D FC48      move.w  (-$3b8,A5), D1
0171B2: 670C           beq     $171c0
0171B4: 0C80 0002 0000 cmpi.l  #$20000, D0
0171BA: 6404           bcc     $171c0
0171BC: D080           add.l   D0, D0
0171BE: 7203           moveq   #$3, D1
0171C0: 3233 1200      move.w  (A3,D1.w*2), D1
0171C4: DA41           add.w   D1, D5
0171C6: 4EB8 4730      jsr     $4730.w
0171CA: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
0171D0: 3548 0052      move.w  A0, ($52,A2)
0171D4: 302A 0020      move.w  ($20,A2), D0
0171D8: 4840           swap    D0
0171DA: 3005           move.w  D5, D0
0171DC: 4EF8 31A0      jmp     $31a0.w
0171E0: 48AA 001C 004C movem.w D2-D4, ($4c,A2)
0171E6: 4E75           rts
