00FCD4: 3E1B           move.w  (A3)+, D7
00FCD6: 5347           subq.w  #1, D7
00FCD8: 6E0A           bgt     $fce4
00FCDA: 544B           addq.w  #2, A3
00FCDC: 3E1B           move.w  (A3)+, D7
00FCDE: 6734           beq     $fd14
00FCE0: 6A02           bpl     $fce4
00FCE2: 4E94           jsr     (A4)
00FCE4: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
00FCEA: 4EB8 4580      jsr     $4580.w
00FCEE: 4EB8 4730      jsr     $4730.w
00FCF2: 2005           move.l  D5, D0
00FCF4: 302D FC48      move.w  (-$3b8,A5), D0
00FCF8: 3035 0325 0782 move.w  ([$782,A5],D0.w*2), D0
00FCFE: 4E71           nop
00FD00: D053           add.w   (A3), D0
00FD02: D045           add.w   D5, D0
00FD04: 4EB8 31A0      jsr     $31a0.w
00FD08: 3F3C 0001      move.w  #$1, -(A7)
00FD0C: 4EB8 0974      jsr     $974.w
00FD10: 544F           addq.w  #2, A7
00FD12: 60C2           bra     $fcd6
00FD14: 6000 F8DA      bra     $f5f0
