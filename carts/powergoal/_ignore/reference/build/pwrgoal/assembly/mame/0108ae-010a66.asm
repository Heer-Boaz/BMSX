0108AE: B1CA                cmpa.l  A2, A0
0108B0: 6726                beq     $108d8
0108B2: 4A50                tst.w   (A0)
0108B4: 6F22                ble     $108d8
0108B6: 4A68 000A           tst.w   ($a,A0)
0108BA: 661C                bne     $108d8
0108BC: 08E8 0000 003D      bset    #$0, ($3d,A0)
0108C2: 3147 003E           move.w  D7, ($3e,A0)
0108C6: 3F28 0022           move.w  ($22,A0), -(A7)
0108CA: 4EB8 0B8A           jsr     $b8a.w
0108CE: 544F                addq.w  #2, A7
0108D0: 6406                bcc     $108d8
0108D2: 22C8                move.l  A0, (A1)+
0108D4: 32C7                move.w  D7, (A1)+
0108D6: 5240                addq.w  #1, D0
0108D8: 41E8 0100           lea     ($100,A0), A0
0108DC: 51CE FFD0           dbra    D6, $108ae
0108E0: 5340                subq.w  #1, D0
0108E2: 4E75                rts
0108E4: 7000                moveq   #$0, D0
0108E6: 302D 0778           move.w  ($778,A5), D0
0108EA: 80FC 000C           divu.w  #$c, D0
0108EE: 3B40 079A           move.w  D0, ($79a,A5)
0108F2: 3B40 0796           move.w  D0, ($796,A5)
0108F6: 3B7C 000C 0798      move.w  #$c, ($798,A5)
0108FC: 50ED 079D           st      ($79d,A5)
010900: 50ED 079C           st      ($79c,A5)
010904: 426D 0794           clr.w   ($794,A5)
010908: 2F3C 0001 091A      move.l  #$1091a, -(A7)
01090E: 3F3C 0007           move.w  #$7, -(A7)
010912: 4EB8 0A8A           jsr     $a8a.w
010916: 5C4F                addq.w  #6, A7
010918: 4E75                rts
01091A: 3475 0162 1B8A 006E movea.w ([$1b8a,A5],$6e), A2
010922: 4A2D 079C           tst.b   ($79c,A5)
010926: 660C                bne     $10934
010928: 082D 0000 8115      btst    #$0, (-$7eeb,A5)
01092E: 6600 0084           bne     $109b4
010932: 6006                bra     $1093a
010934: 3B6D 077A 0792      move.w  ($77a,A5), ($792,A5)
01093A: 4CAD 0003 0792      movem.w ($792,A5), D0-D1
010940: 4EB8 2062           jsr     $2062.w
010944: 3E00                move.w  D0, D7
010946: 4847                swap    D7
010948: 3E01                move.w  D1, D7
01094A: 7A0B                moveq   #$b, D5
01094C: 2C2D 078E           move.l  ($78e,A5), D6
010950: DC47                add.w   D7, D6
010952: 3606                move.w  D6, D3
010954: 4846                swap    D6
010956: 4847                swap    D7
010958: DC47                add.w   D7, D6
01095A: 3406                move.w  D6, D2
01095C: 4846                swap    D6
01095E: 4847                swap    D7
010960: 4EB8 4580           jsr     $4580.w
010964: D080                add.l   D0, D0
010966: 4EB8 4716           jsr     $4716.w
01096A: 700C                moveq   #$c, D0
01096C: 323C 0223           move.w  #$223, D1
010970: 9005                sub.b   D5, D0
010972: B06D 0798           cmp.w   ($798,A5), D0
010976: 6F02                ble     $1097a
010978: 5241                addq.w  #1, D1
01097A: 7000                moveq   #$0, D0
01097C: 300A                move.w  A2, D0
01097E: 6A08                bpl     $10988
010980: 3475 0162 1B8A 006E movea.w ([$1b8a,A5],$6e), A2
010988: D000                add.b   D0, D0
01098A: D041                add.w   D1, D0
01098C: 91C8                suba.l  A0, A0
01098E: 4EB8 31A0           jsr     $31a0.w
010992: 51CD FFBC           dbra    D5, $10950
010996: 4A2D 079C           tst.b   ($79c,A5)
01099A: 6718                beq     $109b4
01099C: 586D 0794           addq.w  #4, ($794,A5)
0109A0: 0C6D 0080 0794      cmpi.w  #$80, ($794,A5)
0109A6: 6F0A                ble     $109b2
0109A8: 3B7C 0080 0794      move.w  #$80, ($794,A5)
0109AE: 51ED 079D           sf      ($79d,A5)
0109B2: 6006                bra     $109ba
0109B4: 596D 0794           subq.w  #4, ($794,A5)
0109B8: 6F30                ble     $109ea
0109BA: 4A2D 079D           tst.b   ($79d,A5)
0109BE: 661C                bne     $109dc
0109C0: 4A2D 1FEA           tst.b   ($1fea,A5)
0109C4: 6616                bne     $109dc
0109C6: 536D 079A           subq.w  #1, ($79a,A5)
0109CA: 6E10                bgt     $109dc
0109CC: 3B6D 0796 079A      move.w  ($796,A5), ($79a,A5)
0109D2: 536D 0798           subq.w  #1, ($798,A5)
0109D6: 6E04                bgt     $109dc
0109D8: 51ED 079C           sf      ($79c,A5)
0109DC: 3F3C 0001           move.w  #$1, -(A7)
0109E0: 4EB8 0974           jsr     $974.w
0109E4: 544F                addq.w  #2, A7
0109E6: 6000 FF3A           bra     $10922
0109EA: 4EF8 0B18           jmp     $b18.w
0109EE: 41F9 0002 B01E      lea     $2b01e.l, A0
0109F4: 4A6A 006E           tst.w   ($6e,A2)
0109F8: 6A0C                bpl     $10a06
0109FA: 4A2D E860           tst.b   (-$17a0,A5)
0109FE: 6B3E                bmi     $10a3e
010A00: 4EB8 1FBE           jsr     $1fbe.w
010A04: 6028                bra     $10a2e
010A06: 302A 0028           move.w  ($28,A2), D0
010A0A: 0240 000F           andi.w  #$f, D0
010A0E: 303B 0320 D34C      move.w  (-$2cb4,PC,D0.w*2), D0
010A14: 6B28                bmi     $10a3e
010A16: 322D 0788           move.w  ($788,A5), D1
010A1A: 9001                sub.b   D1, D0
010A1C: 6720                beq     $10a3e
010A1E: 4880                ext.w   D0
010A20: 3200                move.w  D0, D1
010A22: 0641 0060           addi.w  #$60, D1
010A26: 0C41 00C1           cmpi.w  #$c1, D1
010A2A: 6412                bcc     $10a3e
010A2C: 4A00                tst.b   D0
010A2E: 6A08                bpl     $10a38
010A30: 41F9 0002 B004      lea     $2b004.l, A0
010A36: 6006                bra     $10a3e
010A38: 41F9 0002 B00C      lea     $2b00c.l, A0
010A3E: 08D2 0005           bset    #$5, (A2)
010A42: 4CAD 0007 0788      movem.w ($788,A5), D0-D2
010A48: 0C41 0800           cmpi.w  #$800, D1
010A4C: 6F0C                ble     $10a5a
010A4E: 3F3C 0060           move.w  #$60, -(A7)
010A52: 4EB8 1886           jsr     $1886.w
010A56: 548F                addq.l  #2, A7
010A58: 600A                bra     $10a64
010A5A: 3F3C 0052           move.w  #$52, -(A7)
010A5E: 4EB8 1886           jsr     $1886.w
010A62: 548F                addq.l  #2, A7
010A64: 4ED0                jmp     (A0)
