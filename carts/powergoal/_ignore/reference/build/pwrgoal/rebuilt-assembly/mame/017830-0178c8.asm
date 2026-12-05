017830: 426A 0096      clr.w   ($96,A2)
017834: 3E1C           move.w  (A4)+, D7
017836: 426A 0058      clr.w   ($58,A2)
01783A: 3A11           move.w  (A1), D5
01783C: 322A 005C      move.w  ($5c,A2), D1
017840: 6702           beq     $17844
017842: 5645           addq.w  #3, D5
017844: 48E7 0E58      movem.l D4-D6/A1/A3-A4, -(A7)
017848: 6100 F93E      bsr     $17188
01784C: 4CDF 1A70      movem.l (A7)+, D4-D6/A1/A3-A4
017850: 3F3C 0001      move.w  #$1, -(A7)
017854: 4EB8 0974      jsr     $974.w
017858: 544F           addq.w  #2, A7
01785A: 0C6A 0002 0058 cmpi.w  #$2, ($58,A2)
017860: 6654           bne     $178b6
017862: 4A2A 0096      tst.b   ($96,A2)
017866: 664E           bne     $178b6
017868: 323C 00E0      move.w  #$e0, D1
01786C: 2006           move.l  D6, D0
01786E: 343C 00E0      move.w  #$e0, D2
017872: 363C 00A0      move.w  #$a0, D3
017876: 48E7 0040      movem.l A1, -(A7)
01787A: 4EB8 51CE      jsr     $51ce.w
01787E: 6732           beq     $178b2
017880: 2548 00A6      move.l  A0, ($a6,A2)
017884: 50EA 0096      st      ($96,A2)
017888: 0828 0006 0001 btst    #$6, ($1,A0)
01788E: 6706           beq     $17896
017890: 4EB9 0002 C7BA jsr     $2c7ba.l
017896: 48E7 0010      movem.l A3, -(A7)
01789A: 266A 00A6      movea.l ($a6,A2), A3
01789E: 4EB9 0000 7D98 jsr     $7d98.l
0178A4: 4CDF 0800      movem.l (A7)+, A3
0178A8: 3F3C 006C      move.w  #$6c, -(A7)
0178AC: 4EB8 1886      jsr     $1886.w
0178B0: 548F           addq.l  #2, A7
0178B2: 4CDF 0200      movem.l (A7)+, A1
0178B6: 51CF FF82      dbra    D7, $1783a
0178BA: 526A 0058      addq.w  #1, ($58,A2)
0178BE: 5489           addq.l  #2, A1
0178C0: 3E1C           move.w  (A4)+, D7
0178C2: 6A00 FF76      bpl     $1783a
0178C6: 4E75           rts
