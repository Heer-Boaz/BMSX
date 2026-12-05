; Hoge bal en terugberekende vlucht
; C: logic/recovered_keeper.c :: powergoal_keeper_lofted_plan
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x022c06, 0x022c1c, 0x022de4, 0x022e5a
; 
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x022c06
022C06: 4A40                     tst.w   D0
022C08: 6A02                     bpl     $22c0c
022C0A: 4440                     neg.w   D0
022C0C: 0C401C00                 cmpi.w  #$1c00, D0
022C10: 6204                     bhi     $22c16
022C12: 7000                     moveq   #$0, D0
022C14: 4E75                     rts
022C16: 7000                     moveq   #$0, D0
022C18: 5340                     subq.w  #1, D0
022C1A: 4E75                     rts
022C1C: 302D1B84                 move.w  ($1b84,A5), D0
022C20: 4EBAFFE4                 jsr     (-$1c,PC) ; ($22c06)
022C24: 6B000108                 bmi     $22d2e
022C28: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022C2E: 4EBAFFAE                 jsr     (-$52,PC) ; ($22bde)
022C32: 6D02                     blt     $22c36
022C34: 6014                     bra     $22c4a
022C36: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022C3C: 1D7C00FF0003             move.b  #$ff, ($3,A6)
022C42: 3D6D1B880004             move.w  ($1b88,A5), ($4,A6)
022C48: 4E75                     rts
022C4A: E9ED00413B48             bfextu  ($3b48,A5) {1:1}, D0; (2+)
022C50: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
022C54: 9240                     sub.w   D0, D1
022C56: 660C                     bne     $22c64
022C58: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022C5E: 422E0003                 clr.b   ($3,A6)
022C62: 4E75                     rts
022C64: 342D1B88                 move.w  ($1b88,A5), D2
022C68: 5342                     subq.w  #1, D2
022C6A: 670E                     beq     $22c7a
022C6C: 3002                     move.w  D2, D0
022C6E: 4EB84F84                 jsr     $4f84.w
022C72: 0C4003D0                 cmpi.w  #$3d0, D0
022C76: 6C02                     bge     $22c7a
022C78: 60EE                     bra     $22c68
022C7A: 0C42000C                 cmpi.w  #$c, D2
022C7E: 6D44                     blt     $22cc4
022C80: 3D420004                 move.w  D2, ($4,A6)
022C84: 4442                     neg.w   D2
022C86: D46D1B88                 add.w   ($1b88,A5), D2
022C8A: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022C90: 5342                     subq.w  #1, D2
022C92: 4A2D3BCA                 tst.b   ($3bca,A5)
022C96: 6706                     beq     $22c9e
022C98: 4EBA014A                 jsr     ($14a,PC) ; ($22de4)
022C9C: 600C                     bra     $22caa
022C9E: 906D3B6C                 sub.w   ($3b6c,A5), D0
022CA2: 926D3B70                 sub.w   ($3b70,A5), D1
022CA6: 51CAFFF6                 dbra    D2, $22c9e
022CAA: 48A7C000                 movem.w D0-D1, -(A7)
022CAE: 4EBAFF2E                 jsr     (-$d2,PC) ; ($22bde)
022CB2: 6A04                     bpl     $22cb8
022CB4: 584F                     addq.w  #4, A7
022CB6: 600C                     bra     $22cc4
022CB8: 4C9F0003                 movem.w (A7)+, D0-D1
022CBC: 1D7C00020003             move.b  #$2, ($3,A6)
022CC2: 4E75                     rts
022CC4: 342D1B88                 move.w  ($1b88,A5), D2
022CC8: 5342                     subq.w  #1, D2
022CCA: 670E                     beq     $22cda
022CCC: 3002                     move.w  D2, D0
022CCE: 4EB84F84                 jsr     $4f84.w
022CD2: 0C4001C0                 cmpi.w  #$1c0, D0
022CD6: 6C02                     bge     $22cda
022CD8: 60EE                     bra     $22cc8
022CDA: 3D420004                 move.w  D2, ($4,A6)
022CDE: 4442                     neg.w   D2
022CE0: D46D1B88                 add.w   ($1b88,A5), D2
022CE4: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022CEA: 5342                     subq.w  #1, D2
022CEC: 4A2D3BCA                 tst.b   ($3bca,A5)
022CF0: 6706                     beq     $22cf8
022CF2: 4EBA00F0                 jsr     ($f0,PC) ; ($22de4)
022CF6: 600C                     bra     $22d04
022CF8: 906D3B6C                 sub.w   ($3b6c,A5), D0
022CFC: 926D3B70                 sub.w   ($3b70,A5), D1
022D00: 51CAFFF6                 dbra    D2, $22cf8
022D04: 48A7C000                 movem.w D0-D1, -(A7)
022D08: 4EBAFED4                 jsr     (-$12c,PC) ; ($22bde)
022D0C: 6D0C                     blt     $22d1a
022D0E: 4C9F0003                 movem.w (A7)+, D0-D1
022D12: 1D7C00010003             move.b  #$1, ($3,A6)
022D18: 6012                     bra     $22d2c
022D1A: 584F                     addq.w  #4, A7
022D1C: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022D22: 3D6D1B880004             move.w  ($1b88,A5), ($4,A6)
022D28: 422E0003                 clr.b   ($3,A6)
022D2C: 4E75                     rts
022D2E: 302D3B4E                 move.w  ($3b4e,A5), D0
022D32: 6A02                     bpl     $22d36
022D34: 4440                     neg.w   D0
022D36: 0C401C00                 cmpi.w  #$1c00, D0
022D3A: 6F14                     ble     $22d50
022D3C: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022D42: 1D7C00FF0003             move.b  #$ff, ($3,A6)
022D48: 3D6D1B880004             move.w  ($1b88,A5), ($4,A6)
022D4E: 4E75                     rts
022D50: 302D1B86                 move.w  ($1b86,A5), D0
022D54: 0C400BD4                 cmpi.w  #$bd4, D0
022D58: 6C14                     bge     $22d6e
022D5A: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022D60: 1D7C00FF0003             move.b  #$ff, ($3,A6)
022D66: 3D6D1B880004             move.w  ($1b88,A5), ($4,A6)
022D6C: 4E75                     rts
022D6E: 0C40142C                 cmpi.w  #$142c, D0
022D72: 6F14                     ble     $22d88
022D74: 4CAD00031B84             movem.w ($1b84,A5), D0-D1
022D7A: 1D7C00FF0003             move.b  #$ff, ($3,A6)
022D80: 3D6D1B880004             move.w  ($1b88,A5), ($4,A6)
022D86: 4E75                     rts
022D88: 4CAD00061B84             movem.w ($1b84,A5), D1-D2
022D8E: 302D1B88                 move.w  ($1b88,A5), D0
022D92: 48E71000                 movem.l D3, -(A7)
022D96: 4A2D3BCA                 tst.b   ($3bca,A5)
022D9A: 6706                     beq     $22da2
022D9C: 4EBA00BC                 jsr     ($bc,PC) ; ($22e5a)
022DA0: 601A                     bra     $22dbc
022DA2: 5340                     subq.w  #1, D0
022DA4: 6716                     beq     $22dbc
022DA6: 926D3B6C                 sub.w   ($3b6c,A5), D1
022DAA: 946D3B70                 sub.w   ($3b70,A5), D2
022DAE: 3601                     move.w  D1, D3
022DB0: 6A02                     bpl     $22db4
022DB2: 4443                     neg.w   D3
022DB4: 0C431BD0                 cmpi.w  #$1bd0, D3
022DB8: 6502                     bcs     $22dbc
022DBA: 60E6                     bra     $22da2
022DBC: 3D410016                 move.w  D1, ($16,A6)
022DC0: 3D420018                 move.w  D2, ($18,A6)
022DC4: 4CDF0008                 movem.l (A7)+, D3
022DC8: 3D40001E                 move.w  D0, ($1e,A6)
022DCC: 48E74000                 movem.l D1, -(A7)
022DD0: 4EB84F84                 jsr     $4f84.w
022DD4: 4CDF0002                 movem.l (A7)+, D1
022DD8: 3D40001A                 move.w  D0, ($1a,A6)
022DDC: 1D7C00100003             move.b  #$10, ($3,A6)
022DE2: 4E75                     rts
022DE4: 3800                     move.w  D0, D4
022DE6: 3A01                     move.w  D1, D5
022DE8: 362D3B68                 move.w  ($3b68,A5), D3
022DEC: 302D1B88                 move.w  ($1b88,A5), D0
022DF0: E448                     lsr.w   #2, D0
022DF2: 4A2D3BCA                 tst.b   ($3bca,A5)
022DF6: 6A04                     bpl     $22dfc
022DF8: 9600                     sub.b   D0, D3
022DFA: 6002                     bra     $22dfe
022DFC: D600                     add.b   D0, D3
022DFE: 7C00                     moveq   #$0, D6
022E00: 7000                     moveq   #$0, D0
022E02: 1003                     move.b  D3, D0
022E04: 4EB90000201A             jsr     $201a.l
022E0A: 48C0                     ext.l   D0
022E0C: 068000000001             addi.l  #$1, D0
022E12: D080                     add.l   D0, D0
022E14: E480                     asr.l   #2, D0
022E16: C1ED3B6A                 muls.w  ($3b6a,A5), D0
022E1A: D080                     add.l   D0, D0
022E1C: D080                     add.l   D0, D0
022E1E: 4840                     swap    D0
022E20: 9840                     sub.w   D0, D4
022E22: 48C1                     ext.l   D1
022E24: 068100000001             addi.l  #$1, D1
022E2A: D281                     add.l   D1, D1
022E2C: E481                     asr.l   #2, D1
022E2E: C3ED3B6A                 muls.w  ($3b6a,A5), D1
022E32: D281                     add.l   D1, D1
022E34: D281                     add.l   D1, D1
022E36: 4841                     swap    D1
022E38: 9A41                     sub.w   D1, D5
022E3A: 5246                     addq.w  #1, D6
022E3C: 02460003                 andi.w  #$3, D6
022E40: 4A46                     tst.w   D6
022E42: 660C                     bne     $22e50
022E44: 4A2D3BCA                 tst.b   ($3bca,A5)
022E48: 6A04                     bpl     $22e4e
022E4A: 5203                     addq.b  #1, D3
022E4C: 6002                     bra     $22e50
022E4E: 5303                     subq.b  #1, D3
022E50: 51CAFFAE                 dbra    D2, $22e00
022E54: 3004                     move.w  D4, D0
022E56: 3205                     move.w  D5, D1
022E58: 4E75                     rts
022E5A: 3801                     move.w  D1, D4
022E5C: 3A02                     move.w  D2, D5
022E5E: 362D3B68                 move.w  ($3b68,A5), D3
022E62: 3400                     move.w  D0, D2
022E64: E448                     lsr.w   #2, D0
022E66: 4A2D3BCA                 tst.b   ($3bca,A5)
022E6A: 6A04                     bpl     $22e70
022E6C: 9600                     sub.b   D0, D3
022E6E: 6002                     bra     $22e72
022E70: D600                     add.b   D0, D3
022E72: 7C00                     moveq   #$0, D6
022E74: 7000                     moveq   #$0, D0
022E76: 1003                     move.b  D3, D0
022E78: 4EB90000201A             jsr     $201a.l
022E7E: 48C0                     ext.l   D0
022E80: 068000000001             addi.l  #$1, D0
022E86: D080                     add.l   D0, D0
022E88: E480                     asr.l   #2, D0
022E8A: C1ED3B6A                 muls.w  ($3b6a,A5), D0
022E8E: D080                     add.l   D0, D0
022E90: D080                     add.l   D0, D0
022E92: 4840                     swap    D0
022E94: 9840                     sub.w   D0, D4
022E96: 48C1                     ext.l   D1
022E98: 068100000001             addi.l  #$1, D1
022E9E: D281                     add.l   D1, D1
022EA0: E481                     asr.l   #2, D1
022EA2: C3ED3B6A                 muls.w  ($3b6a,A5), D1
022EA6: D281                     add.l   D1, D1
022EA8: D281                     add.l   D1, D1
022EAA: 4841                     swap    D1
022EAC: 9A41                     sub.w   D1, D5
022EAE: 3004                     move.w  D4, D0
022EB0: 6A02                     bpl     $22eb4
022EB2: 4440                     neg.w   D0
022EB4: 0C401BD0                 cmpi.w  #$1bd0, D0
022EB8: 6520                     bcs     $22eda
022EBA: 5342                     subq.w  #1, D2
022EBC: 6700001C                 beq     $22eda
022EC0: 5246                     addq.w  #1, D6
022EC2: 02460003                 andi.w  #$3, D6
022EC6: 4A46                     tst.w   D6
022EC8: 660C                     bne     $22ed6
022ECA: 4A2D3BCA                 tst.b   ($3bca,A5)
022ECE: 6A04                     bpl     $22ed4
022ED0: 5203                     addq.b  #1, D3
022ED2: 6002                     bra     $22ed6
022ED4: 5303                     subq.b  #1, D3
022ED6: 6000FF9C                 bra     $22e74
022EDA: 3002                     move.w  D2, D0
022EDC: 3204                     move.w  D4, D1
022EDE: 3405                     move.w  D5, D2
022EE0: 4E75                     rts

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
