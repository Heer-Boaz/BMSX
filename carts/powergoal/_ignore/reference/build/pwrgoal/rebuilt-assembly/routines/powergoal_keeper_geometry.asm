; Oudere keepergeometrie met scratchbyte
; C: logic/recovered_keeper.c :: powergoal_keeper_geometry
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00200a, 0x004dce, 0x004ea8
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00200a
00200A: 060000C0                 addi.b  #-$40, D0
00200E: 024000FF                 andi.w  #$ff, D0
002012: 303B03200076             move.w  ($76,PC,D0.w*2), D0
002018: 4E75                     rts

; Code interval begins at 0x004dce
004DCE: 422DFC94                 clr.b   (-$36c,A5)
004DD2: 4A40                     tst.w   D0
004DD4: 6A08                     bpl     $4dde
004DD6: 4440                     neg.w   D0
004DD8: 08ED0004FC94             bset    #$4, (-$36c,A5)
004DDE: 4A41                     tst.w   D1
004DE0: 6A08                     bpl     $4dea
004DE2: 4441                     neg.w   D1
004DE4: 08ED0003FC94             bset    #$3, (-$36c,A5)
004DEA: B240                     cmp.w   D0, D1
004DEC: 6308                     bls     $4df6
004DEE: C141                     exg     D0, D1
004DF0: 08ED0002FC94             bset    #$2, (-$36c,A5)
004DF6: 4A40                     tst.w   D0
004DF8: 672C                     beq     $4e26
004DFA: 0C400010                 cmpi.w  #$10, D0
004DFE: 6208                     bhi     $4e08
004E00: D040                     add.w   D0, D0
004E02: D040                     add.w   D0, D0
004E04: D241                     add.w   D1, D1
004E06: D241                     add.w   D1, D1
004E08: 48C1                     ext.l   D1
004E0A: ED89                     lsl.l   #6, D1
004E0C: 82C0                     divu.w  D0, D1
004E0E: 6914                     bvs     $4e24
004E10: 7000                     moveq   #$0, D0
004E12: 103B1052                 move.b  ($52,PC,D1.w), D0
004E16: 7200                     moveq   #$0, D1
004E18: 122DFC94                 move.b  (-$36c,A5), D1
004E1C: 4EFB11210028             jmp     ([$28,PC,D1.w])

; Code interval begins at 0x004e24
004E24: 7000                     moveq   #$0, D0
004E26: 4A41                     tst.w   D1
004E28: 6B12                     bmi     $4e3c
004E2A: 4400                     neg.b   D0
004E2C: 06000040                 addi.b  #$40, D0
004E30: 4E75                     rts

; Code interval begins at 0x004e3c
004E3C: 060000C0                 addi.b  #-$40, D0
004E40: 4E75                     rts

; Code interval begins at 0x004ea8
004EA8: 48A7C000                 movem.w D0-D1, -(A7)
004EAC: 4EBAFF20                 jsr     (-$e0,PC) ; ($4dce)
004EB0: 3F00                     move.w  D0, -(A7)
004EB2: 082D0002FC94             btst    #$2, (-$36c,A5)
004EB8: 660C                     bne     $4ec6
004EBA: 4EB8200E                 jsr     $200e.w
004EBE: 7200                     moveq   #$0, D1
004EC0: 322F0002                 move.w  ($2,A7), D1
004EC4: 600A                     bra     $4ed0
004EC6: 4EB8200A                 jsr     $200a.w
004ECA: 7200                     moveq   #$0, D1
004ECC: 322F0004                 move.w  ($4,A7), D1
004ED0: 4A40                     tst.w   D0
004ED2: 6712                     beq     $4ee6
004ED4: 4841                     swap    D1
004ED6: E281                     asr.l   #1, D1
004ED8: 83C0                     divs.w  D0, D1
004EDA: 6804                     bvc     $4ee0
004EDC: 323C7FFF                 move.w  #$7fff, D1
004EE0: 301F                     move.w  (A7)+, D0
004EE2: 588F                     addq.l  #4, A7
004EE4: 4E75                     rts
004EE6: 301F                     move.w  (A7)+, D0
004EE8: 7200                     moveq   #$0, D1
004EEA: 588F                     addq.l  #4, A7
004EEC: 4E75                     rts

; ROM DATA 0x004e66..0x004ea7 exclusive: Oudere hoeklookup voor keepergeometrie
; SHA256 14ab20fe63e7ed6bd58ccb261fe8a8d01eb47adb486b5b8b8a3191d688af042c
004E66: 00010102030304050506060708080909 dc.b $00, $01, $01, $02, $03, $03, $04, $05, $05, $06, $06, $07, $08, $08, $09, $09
004E76: 0A0B0B0C0C0D0E0E0F0F101011111212 dc.b $0A, $0B, $0B, $0C, $0C, $0D, $0E, $0E, $0F, $0F, $10, $10, $11, $11, $12, $12
004E86: 1313141415151616171718181919191A dc.b $13, $13, $14, $14, $15, $15, $16, $16, $17, $17, $18, $18, $19, $19, $19, $1A
004E96: 1A1B1B1B1C1C1D1D1D1E1E1E1F1F1F20 dc.b $1A, $1B, $1B, $1B, $1C, $1C, $1D, $1D, $1D, $1E, $1E, $1E, $1F, $1F, $1F, $20
004EA6: 20                               dc.b $20

; ROM DATA 0x00208a..0x00228a exclusive: 256 gesigneerde Q15-cosinuswoorden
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
