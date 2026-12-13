00445E: 544F           addq.w  #2, A7
004460: 7000           moveq   #$0, D0
004462: 322D FC2A      move.w  (-$3d6,A5), D1
004466: 670A           beq     $4472
004468: 5200           addq.b  #1, D0
00446A: 0C41 0028      cmpi.w  #$28, D1
00446E: 6D02           blt     $4472
004470: 5200           addq.b  #1, D0
004472: 3B40 FC48      move.w  D0, (-$3b8,A5)
004476: 3B6D 813C FC44 move.w  (-$7ec4,A5), (-$3bc,A5)
00447C: B66D FC2A      cmp.w   (-$3d6,A5), D3
004480: 6626           bne     $44a8
004482: B86D FC2E      cmp.w   (-$3d2,A5), D4
004486: 6620           bne     $44a8
004488: BA6D FC2C      cmp.w   (-$3d4,A5), D5
00448C: 661A           bne     $44a8
00448E: 4A17           tst.b   (A7)
004490: 6612           bne     $44a4
004492: B46D FC44      cmp.w   (-$3bc,A5), D2
004496: 663A           bne     $44d2
004498: 4A2F 0001      tst.b   ($1,A7)
00449C: 67B8           beq     $4456
00449E: 532F 0001      subq.b  #1, ($1,A7)
0044A2: 6034           bra     $44d8
0044A4: 5317           subq.b  #1, (A7)
0044A6: 6008           bra     $44b0
0044A8: 3EBC 0200      move.w  #$200, (A7)
0044AC: 51ED 033E      sf      ($33e,A5)
0044B0: 4EBA 02F0      jsr     ($2f0,PC) ; ($47a2)
0044B4: 3B6D FC42 FC40 move.w  (-$3be,A5), (-$3c0,A5)
0044BA: 342D FC44      move.w  (-$3bc,A5), D2
0044BE: 3B42 FC42      move.w  D2, (-$3be,A5)
0044C2: 362D FC2A      move.w  (-$3d6,A5), D3
0044C6: 382D FC2E      move.w  (-$3d2,A5), D4
0044CA: 3A2D FC2C      move.w  (-$3d4,A5), D5
0044CE: 6000 FF86      bra     $4456
0044D2: 1F7C 0002 0001 move.b  #$2, ($1,A7)
0044D8: 302D FC2A      move.w  (-$3d6,A5), D0
0044DC: 3400           move.w  D0, D2
0044DE: 4EB8 57F0      jsr     $57f0.w
0044E2: 3E00           move.w  D0, D7
0044E4: 3B47 FC24      move.w  D7, (-$3dc,A5)
0044E8: 3002           move.w  D2, D0
0044EA: 4EB8 57FC      jsr     $57fc.w
0044EE: 3B40 FC26      move.w  D0, (-$3da,A5)
0044F2: C1ED FC2E      muls.w  (-$3d2,A5), D0
0044F6: 2C00           move.l  D0, D6
0044F8: DC86           add.l   D6, D6
0044FA: 2B46 FC20      move.l  D6, (-$3e0,A5)
0044FE: 382D FC2C      move.w  (-$3d4,A5), D4
004502: 322D FC46      move.w  (-$3ba,A5), D1
004506: 926D FC40      sub.w   (-$3c0,A5), D1
00450A: 48C1           ext.l   D1
00450C: 3004           move.w  D4, D0
00450E: 4840           swap    D0
004510: 4240           clr.w   D0
004512: 4C41 0000      divu.l  D1, D0; (2+)
004516: 3207           move.w  D7, D1
004518: 48C1           ext.l   D1
00451A: D281           add.l   D1, D1
00451C: D081           add.l   D1, D0
00451E: 2206           move.l  D6, D1
004520: 4C40 1001      divu.l  D0, D1; (2+)
004524: 302D FC3E      move.w  (-$3c2,A5), D0
004528: 0C40 00DF      cmpi.w  #$df, D0
00452C: 652A           bcs     $4558
00452E: 0C41 00DF      cmpi.w  #$df, D1
004532: 6400 FF80      bcc     $44b4
004536: 3B41 FC32      move.w  D1, (-$3ce,A5)
00453A: 4441           neg.w   D1
00453C: 0641 00E0      addi.w  #$e0, D1
004540: 3B41 FC38      move.w  D1, (-$3c8,A5)
004544: 4EBA 028A      jsr     ($28a,PC) ; ($47d0)
004548: 3B7C 0000 FC32 move.w  #$0, (-$3ce,A5)
00454E: 3B7C 00E0 FC38 move.w  #$e0, (-$3c8,A5)
004554: 6000 FF5E      bra     $44b4
004558: 0C41 00DF      cmpi.w  #$df, D1
00455C: 6504           bcs     $4562
00455E: 3200           move.w  D0, D1
004560: 60D4           bra     $4536
004562: B041           cmp.w   D1, D0
004564: 64D0           bcc     $4536
004566: 3200           move.w  D0, D1
004568: 60CC           bra     $4536
