; 33 oorspronkelijke woordstappen voorspellen en positiegrenzen testen
; C: logic/recovered_keeper.c :: dive_position_allowed
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fa2e, 0x022b32
; Deze private C-helper bundelt twee synchrone originele subroutines:1fa2e produceert D0.w/D1.w en22b32 consumeert die positie plus A2/A5. MOVE.W #20 en DBRA voeren33 additions uit. De C-producten modulo65536 bewaren hetzelfde eindwoord en wijzigen de actorpositie niet. De oorspronkelijke Q15-rounding en signed speed blijven behouden. De X-ondergrens is1700 bij signed difficulty>=10 en AI-team, of globalflag64; anders1800. X-bovengrens1c00 is unsigned, Y-grenzen0700..1900 zijn signed. De C-boolean vertegenwoordigt de oorspronkelijke N-flag; de registers blijven binnen deze callercombinatie.
; Validation: build/pwrgoal/keeper-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fa2e
01FA2E: 302A005E                 move.w  ($5e,A2), D0
01FA32: 342E0026                 move.w  ($26,A6), D2
01FA36: 4EB8201A                 jsr     $201a.w
01FA3A: 48C0                     ext.l   D0
01FA3C: 068000000001             addi.l  #$1, D0
01FA42: E280                     asr.l   #1, D0
01FA44: C1C2                     muls.w  D2, D0
01FA46: D080                     add.l   D0, D0
01FA48: D080                     add.l   D0, D0
01FA4A: 4840                     swap    D0
01FA4C: 48C1                     ext.l   D1
01FA4E: 068100000001             addi.l  #$1, D1
01FA54: E281                     asr.l   #1, D1
01FA56: C3C2                     muls.w  D2, D1
01FA58: D281                     add.l   D1, D1
01FA5A: D281                     add.l   D1, D1
01FA5C: 4841                     swap    D1
01FA5E: 362A0006                 move.w  ($6,A2), D3
01FA62: 382A0008                 move.w  ($8,A2), D4
01FA66: 343C0020                 move.w  #$20, D2
01FA6A: D640                     add.w   D0, D3
01FA6C: D841                     add.w   D1, D4
01FA6E: 51CAFFFA                 dbra    D2, $1fa6a
01FA72: 3003                     move.w  D3, D0
01FA74: 3204                     move.w  D4, D1
01FA76: 4E75                     rts

; Code interval begins at 0x022b32
022B32: 4A40                     tst.w   D0
022B34: 6A02                     bpl     $22b38
022B36: 4440                     neg.w   D0
022B38: 0C6D000A1B9C             cmpi.w  #$a, ($1b9c,A5)
022B3E: 6C02                     bge     $22b42
022B40: 6032                     bra     $22b74
022B42: 48E78080                 movem.l D0/A0, -(A7)
022B46: 4EBACF50                 jsr     (-$30b0,PC) ; ($1fa98)
022B4A: 4CDF0101                 movem.l (A7)+, D0/A0
022B4E: 6B02                     bmi     $22b52
022B50: 6022                     bra     $22b74
022B52: 0C401700                 cmpi.w  #$1700, D0
022B56: 6516                     bcs     $22b6e
022B58: 0C401C00                 cmpi.w  #$1c00, D0
022B5C: 6210                     bhi     $22b6e
022B5E: 0C410700                 cmpi.w  #$700, D1
022B62: 6D0A                     blt     $22b6e
022B64: 0C411900                 cmpi.w  #$1900, D1
022B68: 6E04                     bgt     $22b6e
022B6A: 7000                     moveq   #$0, D0
022B6C: 4E75                     rts
022B6E: 7000                     moveq   #$0, D0
022B70: 5340                     subq.w  #1, D0
022B72: 4E75                     rts
022B74: 082D0006F7B5             btst    #$6, (-$84b,A5)
022B7A: 6702                     beq     $22b7e
022B7C: 601C                     bra     $22b9a
022B7E: 0C401800                 cmpi.w  #$1800, D0
022B82: 65EA                     bcs     $22b6e
022B84: 0C401C00                 cmpi.w  #$1c00, D0
022B88: 62E4                     bhi     $22b6e
022B8A: 0C410700                 cmpi.w  #$700, D1
022B8E: 6DDE                     blt     $22b6e
022B90: 0C411900                 cmpi.w  #$1900, D1
022B94: 6ED8                     bgt     $22b6e
022B96: 7000                     moveq   #$0, D0
022B98: 4E75                     rts
022B9A: 0C401700                 cmpi.w  #$1700, D0
022B9E: 65CE                     bcs     $22b6e
022BA0: 0C401C00                 cmpi.w  #$1c00, D0
022BA4: 62C8                     bhi     $22b6e
022BA6: 0C410700                 cmpi.w  #$700, D1
022BAA: 6DC2                     blt     $22b6e
022BAC: 0C411900                 cmpi.w  #$1900, D1
022BB0: 6EBC                     bgt     $22b6e
022BB2: 7000                     moveq   #$0, D0
022BB4: 4E75                     rts

; ROM DATA 0x00208a..0x00228a exclusive: 256 gesigneerde oorspronkelijke Q15-cosinuswoorden voor33 voorspelde stappen
; SHA256 ac630ad052034c1dec1385f6f7aefd1aef91de1c7924cd7dbb0cc971de82b1b9
00208A: 7FFF7FF57FD77FA67F617F087E9C7E1C dc.w $7FFF, $7FF5, $7FD7, $7FA6, $7F61, $7F08, $7E9C, $7E1C
00209A: 7D897CE27C297B5C7A7C79897883776B dc.w $7D89, $7CE2, $7C29, $7B5C, $7A7C, $7989, $7883, $776B
0020AA: 7640750373B5725470E16F5E6DC96C23 dc.w $7640, $7503, $73B5, $7254, $70E1, $6F5E, $6DC9, $6C23
0020BA: 6A6C68A566CE64E762F160EB5ED65CB3 dc.w $6A6C, $68A5, $66CE, $64E7, $62F1, $60EB, $5ED6, $5CB3
0020CA: 5A81584255F4539A51334EBF4C3F49B3 dc.w $5A81, $5842, $55F4, $539A, $5133, $4EBF, $4C3F, $49B3
0020DA: 471C447A41CD3F163C56398C36B933DE dc.w $471C, $447A, $41CD, $3F16, $3C56, $398C, $36B9, $33DE
0020EA: 30FB2E102B1E2826252722231F191C0B dc.w $30FB, $2E10, $2B1E, $2826, $2527, $2223, $1F19, $1C0B
0020FA: 18F815E112C70FAB0C8B096A06470324 dc.w $18F8, $15E1, $12C7, $0FAB, $0C8B, $096A, $0647, $0324
00210A: 0000FCDCF9B9F696F375F055ED39EA1F dc.w $0000, $FCDC, $F9B9, $F696, $F375, $F055, $ED39, $EA1F
00211A: E708E3F5E0E7DDDDDAD9D7DAD4E2D1F0 dc.w $E708, $E3F5, $E0E7, $DDDD, $DAD9, $D7DA, $D4E2, $D1F0
00212A: CF05CC22C947C674C3AAC0EABE33BB86 dc.w $CF05, $CC22, $C947, $C674, $C3AA, $C0EA, $BE33, $BB86
00213A: B8E4B64DB3C1B141AECDAC66AA0CA7BE dc.w $B8E4, $B64D, $B3C1, $B141, $AECD, $AC66, $AA0C, $A7BE
00214A: A57FA34DA12A9F159D0F9B199932975B dc.w $A57F, $A34D, $A12A, $9F15, $9D0F, $9B19, $9932, $975B
00215A: 959493DD923790A28F1F8DAC8C4B8AFD dc.w $9594, $93DD, $9237, $90A2, $8F1F, $8DAC, $8C4B, $8AFD
00216A: 89C08895877D8677858484A483D7831E dc.w $89C0, $8895, $877D, $8677, $8584, $84A4, $83D7, $831E
00217A: 827781E4816480F8809F805A8029800B dc.w $8277, $81E4, $8164, $80F8, $809F, $805A, $8029, $800B
00218A: 8001800B8029805A809F80F8816481E4 dc.w $8001, $800B, $8029, $805A, $809F, $80F8, $8164, $81E4
00219A: 8277831E83D784A485848677877D8895 dc.w $8277, $831E, $83D7, $84A4, $8584, $8677, $877D, $8895
0021AA: 89C08AFD8C4B8DAC8F1F90A2923793DD dc.w $89C0, $8AFD, $8C4B, $8DAC, $8F1F, $90A2, $9237, $93DD
0021BA: 9594975B99329B199D0F9F15A12AA34D dc.w $9594, $975B, $9932, $9B19, $9D0F, $9F15, $A12A, $A34D
0021CA: A57FA7BEAA0CAC66AECDB141B3C1B64D dc.w $A57F, $A7BE, $AA0C, $AC66, $AECD, $B141, $B3C1, $B64D
0021DA: B8E4BB86BE33C0EAC3AAC674C947CC22 dc.w $B8E4, $BB86, $BE33, $C0EA, $C3AA, $C674, $C947, $CC22
0021EA: CF05D1F0D4E2D7DADAD9DDDDE0E7E3F5 dc.w $CF05, $D1F0, $D4E2, $D7DA, $DAD9, $DDDD, $E0E7, $E3F5
0021FA: E708EA1FED39F055F375F696F9B9FCDC dc.w $E708, $EA1F, $ED39, $F055, $F375, $F696, $F9B9, $FCDC
00220A: 000003240647096A0C8B0FAB12C715E1 dc.w $0000, $0324, $0647, $096A, $0C8B, $0FAB, $12C7, $15E1
00221A: 18F81C0B1F192223252728262B1E2E10 dc.w $18F8, $1C0B, $1F19, $2223, $2527, $2826, $2B1E, $2E10
00222A: 30FB33DE36B9398C3C563F1641CD447A dc.w $30FB, $33DE, $36B9, $398C, $3C56, $3F16, $41CD, $447A
00223A: 471C49B34C3F4EBF5133539A55F45842 dc.w $471C, $49B3, $4C3F, $4EBF, $5133, $539A, $55F4, $5842
00224A: 5A815CB35ED660EB62F164E766CE68A5 dc.w $5A81, $5CB3, $5ED6, $60EB, $62F1, $64E7, $66CE, $68A5
00225A: 6A6C6C236DC96F5E70E1725473B57503 dc.w $6A6C, $6C23, $6DC9, $6F5E, $70E1, $7254, $73B5, $7503
00226A: 7640776B788379897A7C7B5C7C297CE2 dc.w $7640, $776B, $7883, $7989, $7A7C, $7B5C, $7C29, $7CE2
00227A: 7D897E1C7E9C7F087F617FA67FD77FF5 dc.w $7D89, $7E1C, $7E9C, $7F08, $7F61, $7FA6, $7FD7, $7FF5
