010748: 4879 0001 68D6      pea     $168d6.l
01074E: 4EB8 0B7E           jsr     $b7e.w
010752: 584F                addq.w  #4, A7
010754: 2272 0162 0066 004C movea.l ([$66,A2],$4c), A1
01075C: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
010762: 4EB8 5070           jsr     $5070.w
010766: 4CA8 0003 0006      movem.w ($6,A0), D0-D1
01076C: 906A 0006           sub.w   ($6,A2), D0
010770: 926A 0008           sub.w   ($8,A2), D1
010774: 4EB8 4EA8           jsr     $4ea8.w
010778: 48AD 0003 0788      movem.w D0-D1, ($788,A5)
01077E: 3B7C 0020 078C      move.w  #$20, ($78c,A5)
010784: 41FA FFA4           lea     (-$5c,PC) ; ($1072a), A0
010788: 72FF                moveq   #-$1, D1
01078A: 4A00                tst.b   D0
01078C: 6A04                bpl     $10792
01078E: 5C48                addq.w  #6, A0
010790: 4441                neg.w   D1
010792: 2B48 0782           move.l  A0, ($782,A5)
010796: D26D 3B50           add.w   ($3b50,A5), D1
01079A: 3541 0008           move.w  D1, ($8,A2)
01079E: 47FA FF96           lea     (-$6a,PC) ; ($10736), A3
0107A2: 3E1B                move.w  (A3)+, D7
0107A4: 5347                subq.w  #1, D7
0107A6: 6E3E                bgt     $107e6
0107A8: 544B                addq.w  #2, A3
0107AA: 3E1B                move.w  (A3)+, D7
0107AC: 6770                beq     $1081e
0107AE: 6A36                bpl     $107e6
0107B0: 4887                ext.w   D7
0107B2: 0892 0007           bclr    #$7, (A2)
0107B6: 426A 003E           clr.w   ($3e,A2)
0107BA: 426D 015D           clr.w   ($15d,A5)
0107BE: 426D 0090           clr.w   ($90,A5)
0107C2: 42AD 012A           clr.l   ($12a,A5)
0107C6: 08ED 0007 013E      bset    #$7, ($13e,A5)
0107CC: 08D2 0005           bset    #$5, (A2)
0107D0: 4CAD 0007 0788      movem.w ($788,A5), D0-D2
0107D6: 3F3C 0052           move.w  #$52, -(A7)
0107DA: 4EB8 1886           jsr     $1886.w
0107DE: 548F                addq.l  #2, A7
0107E0: 4EB9 0002 B01E      jsr     $2b01e.l
0107E6: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
0107EC: 4EB8 4580           jsr     $4580.w
0107F0: 48AA 000C 004C      movem.w D2-D3, ($4c,A2)
0107F6: 2540 0054           move.l  D0, ($54,A2)
0107FA: 4EB8 4730           jsr     $4730.w
0107FE: 2007                move.l  D7, D0
010800: 302D FC48           move.w  (-$3b8,A5), D0
010804: 3035 0325 0782      move.w  ([$782,A5],D0.w*2), D0
01080A: 4E71                nop
01080C: D053                add.w   (A3), D0
01080E: 4EB8 31A0           jsr     $31a0.w
010812: 3F3C 0001           move.w  #$1, -(A7)
010816: 4EB8 0974           jsr     $974.w
01081A: 544F                addq.w  #2, A7
01081C: 6086                bra     $107a4
01081E: 4EF9 0001 4BA8      jmp     $14ba8.l
