; Schot voorspellen en keeperreactie plannen
; C: logic/recovered_keeper.c :: powergoal_keeper_plan
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004ef4, 0x004f84, 0x022eea, 0x023406
; Alle plannermodi blijven behouden; de volledige reactie is niet voor elke gekozen mode gereconstrueerd.
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004ef4
004EF4: 342D3B68                 move.w  ($3b68,A5), D2
004EF8: 3002                     move.w  D2, D0
004EFA: 4EB8200A                 jsr     $200a.w
004EFE: 6750                     beq     $4f50
004F00: C142                     exg     D0, D2
004F02: 4EB8200E                 jsr     $200e.w
004F06: 6772                     beq     $4f7a
004F08: 48C2                     ext.l   D2
004F0A: E18A                     lsl.l   #8, D2
004F0C: 85C0                     divs.w  D0, D2
004F0E: 6940                     bvs     $4f50
004F10: 6768                     beq     $4f7a
004F12: 48C2                     ext.l   D2
004F14: 4CAD00093B4E             movem.w ($3b4e,A5), D0/D3
004F1A: C1C2                     muls.w  D2, D0
004F1C: E18B                     lsl.l   #8, D3
004F1E: 9680                     sub.l   D0, D3
004F20: 4CAA00030006             movem.w ($6,A2), D0-D1
004F26: 4840                     swap    D0
004F28: 4240                     clr.w   D0
004F2A: 4C420800                 divs.l  D2, D0; (2+)
004F2E: E189                     lsl.l   #8, D1
004F30: D081                     add.l   D1, D0
004F32: 223CFFFF0000             move.l  #$ffff0000, D1
004F38: 83C2                     divs.w  D2, D1
004F3A: 9083                     sub.l   D3, D0
004F3C: 4441                     neg.w   D1
004F3E: D242                     add.w   D2, D1
004F40: 48C1                     ext.l   D1
004F42: 4C410800                 divs.l  D1, D0; (2+)
004F46: 3200                     move.w  D0, D1
004F48: C3C2                     muls.w  D2, D1
004F4A: D283                     add.l   D3, D1
004F4C: E081                     asr.l   #8, D1
004F4E: 6008                     bra     $4f58
004F50: 302A0006                 move.w  ($6,A2), D0
004F54: 322D3B50                 move.w  ($3b50,A5), D1
004F58: 48A7C000                 movem.w D0-D1, -(A7)
004F5C: 906D3B4E                 sub.w   ($3b4e,A5), D0
004F60: 926D3B50                 sub.w   ($3b50,A5), D1
004F64: 4EBAFE68                 jsr     (-$198,PC) ; ($4dce)
004F68: 902D3B69                 sub.b   ($3b69,A5), D0
004F6C: 06000010                 addi.b  #$10, D0
004F70: 04000021                 subi.b  #$21, D0
004F74: 4C9F0003                 movem.w (A7)+, D0-D1
004F78: 4E75                     rts
004F7A: 302D3B4E                 move.w  ($3b4e,A5), D0
004F7E: 322A0008                 move.w  ($8,A2), D1
004F82: 60D4                     bra     $4f58
004F84: 4840                     swap    D0
004F86: 4240                     clr.w   D0
004F88: 4840                     swap    D0
004F8A: 222D3B74                 move.l  ($3b74,A5), D1
004F8E: 4C001801                 muls.l  D0, D1; (2+)
004F92: C0C0                     mulu.w  D0, D0
004F94: 2F00                     move.l  D0, -(A7)
004F96: 203CFFFF2000             move.l  #$ffff2000, D0
004F9C: 082D00053B48             btst    #$5, ($3b48,A5)
004FA2: 6606                     bne     $4faa
004FA4: 203CFFFF2000             move.l  #$ffff2000, D0
004FAA: 4C1F0800                 muls.l  (A7)+, D0; (2+)
004FAE: D081                     add.l   D1, D0
004FB0: 4840                     swap    D0
004FB2: D06D3B52                 add.w   ($3b52,A5), D0
004FB6: 4E75                     rts

; Code interval begins at 0x022eea
022EEA: 422E0037                 clr.b   ($37,A6)
022EEE: 422E0033                 clr.b   ($33,A6)
022EF2: 422E0036                 clr.b   ($36,A6)
022EF6: 4EB84EF4                 jsr     $4ef4.w
022EFA: 650E                     bcs     $22f0a
022EFC: 4EBA0508                 jsr     ($508,PC) ; ($23406)
022F00: 6A08                     bpl     $22f0a
022F02: 1D7C00480003             move.b  #$48, ($3,A6)
022F08: 4E75                     rts
022F0A: 48AE00030016             movem.w D0-D1, ($16,A6)
022F10: 0C6D00103B74             cmpi.w  #$10, ($3b74,A5)
022F16: 6C06                     bge     $22f1e
022F18: 1D7C00010036             move.b  #$1, ($36,A6)
022F1E: 0C6D01503B52             cmpi.w  #$150, ($3b52,A5)
022F24: 6D04                     blt     $22f2a
022F26: 422E0036                 clr.b   ($36,A6)
022F2A: 48E72000                 movem.l D2, -(A7)
022F2E: 3400                     move.w  D0, D2
022F30: 6A02                     bpl     $22f34
022F32: 4442                     neg.w   D2
022F34: 0C421800                 cmpi.w  #$1800, D2
022F38: 640C                     bcc     $22f46
022F3A: 1D7C00480003             move.b  #$48, ($3,A6)
022F40: 4CDF0004                 movem.l (A7)+, D2
022F44: 4E75                     rts
022F46: 0C421C00                 cmpi.w  #$1c00, D2
022F4A: 650A                     bcs     $22f56
022F4C: 4EBA04B8                 jsr     ($4b8,PC) ; ($23406)
022F50: 48AE00030016             movem.w D0-D1, ($16,A6)
022F56: 0C411580                 cmpi.w  #$1580, D1
022F5A: 650C                     bcs     $22f68
022F5C: 1D7C00480003             move.b  #$48, ($3,A6)
022F62: 4CDF0004                 movem.l (A7)+, D2
022F66: 4E75                     rts
022F68: 0C410A80                 cmpi.w  #$a80, D1
022F6C: 640C                     bcc     $22f7a
022F6E: 1D7C00480003             move.b  #$48, ($3,A6)
022F74: 4CDF0004                 movem.l (A7)+, D2
022F78: 4E75                     rts
022F7A: 4CDF0004                 movem.l (A7)+, D2
022F7E: 906A0006                 sub.w   ($6,A2), D0
022F82: 926A0008                 sub.w   ($8,A2), D1
022F86: 4EB84EA8                 jsr     $4ea8.w
022F8A: 3540005E                 move.w  D0, ($5e,A2)
022F8E: 3D41001C                 move.w  D1, ($1c,A6)
022F92: 4CAE00030016             movem.w ($16,A6), D0-D1
022F98: 906D3B4E                 sub.w   ($3b4e,A5), D0
022F9C: 926D3B50                 sub.w   ($3b50,A5), D1
022FA0: 4EB84EA8                 jsr     $4ea8.w
022FA4: 7000                     moveq   #$0, D0
022FA6: 3001                     move.w  D1, D0
022FA8: 4A6D3B6A                 tst.w   ($3b6a,A5)
022FAC: 6704                     beq     $22fb2
022FAE: 80ED3B6A                 divu.w  ($3b6a,A5), D0
022FB2: 3D40001E                 move.w  D0, ($1e,A6)
022FB6: 4A2D3BCA                 tst.b   ($3bca,A5)
022FBA: 6722                     beq     $22fde
022FBC: 4A2E0036                 tst.b   ($36,A6)
022FC0: 661C                     bne     $22fde
022FC2: 4EBA0176                 jsr     ($176,PC) ; ($2313a)
022FC6: 4CAE00030016             movem.w ($16,A6), D0-D1
022FCC: 4EBAFC10                 jsr     (-$3f0,PC) ; ($22bde)
022FD0: 6A08                     bpl     $22fda
022FD2: 1D7C00480003             move.b  #$48, ($3,A6)
022FD8: 4E75                     rts
022FDA: 302E001E                 move.w  ($1e,A6), D0
022FDE: 7200                     moveq   #$0, D1
022FE0: 322E001C                 move.w  ($1c,A6), D1
022FE4: 4A6A0040                 tst.w   ($40,A2)
022FE8: 6704                     beq     $22fee
022FEA: 82EA0040                 divu.w  ($40,A2), D1
022FEE: 3D410020                 move.w  D1, ($20,A6)
022FF2: B041                     cmp.w   D1, D0
022FF4: 6D54                     blt     $2304a
022FF6: 4EB84F84                 jsr     $4f84.w
022FFA: 3D40001A                 move.w  D0, ($1a,A6)
022FFE: 0C4001A0                 cmpi.w  #$1a0, D0
023002: 6E04                     bgt     $23008
023004: 7200                     moveq   #$0, D1
023006: 6026                     bra     $2302e
023008: 04400220                 subi.w  #$220, D0
02300C: 0C4001F0                 cmpi.w  #$1f0, D0
023010: 6F04                     ble     $23016
023012: 7200                     moveq   #$0, D1
023014: 6018                     bra     $2302e
023016: 41F9000227DC             lea     $227dc.l, A0
02301C: 41E8000A                 lea     ($a,A0), A0
023020: 7201                     moveq   #$1, D1
023022: B050                     cmp.w   (A0), D0
023024: 6D08                     blt     $2302e
023026: 5241                     addq.w  #1, D1
023028: 41E80002                 lea     ($2,A0), A0
02302C: 60F4                     bra     $23022
02302E: 3D410024                 move.w  D1, ($24,A6)
023032: D26E0020                 add.w   ($20,A6), D1
023036: 302E001E                 move.w  ($1e,A6), D0
02303A: 9041                     sub.w   D1, D0
02303C: 6D0C                     blt     $2304a
02303E: 3D400022                 move.w  D0, ($22,A6)
023042: 1D7C00400003             move.b  #$40, ($3,A6)
023048: 4E75                     rts
02304A: 302E001E                 move.w  ($1e,A6), D0
02304E: 4EB84F84                 jsr     $4f84.w
023052: 3D40001A                 move.w  D0, ($1a,A6)
023056: 41F900022816             lea     $22816.l, A0
02305C: 41E8000A                 lea     ($a,A0), A0
023060: 7201                     moveq   #$1, D1
023062: 04400180                 subi.w  #$180, D0
023066: 6E04                     bgt     $2306c
023068: 7200                     moveq   #$0, D1
02306A: 6016                     bra     $23082
02306C: 0C4000EF                 cmpi.w  #$ef, D0
023070: 6F04                     ble     $23076
023072: 7200                     moveq   #$0, D1
023074: 600C                     bra     $23082
023076: B050                     cmp.w   (A0), D0
023078: 6D08                     blt     $23082
02307A: 5241                     addq.w  #1, D1
02307C: 41E80002                 lea     ($2,A0), A0
023080: 60F4                     bra     $23076
023082: 3D410024                 move.w  D1, ($24,A6)
023086: C2EA00FA                 mulu.w  ($fa,A2), D1
02308A: 302E001C                 move.w  ($1c,A6), D0
02308E: 9041                     sub.w   D1, D0
023090: 6B2C                     bmi     $230be
023092: 4A6A0040                 tst.w   ($40,A2)
023096: 670A                     beq     $230a2
023098: 02800000FFFF             andi.l  #$ffff, D0
02309E: 80EA0040                 divu.w  ($40,A2), D0
0230A2: 3D400020                 move.w  D0, ($20,A6)
0230A6: D06E0024                 add.w   ($24,A6), D0
0230AA: 322E001E                 move.w  ($1e,A6), D1
0230AE: 9240                     sub.w   D0, D1
0230B0: 6B3A                     bmi     $230ec
0230B2: 3D410022                 move.w  D1, ($22,A6)
0230B6: 1D7C00410003             move.b  #$41, ($3,A6)
0230BC: 4E75                     rts
0230BE: 426E0020                 clr.w   ($20,A6)
0230C2: 302E001E                 move.w  ($1e,A6), D0
0230C6: 906E0024                 sub.w   ($24,A6), D0
0230CA: 6B20                     bmi     $230ec
0230CC: 3D400022                 move.w  D0, ($22,A6)
0230D0: 7000                     moveq   #$0, D0
0230D2: 302E001C                 move.w  ($1c,A6), D0
0230D6: 4A6E0024                 tst.w   ($24,A6)
0230DA: 6704                     beq     $230e0
0230DC: 80EE0024                 divu.w  ($24,A6), D0
0230E0: 3D400026                 move.w  D0, ($26,A6)
0230E4: 1D7C00420003             move.b  #$42, ($3,A6)
0230EA: 4E75                     rts
0230EC: 7000                     moveq   #$0, D0
0230EE: 302E001C                 move.w  ($1c,A6), D0
0230F2: 4A6A00FA                 tst.w   ($fa,A2)
0230F6: 6704                     beq     $230fc
0230F8: 80EA00FA                 divu.w  ($fa,A2), D0
0230FC: 906E0024                 sub.w   ($24,A6), D0
023100: 6B1C                     bmi     $2311e
023102: 3D400020                 move.w  D0, ($20,A6)
023106: D06E0024                 add.w   ($24,A6), D0
02310A: 322E001E                 move.w  ($1e,A6), D1
02310E: 9240                     sub.w   D0, D1
023110: 6B0C                     bmi     $2311e
023112: 3D410022                 move.w  D1, ($22,A6)
023116: 1D7C00430003             move.b  #$43, ($3,A6)
02311C: 4E75                     rts
02311E: 426E0022                 clr.w   ($22,A6)
023122: 302E001E                 move.w  ($1e,A6), D0
023126: 0440001E                 subi.w  #$1e, D0
02312A: 6C02                     bge     $2312e
02312C: 7000                     moveq   #$0, D0
02312E: 3D400020                 move.w  D0, ($20,A6)
023132: 1D7C00440003             move.b  #$44, ($3,A6)
023138: 4E75                     rts

; Code interval begins at 0x023406
023406: 302D3B6C                 move.w  ($3b6c,A5), D0
02340A: 4A6D3B4E                 tst.w   ($3b4e,A5)
02340E: 6A02                     bpl     $23412
023410: 4440                     neg.w   D0
023412: 4A40                     tst.w   D0
023414: 6A02                     bpl     $23418
023416: 4E75                     rts
023418: 4A6D3B6C                 tst.w   ($3b6c,A5)
02341C: 6606                     bne     $23424
02341E: 7400                     moveq   #$0, D2
023420: 5342                     subq.w  #1, D2
023422: 4E75                     rts
023424: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
02342A: 3400                     move.w  D0, D2
02342C: D46D3B6C                 add.w   ($3b6c,A5), D2
023430: 6A02                     bpl     $23434
023432: 4442                     neg.w   D2
023434: 0C421C00                 cmpi.w  #$1c00, D2
023438: 620A                     bhi     $23444
02343A: D06D3B6C                 add.w   ($3b6c,A5), D0
02343E: D26D3B70                 add.w   ($3b70,A5), D1
023442: 60E6                     bra     $2342a
023444: 7400                     moveq   #$0, D2
023446: 4E75                     rts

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

; ROM DATA 0x004e66..0x004ea7 exclusive: Oudere hoeklookup voor keepergeometrie
; SHA256 14ab20fe63e7ed6bd58ccb261fe8a8d01eb47adb486b5b8b8a3191d688af042c
004E66: 00010102030304050506060708080909 dc.b $00, $01, $01, $02, $03, $03, $04, $05, $05, $06, $06, $07, $08, $08, $09, $09
004E76: 0A0B0B0C0C0D0E0E0F0F101011111212 dc.b $0A, $0B, $0B, $0C, $0C, $0D, $0E, $0E, $0F, $0F, $10, $10, $11, $11, $12, $12
004E86: 1313141415151616171718181919191A dc.b $13, $13, $14, $14, $15, $15, $16, $16, $17, $17, $18, $18, $19, $19, $19, $1A
004E96: 1A1B1B1B1C1C1D1D1D1E1E1E1F1F1F20 dc.b $1A, $1B, $1B, $1B, $1C, $1C, $1D, $1D, $1D, $1E, $1E, $1E, $1F, $1F, $1F, $20
004EA6: 20                               dc.b $20

; ROM DATA 0x0227dc..0x0227e6 exclusive: Eerste sprongrecordheader
; SHA256 80bc89cfcc00d285a5297d447bd7b0128b9705153e4fa717493cfcc3eaf771f7
0227DC: 000B00480000FFFA0000             dc.w $000B, $0048, $0000, $FFFA, $0000

; ROM DATA 0x0227e6..0x022816 exclusive: Eerste reeks van24 oorspronkelijke hoogtewoorden
; SHA256 b6a2d8c56ba5c49fe4d5f01990387b8e837b744d5b4132ba79029e572d2cc9c5
0227E6: 0045008400BD00F0011D014401650180 dc.w $0045, $0084, $00BD, $00F0, $011D, $0144, $0165, $0180
0227F6: 019501A401AD01B001B001AD01A40195 dc.w $0195, $01A4, $01AD, $01B0, $01B0, $01AD, $01A4, $0195
022806: 018001650144011D00F000BD00840045 dc.w $0180, $0165, $0144, $011D, $00F0, $00BD, $0084, $0045

; ROM DATA 0x022816..0x022820 exclusive: Tweede sprongrecordheader
; SHA256 388764e87b3f39e64d3005a4d4d2fa8c6208595cfe013f0c9aa395c780a3eec0
022816: 000E001FE000FFFDE000             dc.w $000E, $001F, $E000, $FFFD, $E000

; ROM DATA 0x022820..0x02285c exclusive: Tweede reeks van30 oorspronkelijke hoogtewoorden
; SHA256 43b2650a4e97836414ad7dab066dbdc3dd92a4b3a4fa0d5a2e84e46745bbc7be
022820: 001E003B0056006E0084009900AB00BB dc.w $001E, $003B, $0056, $006E, $0084, $0099, $00AB, $00BB
022830: 00C800D400DE00E500EA00EE00EF00EF dc.w $00C8, $00D4, $00DE, $00E5, $00EA, $00EE, $00EF, $00EF
022840: 00EE00EA00EA00DE00D400C800BB00AB dc.w $00EE, $00EA, $00EA, $00DE, $00D4, $00C8, $00BB, $00AB
022850: 00990084006E0056003B001E         dc.w $0099, $0084, $006E, $0056, $003B, $001E
