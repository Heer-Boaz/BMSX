005DAA: 48C0           ext.l   D0
005DAC: 6A08           bpl     $5db6
005DAE: 43F9 0004 8948 lea     $48948.l, A1
005DB4: 602A           bra     $5de0
005DB6: 0C40 0063      cmpi.w  #$63, D0
005DBA: 6302           bls     $5dbe
005DBC: 7063           moveq   #$63, D0
005DBE: 80FC 000A      divu.w  #$a, D0
005DC2: 6716           beq     $5dda
005DC4: 227B 04BC      movea.l (-$44,PC,D0.w*4), A1
005DC8: 3001           move.w  D1, D0
005DCA: 2200           move.l  D0, D1
005DCC: 2F08           move.l  A0, -(A7)
005DCE: 4EB8 3664      jsr     $3664.w
005DD2: 205F           movea.l (A7)+, A0
005DD4: 41E8 FFF0      lea     (-$10,A0), A0
005DD8: 2001           move.l  D1, D0
005DDA: 4840           swap    D0
005DDC: 227B 04A4      movea.l (-$5c,PC,D0.w*4), A1
005DE0: 3001           move.w  D1, D0
005DE2: 4EF8 3664      jmp     $3664.w
