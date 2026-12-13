010118: 3B7C 00B8 0786 move.w  #$b8, ($786,A5)
01011E: 3007           move.w  D7, D0
010120: 2207           move.l  D7, D1
010122: 4841           swap    D1
010124: 906A 0006      sub.w   ($6,A2), D0
010128: 926A 0008      sub.w   ($8,A2), D1
01012C: 4EB8 4DCE      jsr     $4dce.w
010130: 0600 0080      addi.b  #-$80, D0
010134: 323C 0200      move.w  #$200, D1
010138: 4EB8 2062      jsr     $2062.w
01013C: DE40           add.w   D0, D7
01013E: 4847           swap    D7
010140: DE41           add.w   D1, D7
010142: 4847           swap    D7
010144: 4EBA 0A34      jsr     ($a34,PC) ; ($10b7a)
010148: 7010           moveq   #$10, D0
01014A: D02A 005D      add.b   ($5d,A2), D0
01014E: EA08           lsr.b   #5, D0
010150: 5500           subq.b  #2, D0
010152: 6700 FDBA      beq     $ff0e
010156: 6A06           bpl     $1015e
010158: 0885 001F      bclr    #$1f, D5
01015C: 6004           bra     $10162
01015E: 08C5 001F      bset    #$1f, D5
010162: 357C 0010 0088 move.w  #$10, ($88,A2)
010168: 4A85           tst.l   D5
01016A: 6A02           bpl     $1016e
01016C: 5345           subq.w  #1, D5
01016E: 47FA FF44      lea     (-$bc,PC) ; ($100b4), A3
010172: 7C00           moveq   #$0, D6
010174: 426D 077A      clr.w   ($77a,A5)
010178: 6004           bra     $1017e
01017A: 5347           subq.w  #1, D7
01017C: 6E14           bgt     $10192
01017E: 2E1B           move.l  (A3)+, D7
010180: 676E           beq     $101f0
010182: 6A0A           bpl     $1018e
010184: 0887 001F      bclr    #$1f, D7
010188: 4EB0 7990      jsr     (D7.l)
01018C: 60F0           bra     $1017e
01018E: 3A07           move.w  D7, D5
010190: 4847           swap    D7
010192: DD2D 077B      add.b   D6, ($77b,A5)
010196: 7000           moveq   #$0, D0
010198: 7800           moveq   #$0, D4
01019A: 102D 077B      move.b  ($77b,A5), D0
01019E: 670E           beq     $101ae
0101A0: 4EB8 200A      jsr     $200a.w
0101A4: EE48           lsr.w   #7, D0
0101A6: 3200           move.w  D0, D1
0101A8: 3540 000A      move.w  D0, ($a,A2)
0101AC: 3800           move.w  D0, D4
0101AE: 4EBA 0ACA      jsr     ($aca,PC) ; ($10c7a)
0101B2: 4EB8 45FA      jsr     $45fa.w
0101B6: 4EB8 4730      jsr     $4730.w
0101BA: 2005           move.l  D5, D0
0101BC: 302D FC48      move.w  (-$3b8,A5), D0
0101C0: 303B 0320 FEEC move.w  (-$114,PC,D0.w*2), D0
0101C6: D045           add.w   D5, D0
0101C8: 4EB8 31A0      jsr     $31a0.w
0101CC: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
0101D2: 4EB8 4580      jsr     $4580.w
0101D6: 4EB8 4730      jsr     $4730.w
0101DA: 7000           moveq   #$0, D0
0101DC: 303C 03D5      move.w  #$3d5, D0
0101E0: 4EB8 3220      jsr     $3220.w
0101E4: 3F3C 0001      move.w  #$1, -(A7)
0101E8: 4EB8 0974      jsr     $974.w
0101EC: 544F           addq.w  #2, A7
0101EE: 608A           bra     $1017a
0101F0: 6000 F3FE      bra     $f5f0
0101F4: 357C 0010 0088 move.w  #$10, ($88,A2)
0101FA: 4E75           rts
0101FC: 426A 0088      clr.w   ($88,A2)
010200: 4E75           rts
010202: 357C 000C 0088 move.w  #$c, ($88,A2)
010208: 042A 0080 005D subi.b  #-$80, ($5d,A2)
01020E: 426A 000A      clr.w   ($a,A2)
010212: 426D 077A      clr.w   ($77a,A5)
010216: 7C03           moveq   #$3, D6
010218: 4E75           rts
01021A: 3F3C 0074      move.w  #$74, -(A7)
01021E: 4EB8 1886      jsr     $1886.w
010222: 548F           addq.l  #2, A7
010224: 426A 0088      clr.w   ($88,A2)
010228: 426A 000A      clr.w   ($a,A2)
01022C: 426D 077A      clr.w   ($77a,A5)
010230: 062A 0080 005D addi.b  #-$80, ($5d,A2)
010236: 7C00           moveq   #$0, D6
010238: 4E75           rts
01023A: 426A 000A      clr.w   ($a,A2)
01023E: 426D 077A      clr.w   ($77a,A5)
010242: 7C04           moveq   #$4, D6
010244: 4E75           rts
010246: 3F3C 0074      move.w  #$74, -(A7)
01024A: 4EB8 1886      jsr     $1886.w
01024E: 548F           addq.l  #2, A7
010250: 426A 000A      clr.w   ($a,A2)
010254: 426D 077A      clr.w   ($77a,A5)
010258: 7C00           moveq   #$0, D6
01025A: 4E75           rts
