010584: 082A 0005 0001 btst    #$5, ($1,A2)
01058A: 6608           bne     $10594
01058C: 41F9 0001 68D6 lea     $168d6.l, A0
010592: 6006           bra     $1059a
010594: 41F9 0001 BEDC lea     $1bedc.l, A0
01059A: 4850           pea     (A0)
01059C: 4EB8 0B7E      jsr     $b7e.w
0105A0: 584F           addq.w  #4, A7
0105A2: 0892 0007      bclr    #$7, (A2)
0105A6: 082A 0005 0001 btst    #$5, ($1,A2)
0105AC: 6606           bne     $105b4
0105AE: 41FA FFB0      lea     (-$50,PC) ; ($10560), A0
0105B2: 6004           bra     $105b8
0105B4: 41FA FFC4      lea     (-$3c,PC) ; ($1057a), A0
0105B8: 4EB8 1FBE      jsr     $1fbe.w
0105BC: C0D8           mulu.w  (A0)+, D0
0105BE: 4840           swap    D0
0105C0: 4CF0 1800 0600 movem.l (A0,D0.w*8), A3-A4
0105C6: 3E1B           move.w  (A3)+, D7
0105C8: 5347           subq.w  #1, D7
0105CA: 6E0A           bgt     $105d6
0105CC: 544B           addq.w  #2, A3
0105CE: 3E1B           move.w  (A3)+, D7
0105D0: 6A04           bpl     $105d6
0105D2: D6C7           adda.w  D7, A3
0105D4: 60F0           bra     $105c6
0105D6: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
0105DC: 4EB8 4580      jsr     $4580.w
0105E0: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
0105E6: 2540 0054      move.l  D0, ($54,A2)
0105EA: 4EB8 4730      jsr     $4730.w
0105EE: 302D FC48      move.w  (-$3b8,A5), D0
0105F2: 3034 0200      move.w  (A4,D0.w*2), D0
0105F6: D053           add.w   (A3), D0
0105F8: 4EBA 07DC      jsr     ($7dc,PC) ; ($10dd6)
0105FC: 3F3C 0001      move.w  #$1, -(A7)
010600: 4EB8 0974      jsr     $974.w
010604: 544F           addq.w  #2, A7
010606: 60C0           bra     $105c8
010608: 082A 0005 0001 btst    #$5, ($1,A2)
01060E: 66FF 0000 B7E8 bne     $1bdf8; (2+)
010614: 4879 0001 68D6 pea     $168d6.l
01061A: 4EB8 0B7E      jsr     $b7e.w
01061E: 584F           addq.w  #4, A7
010620: 4EB9 0002 D662 jsr     $2d662.l
010626: 3E01           move.w  D1, D7
010628: 4847           swap    D7
01062A: 3E00           move.w  D0, D7
01062C: 906A 0006      sub.w   ($6,A2), D0
010630: 926A 0008      sub.w   ($8,A2), D1
010634: 4EB8 4EA8      jsr     $4ea8.w
010638: 48AA 0003 000C movem.w D0-D1, ($c,A2)
01063E: 3401           move.w  D1, D2
010640: 322A 005C      move.w  ($5c,A2), D1
010644: 4EB8 4FB8      jsr     $4fb8.w
010648: 6724           beq     $1066e
01064A: D000           add.b   D0, D0
01064C: D000           add.b   D0, D0
01064E: 0C42 0400      cmpi.w  #$400, D2
010652: 6E10           bgt     $10664
010654: D000           add.b   D0, D0
010656: 0C42 0100      cmpi.w  #$100, D2
01065A: 6E08           bgt     $10664
01065C: 7000           moveq   #$0, D0
01065E: 356A 000C 005E move.w  ($c,A2), ($5e,A2)
010664: D12A 005F      add.b   D0, ($5f,A2)
010668: 356A 005E 005C move.w  ($5e,A2), ($5c,A2)
01066E: 302A 0088      move.w  ($88,A2), D0
010672: 322A 0040      move.w  ($40,A2), D1
010676: 0641 0010      addi.w  #$10, D1
01067A: 5240           addq.w  #1, D0
01067C: B041           cmp.w   D1, D0
01067E: 6F02           ble     $10682
010680: 3001           move.w  D1, D0
010682: 3540 0088      move.w  D0, ($88,A2)
010686: 4EBA 05F2      jsr     ($5f2,PC) ; ($10c7a)
01068A: 4EBA 06F0      jsr     ($6f0,PC) ; ($10d7c)
01068E: 3F3C 0001      move.w  #$1, -(A7)
010692: 4EB8 0974      jsr     $974.w
010696: 544F           addq.w  #2, A7
010698: 302A 005C      move.w  ($5c,A2), D0
01069C: 906A 000C      sub.w   ($c,A2), D0
0106A0: 0640 0010      addi.w  #$10, D0
0106A4: 0440 0020      subi.w  #$20, D0
0106A8: 6400 FF76      bcc     $10620
0106AC: 4EBA 0420      jsr     ($420,PC) ; ($10ace)
0106B0: 526D 06DE      addq.w  #1, ($6de,A5)
0106B4: B5ED 1B8A      cmpa.l  ($1b8a,A5), A2
0106B8: 66FF 0000 44EE bne     $14ba8; (2+)
0106BE: 4879 0001 0748 pea     $10748.l
0106C4: 4EB8 0B7E      jsr     $b7e.w
0106C8: 584F           addq.w  #4, A7
0106CA: 426D 06EA      clr.w   ($6ea,A5)
0106CE: 303C 0080      move.w  #$80, D0
0106D2: 3E2A 0020      move.w  ($20,A2), D7
0106D6: 0812 0000      btst    #$0, (A2)
0106DA: 6706           beq     $106e2
0106DC: 7000           moveq   #$0, D0
0106DE: 08C7 000F      bset    #$f, D7
0106E2: 3540 000C      move.w  D0, ($c,A2)
0106E6: 4847           swap    D7
0106E8: 3E3C 11B8      move.w  #$11b8, D7
0106EC: 49F9 0001 5510 lea     $15510.l, A4
0106F2: 022A 00FC 005F andi.b  #$fc, ($5f,A2)
0106F8: 4E94           jsr     (A4)
0106FA: 4EBA 0390      jsr     ($390,PC) ; ($10a8c)
0106FE: 66F8           bne     $106f8
010700: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
010706: 4EB8 4580      jsr     $4580.w
01070A: 48AA 000C 004C movem.w D2-D3, ($4c,A2)
010710: 2540 0054      move.l  D0, ($54,A2)
010714: 4EB8 4730      jsr     $4730.w
010718: 2007           move.l  D7, D0
01071A: 4EB8 31A0      jsr     $31a0.w
01071E: 3F3C 0001      move.w  #$1, -(A7)
010722: 4EB8 0974      jsr     $974.w
010726: 544F           addq.w  #2, A7
010728: 60D6           bra     $10700
