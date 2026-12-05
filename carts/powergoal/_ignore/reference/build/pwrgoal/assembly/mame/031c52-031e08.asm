031C52: 357C FFFF 008A      move.w  #$ffff, ($8a,A2)
031C58: 6004                bra     $31c5e
031C5A: 426A 008A           clr.w   ($8a,A2)
031C5E: 3B7C 0011 0836      move.w  #$11, ($836,A5)
031C64: 08D2 0005           bset    #$5, (A2)
031C68: 426A 0088           clr.w   ($88,A2)
031C6C: 426A 0004           clr.w   ($4,A2)
031C70: 302A 005C           move.w  ($5c,A2), D0
031C74: 0600 0010           addi.b  #$10, D0
031C78: EA48                lsr.w   #5, D0
031C7A: 357B 0320 0196 005E move.w  ($196,PC,D0.w*2), ($5e,A2)
031C82: 426A 000A           clr.w   ($a,A2)
031C86: 426A 009A           clr.w   ($9a,A2)
031C8A: 7E2A                moveq   #$2a, D7
031C8C: 357C 0004 0058      move.w  #$4, ($58,A2)
031C92: 357C 0000 005A      move.w  #$0, ($5a,A2)
031C98: 536A 0058           subq.w  #1, ($58,A2)
031C9C: 6B10                bmi     $31cae
031C9E: 4EBA 01E2           jsr     ($1e2,PC) ; ($31e82)
031CA2: 3F3C 0001           move.w  #$1, -(A7)
031CA6: 4EB8 0974           jsr     $974.w
031CAA: 544F                addq.w  #2, A7
031CAC: 60EA                bra     $31c98
031CAE: 357C 000E 0058      move.w  #$e, ($58,A2)
031CB4: 357C 0001 005A      move.w  #$1, ($5a,A2)
031CBA: 4A2D 3B48           tst.b   ($3b48,A5)
031CBE: 6B1E                bmi     $31cde
031CC0: 536A 0058           subq.w  #1, ($58,A2)
031CC4: 6B18                bmi     $31cde
031CC6: 4EBA 01A8           jsr     ($1a8,PC) ; ($31e70)
031CCA: 4EBA 01B6           jsr     ($1b6,PC) ; ($31e82)
031CCE: 4EBA 0172           jsr     ($172,PC) ; ($31e42)
031CD2: 3F3C 0001           move.w  #$1, -(A7)
031CD6: 4EB8 0974           jsr     $974.w
031CDA: 544F                addq.w  #2, A7
031CDC: 60DC                bra     $31cba
031CDE: 357C 0003 0058      move.w  #$3, ($58,A2)
031CE4: 357C 0002 005A      move.w  #$2, ($5a,A2)
031CEA: 536A 0058           subq.w  #1, ($58,A2)
031CEE: 6B44                bmi     $31d34
031CF0: 4EBA 017E           jsr     ($17e,PC) ; ($31e70)
031CF4: 4EBA 018C           jsr     ($18c,PC) ; ($31e82)
031CF8: 082A 0006 0001      btst    #$6, ($1,A2)
031CFE: 6728                beq     $31d28
031D00: 302A 005E           move.w  ($5e,A2), D0
031D04: 0600 0090           addi.b  #-$70, D0
031D08: EA08                lsr.b   #5, D0
031D0A: 4CBB 0003 0520 0114 movem.w ($114,PC,D0.w*4), D0-D1
031D12: D06A 0006           add.w   ($6,A2), D0
031D16: D26A 0008           add.w   ($8,A2), D1
031D1A: 342A 000A           move.w  ($a,A2), D2
031D1E: 0642 0180           addi.w  #$180, D2
031D22: 48AD 0007 3B4E      movem.w D0-D2, ($3b4e,A5)
031D28: 3F3C 0001           move.w  #$1, -(A7)
031D2C: 4EB8 0974           jsr     $974.w
031D30: 544F                addq.w  #2, A7
031D32: 60B6                bra     $31cea
031D34: 357C 000A 0058      move.w  #$a, ($58,A2)
031D3A: 082A 0006 0001      btst    #$6, ($1,A2)
031D40: 6700 0050           beq     $31d92
031D44: 4A6A 008A           tst.w   ($8a,A2)
031D48: 672A                beq     $31d74
031D4A: 302A 005C           move.w  ($5c,A2), D0
031D4E: 4EB9 0003 03BA      jsr     $303ba.l
031D54: 082A 0004 0029      btst    #$4, ($29,A2)
031D5A: 670A                beq     $31d66
031D5C: 7240                moveq   #$40, D1
031D5E: 243C FFE6 0000      move.l  #$ffe60000, D2
031D64: 6008                bra     $31d6e
031D66: 7242                moveq   #$42, D1
031D68: 243C 000C 0000      move.l  #$c0000, D2
031D6E: 4EBA 1222           jsr     ($1222,PC) ; ($32f92)
031D72: 601E                bra     $31d92
031D74: 302A 005C           move.w  ($5c,A2), D0
031D78: 082A 0005 0029      btst    #$5, ($29,A2)
031D7E: 6708                beq     $31d88
031D80: 323C 0500           move.w  #$500, D1
031D84: 7422                moveq   #$22, D2
031D86: 6006                bra     $31d8e
031D88: 323C 0900           move.w  #$900, D1
031D8C: 742A                moveq   #$2a, D2
031D8E: 4EBA 11B2           jsr     ($11b2,PC) ; ($32f42)
031D92: 536A 0058           subq.w  #1, ($58,A2)
031D96: 6B14                bmi     $31dac
031D98: 4EBA 00D6           jsr     ($d6,PC) ; ($31e70)
031D9C: 4EBA 00E4           jsr     ($e4,PC) ; ($31e82)
031DA0: 3F3C 0001           move.w  #$1, -(A7)
031DA4: 4EB8 0974           jsr     $974.w
031DA8: 544F                addq.w  #2, A7
031DAA: 60E6                bra     $31d92
031DAC: 357C 0003 005A      move.w  #$3, ($5a,A2)
031DB2: 4EBA 00BC           jsr     ($bc,PC) ; ($31e70)
031DB6: 4A6A 000A           tst.w   ($a,A2)
031DBA: 6B10                bmi     $31dcc
031DBC: 4EBA 00C4           jsr     ($c4,PC) ; ($31e82)
031DC0: 3F3C 0001           move.w  #$1, -(A7)
031DC4: 4EB8 0974           jsr     $974.w
031DC8: 544F                addq.w  #2, A7
031DCA: 60E6                bra     $31db2
031DCC: 3F3C 0074           move.w  #$74, -(A7)
031DD0: 4EB8 1886           jsr     $1886.w
031DD4: 548F                addq.l  #2, A7
031DD6: 426A 0058           clr.w   ($58,A2)
031DDA: 47FA 002C           lea     ($2c,PC) ; ($31e08), A3
031DDE: 426A 000A           clr.w   ($a,A2)
031DE2: 08D2 0007           bset    #$7, (A2)
031DE6: 536A 0058           subq.w  #1, ($58,A2)
031DEA: 6A0C                bpl     $31df8
031DEC: 355B 0058           move.w  (A3)+, ($58,A2)
031DF0: 6B00 10A8           bmi     $32e9a
031DF4: 355B 005A           move.w  (A3)+, ($5a,A2)
031DF8: 4EBA 0088           jsr     ($88,PC) ; ($31e82)
031DFC: 3F3C 0001           move.w  #$1, -(A7)
031E00: 4EB8 0974           jsr     $974.w
031E04: 544F                addq.w  #2, A7
031E06: 60DE                bra     $31de6
