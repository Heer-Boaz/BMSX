; powergoal_selection_tick
; C: logic/recovered_selection.c :: powergoal_selection_tick
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02bef6
; Top-level original task interval ends at2c508. This C function implements nearest-opponent and team bookkeeping prefix, skip trigger, and dispatches the separately listed single/multiple controller paths. Geometry call2bc1c is implemented in recovered_geometry.c. The jump table is data, not code.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02bef6
02BEF6: 7E09                     moveq   #$9, D7
02BEF8: 206A004C                 movea.l ($4c,A2), A0
02BEFC: 43ED2EC8                 lea     ($2ec8,A5), A1
02BF00: 4A2A0017                 tst.b   ($17,A2)
02BF04: 6704                     beq     $2bf0a
02BF06: 43ED23C8                 lea     ($23c8,A5), A1
02BF0A: 317CFFFF0078             move.w  #$ffff, ($78,A0)
02BF10: 3010                     move.w  (A0), D0
02BF12: 08000000                 btst    #$0, D0
02BF16: 677E                     beq     $2bf96
02BF18: 4CA80003004C             movem.w ($4c,A0), D0-D1
02BF1E: 064000D0                 addi.w  #$d0, D0
02BF22: 0C4001A0                 cmpi.w  #$1a0, D0
02BF26: 626E                     bhi     $2bf96
02BF28: 06410050                 addi.w  #$50, D1
02BF2C: 0C410130                 cmpi.w  #$130, D1
02BF30: 6264                     bhi     $2bf96
02BF32: 7C09                     moveq   #$9, D6
02BF34: 3A3CFFFF                 move.w  #$ffff, D5
02BF38: 2849                     movea.l A1, A4
02BF3A: 3014                     move.w  (A4), D0
02BF3C: 6B3C                     bmi     $2bf7a
02BF3E: 08000000                 btst    #$0, D0
02BF42: 6736                     beq     $2bf7a
02BF44: 4CAC00030006             movem.w ($6,A4), D0-D1
02BF4A: 90680006                 sub.w   ($6,A0), D0
02BF4E: 92680008                 sub.w   ($8,A0), D1
02BF52: 3400                     move.w  D0, D2
02BF54: 06420480                 addi.w  #$480, D2
02BF58: 0C420900                 cmpi.w  #$900, D2
02BF5C: 621C                     bhi     $2bf7a
02BF5E: 3601                     move.w  D1, D3
02BF60: 06430480                 addi.w  #$480, D3
02BF64: 0C430900                 cmpi.w  #$900, D3
02BF68: 6210                     bhi     $2bf7a
02BF6A: 4EB90002BC1C             jsr     $2bc1c.l
02BF70: BA41                     cmp.w   D1, D5
02BF72: 6506                     bcs     $2bf7a
02BF74: 3800                     move.w  D0, D4
02BF76: 3A01                     move.w  D1, D5
02BF78: 264C                     movea.l A4, A3
02BF7A: 49EC0100                 lea     ($100,A4), A4
02BF7E: 51CEFFBA                 dbra    D6, $2bf3a
02BF82: 31450080                 move.w  D5, ($80,A0)
02BF86: 6B0E                     bmi     $2bf96
02BF88: 3144007E                 move.w  D4, ($7e,A0)
02BF8C: 316B00240078             move.w  ($24,A3), ($78,A0)
02BF92: 214B007A                 move.l  A3, ($7a,A0)
02BF96: 41E80100                 lea     ($100,A0), A0
02BF9A: 51CFFF6E                 dbra    D7, $2bf0a
02BF9E: 082D00063B48             btst    #$6, ($3b48,A5)
02BFA4: 56C0                     sne     D0
02BFA6: B02A0017                 cmp.b   ($17,A2), D0
02BFAA: 6706                     beq     $2bfb2
02BFAC: 50EA0018                 st      ($18,A2)
02BFB0: 6014                     bra     $2bfc6
02BFB2: 4A2A0018                 tst.b   ($18,A2)
02BFB6: 670E                     beq     $2bfc6
02BFB8: 51EA0018                 sf      ($18,A2)
02BFBC: 526A0058                 addq.w  #1, ($58,A2)
02BFC0: 026A00030058             andi.w  #$3, ($58,A2)
02BFC6: 41ED3A48                 lea     ($3a48,A5), A0
02BFCA: 4A2A0017                 tst.b   ($17,A2)
02BFCE: 6704                     beq     $2bfd4
02BFD0: 41ED39C8                 lea     ($39c8,A5), A0
02BFD4: 30280002                 move.w  ($2,A0), D0
02BFD8: 0C400006                 cmpi.w  #$6, D0
02BFDC: 6302                     bls     $2bfe0
02BFDE: 7006                     moveq   #$6, D0
02BFE0: D040                     add.w   D0, D0
02BFE2: 3540001A                 move.w  D0, ($1a,A2)
02BFE6: 4A2A0018                 tst.b   ($18,A2)
02BFEA: 6728                     beq     $2c014
02BFEC: 4A6D0090                 tst.w   ($90,A5)
02BFF0: 6622                     bne     $2c014
02BFF2: 4A2A0019                 tst.b   ($19,A2)
02BFF6: 6624                     bne     $2c01c
02BFF8: 526A0056                 addq.w  #1, ($56,A2)
02BFFC: 0C6A032A0056             cmpi.w  #$32a, ($56,A2)
02C002: 6518                     bcs     $2c01c
02C004: 50EA0019                 st      ($19,A2)
02C008: 522A006D                 addq.b  #1, ($6d,A2)
02C00C: 357C03840056             move.w  #$384, ($56,A2)
02C012: 6008                     bra     $2c01c
02C014: 426A0056                 clr.w   ($56,A2)
02C018: 51EA0019                 sf      ($19,A2)
02C01C: 4A2A006C                 tst.b   ($6c,A2)
02C020: 6B04                     bmi     $2c026
02C022: 532A006C                 subq.b  #1, ($6c,A2)
02C026: 102A0016                 move.b  ($16,A2), D0
02C02A: 6704                     beq     $2c030
02C02C: 4EBA07BA                 jsr     ($7ba,PC) ; ($2c7e8)
02C030: 7000                     moveq   #$0, D0
02C032: 102A0016                 move.b  ($16,A2), D0
02C036: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x02c7e8
02C7E8: 4A2D06EB                 tst.b   ($6eb,A5)
02C7EC: 6730                     beq     $2c81e
02C7EE: 4A2D06EA                 tst.b   ($6ea,A5)
02C7F2: 662A                     bne     $2c81e
02C7F4: 2F02                     move.l  D2, -(A7)
02C7F6: 7203                     moveq   #$3, D1
02C7F8: 41ED3DC8                 lea     ($3dc8,A5), A0
02C7FC: 0300                     btst    D1, D0
02C7FE: 6714                     beq     $2c814
02C800: 14280002                 move.b  ($2,A0), D2
02C804: 02020070                 andi.b  #$70, D2
02C808: 0C020070                 cmpi.b  #$70, D2
02C80C: 6706                     beq     $2c814
02C80E: 50ED06EA                 st      ($6ea,A5)
02C812: 6008                     bra     $2c81c
02C814: 41E8FF80                 lea     (-$80,A0), A0
02C818: 51C9FFE2                 dbra    D1, $2c7fc
02C81C: 241F                     move.l  (A7)+, D2
02C81E: 4E75                     rts

; ROM DATA 0x02c03c..0x02c07c exclusive: 16 absolute dispatch pointers indexed by team controller mask0..15
; SHA256 e8d626779362b098b5f246a90e57221ad1ef61ac33ee37654c41a2ca3779c9f0
02C03C: 0002C5080002C07C0002C0820002C2BE dc.b $00, $02, $C5, $08, $00, $02, $C0, $7C, $00, $02, $C0, $82, $00, $02, $C2, $BE
02C04C: 0002C0880002C2C20002C2C60002C2E6 dc.b $00, $02, $C0, $88, $00, $02, $C2, $C2, $00, $02, $C2, $C6, $00, $02, $C2, $E6
02C05C: 0002C08E0002C2CA0002C2CE0002C2EA dc.b $00, $02, $C0, $8E, $00, $02, $C2, $CA, $00, $02, $C2, $CE, $00, $02, $C2, $EA
02C06C: 0002C2D20002C2EE0002C2F20002C306 dc.b $00, $02, $C2, $D2, $00, $02, $C2, $EE, $00, $02, $C2, $F2, $00, $02, $C3, $06

; ROM DATA 0x02bcc2..0x02bec3 exclusive: original geometry octant table
; SHA256 3965d745dbf9407548d6de361b1bd1ff90df7d34584f16d42f214e023648bf5c
02BCC2: 00000000000000010101010101010101 dc.b $00, $00, $00, $00, $00, $00, $00, $01, $01, $01, $01, $01, $01, $01, $01, $01
02BCD2: 01010102020202020202020202020202 dc.b $01, $01, $01, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02, $02
02BCE2: 03030303030303030303030303040404 dc.b $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $03, $04, $04, $04
02BCF2: 04040404040404040405050505050505 dc.b $04, $04, $04, $04, $04, $04, $04, $04, $04, $05, $05, $05, $05, $05, $05, $05
02BD02: 05050505050506060606060606060606 dc.b $05, $05, $05, $05, $05, $05, $06, $06, $06, $06, $06, $06, $06, $06, $06, $06
02BD12: 06060607070707070707070707070707 dc.b $06, $06, $06, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07, $07
02BD22: 08080808080808080808080808090909 dc.b $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $08, $09, $09, $09
02BD32: 090909090909090909090A0A0A0A0A0A dc.b $09, $09, $09, $09, $09, $09, $09, $09, $09, $09, $0A, $0A, $0A, $0A, $0A, $0A
02BD42: 0A0A0A0A0A0A0A0B0B0B0B0B0B0B0B0B dc.b $0A, $0A, $0A, $0A, $0A, $0A, $0A, $0B, $0B, $0B, $0B, $0B, $0B, $0B, $0B, $0B
02BD52: 0B0B0B0B0B0C0C0C0C0C0C0C0C0C0C0C dc.b $0B, $0B, $0B, $0B, $0B, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C, $0C
02BD62: 0C0C0C0D0D0D0D0D0D0D0D0D0D0D0D0D dc.b $0C, $0C, $0C, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D, $0D
02BD72: 0D0E0E0E0E0E0E0E0E0E0E0E0E0E0E0F dc.b $0D, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0E, $0F
02BD82: 0F0F0F0F0F0F0F0F0F0F0F0F0F101010 dc.b $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $0F, $10, $10, $10
02BD92: 10101010101010101010101011111111 dc.b $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $10, $11, $11, $11, $11
02BDA2: 11111111111111111111111212121212 dc.b $11, $11, $11, $11, $11, $11, $11, $11, $11, $11, $11, $12, $12, $12, $12, $12
02BDB2: 12121212121212121212131313131313 dc.b $12, $12, $12, $12, $12, $12, $12, $12, $12, $12, $13, $13, $13, $13, $13, $13
02BDC2: 13131313131313131313141414141414 dc.b $13, $13, $13, $13, $13, $13, $13, $13, $13, $13, $14, $14, $14, $14, $14, $14
02BDD2: 14141414141414141414151515151515 dc.b $14, $14, $14, $14, $14, $14, $14, $14, $14, $14, $15, $15, $15, $15, $15, $15
02BDE2: 15151515151515151515151616161616 dc.b $15, $15, $15, $15, $15, $15, $15, $15, $15, $15, $15, $16, $16, $16, $16, $16
02BDF2: 16161616161616161616161617171717 dc.b $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $16, $17, $17, $17, $17
02BE02: 17171717171717171717171717171818 dc.b $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $17, $18, $18
02BE12: 18181818181818181818181818181818 dc.b $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18, $18
02BE22: 19191919191919191919191919191919 dc.b $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19, $19
02BE32: 1919191A1A1A1A1A1A1A1A1A1A1A1A1A dc.b $19, $19, $19, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A, $1A
02BE42: 1A1A1A1A1A1A1B1B1B1B1B1B1B1B1B1B dc.b $1A, $1A, $1A, $1A, $1A, $1A, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B
02BE52: 1B1B1B1B1B1B1B1B1B1B1C1C1C1C1C1C dc.b $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1B, $1C, $1C, $1C, $1C, $1C, $1C
02BE62: 1C1C1C1C1C1C1C1C1C1C1C1C1C1C1C1D dc.b $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1C, $1D
02BE72: 1D1D1D1D1D1D1D1D1D1D1D1D1D1D1D1D dc.b $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D, $1D
02BE82: 1D1D1D1D1D1E1E1E1E1E1E1E1E1E1E1E dc.b $1D, $1D, $1D, $1D, $1D, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E
02BE92: 1E1E1E1E1E1E1E1E1E1E1E1E1F1F1F1F dc.b $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1E, $1F, $1F, $1F, $1F
02BEA2: 1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F1F dc.b $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F, $1F
02BEB2: 1F1F1F1F202020202020202020202020 dc.b $1F, $1F, $1F, $1F, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20, $20
02BEC2: 20                               dc.b $20

; ROM DATA 0x00208a..0x00228a exclusive: 256 signed Q15 cosine words
; SHA256 ac630ad052034c1dec1385f6f7aefd1aef91de1c7924cd7dbb0cc971de82b1b9
00208A: 7FFF7FF57FD77FA67F617F087E9C7E1C dc.b $7F, $FF, $7F, $F5, $7F, $D7, $7F, $A6, $7F, $61, $7F, $08, $7E, $9C, $7E, $1C
00209A: 7D897CE27C297B5C7A7C79897883776B dc.b $7D, $89, $7C, $E2, $7C, $29, $7B, $5C, $7A, $7C, $79, $89, $78, $83, $77, $6B
0020AA: 7640750373B5725470E16F5E6DC96C23 dc.b $76, $40, $75, $03, $73, $B5, $72, $54, $70, $E1, $6F, $5E, $6D, $C9, $6C, $23
0020BA: 6A6C68A566CE64E762F160EB5ED65CB3 dc.b $6A, $6C, $68, $A5, $66, $CE, $64, $E7, $62, $F1, $60, $EB, $5E, $D6, $5C, $B3
0020CA: 5A81584255F4539A51334EBF4C3F49B3 dc.b $5A, $81, $58, $42, $55, $F4, $53, $9A, $51, $33, $4E, $BF, $4C, $3F, $49, $B3
0020DA: 471C447A41CD3F163C56398C36B933DE dc.b $47, $1C, $44, $7A, $41, $CD, $3F, $16, $3C, $56, $39, $8C, $36, $B9, $33, $DE
0020EA: 30FB2E102B1E2826252722231F191C0B dc.b $30, $FB, $2E, $10, $2B, $1E, $28, $26, $25, $27, $22, $23, $1F, $19, $1C, $0B
0020FA: 18F815E112C70FAB0C8B096A06470324 dc.b $18, $F8, $15, $E1, $12, $C7, $0F, $AB, $0C, $8B, $09, $6A, $06, $47, $03, $24
00210A: 0000FCDCF9B9F696F375F055ED39EA1F dc.b $00, $00, $FC, $DC, $F9, $B9, $F6, $96, $F3, $75, $F0, $55, $ED, $39, $EA, $1F
00211A: E708E3F5E0E7DDDDDAD9D7DAD4E2D1F0 dc.b $E7, $08, $E3, $F5, $E0, $E7, $DD, $DD, $DA, $D9, $D7, $DA, $D4, $E2, $D1, $F0
00212A: CF05CC22C947C674C3AAC0EABE33BB86 dc.b $CF, $05, $CC, $22, $C9, $47, $C6, $74, $C3, $AA, $C0, $EA, $BE, $33, $BB, $86
00213A: B8E4B64DB3C1B141AECDAC66AA0CA7BE dc.b $B8, $E4, $B6, $4D, $B3, $C1, $B1, $41, $AE, $CD, $AC, $66, $AA, $0C, $A7, $BE
00214A: A57FA34DA12A9F159D0F9B199932975B dc.b $A5, $7F, $A3, $4D, $A1, $2A, $9F, $15, $9D, $0F, $9B, $19, $99, $32, $97, $5B
00215A: 959493DD923790A28F1F8DAC8C4B8AFD dc.b $95, $94, $93, $DD, $92, $37, $90, $A2, $8F, $1F, $8D, $AC, $8C, $4B, $8A, $FD
00216A: 89C08895877D8677858484A483D7831E dc.b $89, $C0, $88, $95, $87, $7D, $86, $77, $85, $84, $84, $A4, $83, $D7, $83, $1E
00217A: 827781E4816480F8809F805A8029800B dc.b $82, $77, $81, $E4, $81, $64, $80, $F8, $80, $9F, $80, $5A, $80, $29, $80, $0B
00218A: 8001800B8029805A809F80F8816481E4 dc.b $80, $01, $80, $0B, $80, $29, $80, $5A, $80, $9F, $80, $F8, $81, $64, $81, $E4
00219A: 8277831E83D784A485848677877D8895 dc.b $82, $77, $83, $1E, $83, $D7, $84, $A4, $85, $84, $86, $77, $87, $7D, $88, $95
0021AA: 89C08AFD8C4B8DAC8F1F90A2923793DD dc.b $89, $C0, $8A, $FD, $8C, $4B, $8D, $AC, $8F, $1F, $90, $A2, $92, $37, $93, $DD
0021BA: 9594975B99329B199D0F9F15A12AA34D dc.b $95, $94, $97, $5B, $99, $32, $9B, $19, $9D, $0F, $9F, $15, $A1, $2A, $A3, $4D
0021CA: A57FA7BEAA0CAC66AECDB141B3C1B64D dc.b $A5, $7F, $A7, $BE, $AA, $0C, $AC, $66, $AE, $CD, $B1, $41, $B3, $C1, $B6, $4D
0021DA: B8E4BB86BE33C0EAC3AAC674C947CC22 dc.b $B8, $E4, $BB, $86, $BE, $33, $C0, $EA, $C3, $AA, $C6, $74, $C9, $47, $CC, $22
0021EA: CF05D1F0D4E2D7DADAD9DDDDE0E7E3F5 dc.b $CF, $05, $D1, $F0, $D4, $E2, $D7, $DA, $DA, $D9, $DD, $DD, $E0, $E7, $E3, $F5
0021FA: E708EA1FED39F055F375F696F9B9FCDC dc.b $E7, $08, $EA, $1F, $ED, $39, $F0, $55, $F3, $75, $F6, $96, $F9, $B9, $FC, $DC
00220A: 000003240647096A0C8B0FAB12C715E1 dc.b $00, $00, $03, $24, $06, $47, $09, $6A, $0C, $8B, $0F, $AB, $12, $C7, $15, $E1
00221A: 18F81C0B1F192223252728262B1E2E10 dc.b $18, $F8, $1C, $0B, $1F, $19, $22, $23, $25, $27, $28, $26, $2B, $1E, $2E, $10
00222A: 30FB33DE36B9398C3C563F1641CD447A dc.b $30, $FB, $33, $DE, $36, $B9, $39, $8C, $3C, $56, $3F, $16, $41, $CD, $44, $7A
00223A: 471C49B34C3F4EBF5133539A55F45842 dc.b $47, $1C, $49, $B3, $4C, $3F, $4E, $BF, $51, $33, $53, $9A, $55, $F4, $58, $42
00224A: 5A815CB35ED660EB62F164E766CE68A5 dc.b $5A, $81, $5C, $B3, $5E, $D6, $60, $EB, $62, $F1, $64, $E7, $66, $CE, $68, $A5
00225A: 6A6C6C236DC96F5E70E1725473B57503 dc.b $6A, $6C, $6C, $23, $6D, $C9, $6F, $5E, $70, $E1, $72, $54, $73, $B5, $75, $03
00226A: 7640776B788379897A7C7B5C7C297CE2 dc.b $76, $40, $77, $6B, $78, $83, $79, $89, $7A, $7C, $7B, $5C, $7C, $29, $7C, $E2
00227A: 7D897E1C7E9C7F087F617FA67FD77FF5 dc.b $7D, $89, $7E, $1C, $7E, $9C, $7F, $08, $7F, $61, $7F, $A6, $7F, $D7, $7F, $F5
