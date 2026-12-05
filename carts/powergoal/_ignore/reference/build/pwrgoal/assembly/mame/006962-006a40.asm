006962: B08A           cmp.l   A2, D0
006964: 6606           bne     $696c
006966: 322D 3B6A      move.w  ($3b6a,A5), D1
00696A: 6004           bra     $6970
00696C: 322A 0004      move.w  ($4,A2), D1
006970: 6710           beq     $6982
006972: 302E 001C      move.w  ($1c,A6), D0
006976: 4EB8 2062      jsr     $2062.w
00697A: 48AE 0003 0018 movem.w D0-D1, ($18,A6)
006980: 6004           bra     $6986
006982: 42AE 0018      clr.l   ($18,A6)
006986: 4E75           rts
006988: 08AD 0007 013E bclr    #$7, ($13e,A5)
00698E: 246D 012A      movea.l ($12a,A5), A2
006992: 6000 016C      bra     $6b00
006996: 08AD 0006 013E bclr    #$6, ($13e,A5)
00699C: 42AE 0020      clr.l   ($20,A6)
0069A0: 322D 0132      move.w  ($132,A5), D1
0069A4: 342D 0138      move.w  ($138,A5), D2
0069A8: 0C42 00C0      cmpi.w  #$c0, D2
0069AC: 6308           bls     $69b6
0069AE: 343C 00C0      move.w  #$c0, D2
0069B2: 3B42 0138      move.w  D2, ($138,A5)
0069B6: 946D FC2A      sub.w   (-$3d6,A5), D2
0069BA: 48C2           ext.l   D2
0069BC: E182           asl.l   #8, D2
0069BE: 85C1           divs.w  D1, D2
0069C0: 3D42 0024      move.w  D2, ($24,A6)
0069C4: 5BEE 0037      smi     ($37,A6)
0069C8: 362D 013A      move.w  ($13a,A5), D3
0069CC: 0C43 0100      cmpi.w  #$100, D3
0069D0: 6308           bls     $69da
0069D2: 363C 0100      move.w  #$100, D3
0069D6: 3B43 013A      move.w  D3, ($13a,A5)
0069DA: 0C43 0010      cmpi.w  #$10, D3
0069DE: 6408           bcc     $69e8
0069E0: 363C 0010      move.w  #$10, D3
0069E4: 3B43 013A      move.w  D3, ($13a,A5)
0069E8: 966D FC2C      sub.w   (-$3d4,A5), D3
0069EC: 48C3           ext.l   D3
0069EE: E183           asl.l   #8, D3
0069F0: 87C1           divs.w  D1, D3
0069F2: 3D43 0026      move.w  D3, ($26,A6)
0069F6: 5AEE 0037      spl     ($37,A6)
0069FA: 3D41 0028      move.w  D1, ($28,A6)
0069FE: 6000 013E      bra     $6b3e
006A02: 08AD 0005 013E bclr    #$5, ($13e,A5)
006A08: 42AE 002A      clr.l   ($2a,A6)
006A0C: 322D 0132      move.w  ($132,A5), D1
006A10: 342D 0134      move.w  ($134,A5), D2
006A14: 946D 012E      sub.w   ($12e,A5), D2
006A18: 6706           beq     $6a20
006A1A: 48C2           ext.l   D2
006A1C: E182           asl.l   #8, D2
006A1E: 85C1           divs.w  D1, D2
006A20: 3D42 002E      move.w  D2, ($2e,A6)
006A24: 362D 0136      move.w  ($136,A5), D3
006A28: 966D 0130      sub.w   ($130,A5), D3
006A2C: 6706           beq     $6a34
006A2E: 48C3           ext.l   D3
006A30: E183           asl.l   #8, D3
006A32: 87C1           divs.w  D1, D3
006A34: 3D43 0030      move.w  D3, ($30,A6)
006A38: 3D41 0032      move.w  D1, ($32,A6)
006A3C: 6000 0100      bra     $6b3e
