; powergoal_ai_animation_tick
; C: logic/recovered_ai_animation.c :: powergoal_ai_animation_tick
; Contract: reconstructed; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015634, 0x01563c, 0x0156f0, 0x032d26, 0x032ddc, 0x032e78
; Animation state and original sprite arguments after explicit projection boundaries; projection-cache bytes remain external.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x015634
015634: 47F90001561C             lea     $1561c.l, A3
01563A: 6006                     bra     $15642
01563C: 47F900015624             lea     $15624.l, A3
015642: 302DFC48                 move.w  (-$3b8,A5), D0
015646: 3A3B02E4                 move.w  (-$1c,PC,D0.w*2), D5
01564A: 4CAA000C0006             movem.w ($6,A2), D2-D3
015650: 4EBA1A8A                 jsr     ($1a8a,PC) ; ($170dc)
015654: 4EB90000DAD4             jsr     $dad4.l
01565A: 302DFC48                 move.w  (-$3b8,A5), D0
01565E: 30330200                 move.w  (A3,D0.w*2), D0
015662: 4A6A00B2                 tst.w   ($b2,A2)
015666: 662E                     bne     $15696
015668: 357C000C00B2             move.w  #$c, ($b2,A2)
01566E: 4A2A00AE                 tst.b   ($ae,A2)
015672: 6606                     bne     $1567a
015674: 50EA00AF                 st      ($af,A2)
015678: 600C                     bra     $15686
01567A: 082A000100AE             btst    #$1, ($ae,A2)
015680: 6704                     beq     $15686
015682: 51EA00AF                 sf      ($af,A2)
015686: 4A2A00AF                 tst.b   ($af,A2)
01568A: 6706                     beq     $15692
01568C: 522A00AE                 addq.b  #1, ($ae,A2)
015690: 6004                     bra     $15696
015692: 532A00AE                 subq.b  #1, ($ae,A2)
015696: 536A00B2                 subq.w  #1, ($b2,A2)
01569A: 7200                     moveq   #$0, D1
01569C: 122A00AE                 move.b  ($ae,A2), D1
0156A0: C3FC0008                 muls.w  #$8, D1
0156A4: D041                     add.w   D1, D0
0156A6: 3F00                     move.w  D0, -(A7)
0156A8: 302A0020                 move.w  ($20,A2), D0
0156AC: 4840                     swap    D0
0156AE: 302A005E                 move.w  ($5e,A2), D0
0156B2: 06000010                 addi.b  #$10, D0
0156B6: EA48                     lsr.w   #5, D0
0156B8: D05F                     add.w   (A7)+, D0
0156BA: 4EB831A0                 jsr     $31a0.w
0156BE: 3F3C0001                 move.w  #$1, -(A7)
0156C2: 4EB80974                 jsr     $974.w
0156C6: 544F                     addq.w  #2, A7
0156C8: 4E75                     rts

; Code interval begins at 0x0156f0
0156F0: 4A2A0001                 tst.b   ($1,A2)
0156F4: 6A0A                     bpl     $15700
0156F6: 4A6A00B0                 tst.w   ($b0,A2)
0156FA: 6704                     beq     $15700
0156FC: 536A00B0                 subq.w  #1, ($b0,A2)
015700: 4CAA000C0006             movem.w ($6,A2), D2-D3
015706: 7800                     moveq   #$0, D4
015708: 7C50                     moveq   #$50, D6
01570A: 4EB84580                 jsr     $4580.w
01570E: 3202                     move.w  D2, D1
015710: 064100E0                 addi.w  #$e0, D1
015714: 0C4101C0                 cmpi.w  #$1c0, D1
015718: 64000054                 bcc     $1576e
01571C: 3203                     move.w  D3, D1
01571E: 06410080                 addi.w  #$80, D1
015722: 0C410180                 cmpi.w  #$180, D1
015726: 6446                     bcc     $1576e
015728: 25400054                 move.l  D0, ($54,A2)
01572C: 3E2DFC48                 move.w  (-$3b8,A5), D7
015730: 670C                     beq     $1573e
015732: 0C8000020000             cmpi.l  #$20000, D0
015738: 6404                     bcc     $1573e
01573A: D080                     add.l   D0, D0
01573C: 7E03                     moveq   #$3, D7
01573E: 0C6A00130022             cmpi.w  #$13, ($22,A2)
015744: 6710                     beq     $15756
015746: 0C6A001E0022             cmpi.w  #$1e, ($22,A2)
01574C: 6708                     beq     $15756
01574E: 3A3B7320FF7A             move.w  (-$86,PC,D7.w*2), D5
015754: 6006                     bra     $1575c
015756: 3A3B7320FF7A             move.w  (-$86,PC,D7.w*2), D5
01575C: 4EB900017102             jsr     $17102.l
015762: 3F3C0001                 move.w  #$1, -(A7)
015766: 4EB80974                 jsr     $974.w
01576A: 544F                     addq.w  #2, A7
01576C: 4E75                     rts
01576E: 48AA001C004C             movem.w D2-D4, ($4c,A2)
015774: 3F3C0001                 move.w  #$1, -(A7)
015778: 4EB80974                 jsr     $974.w
01577C: 544F                     addq.w  #2, A7
01577E: 4E75                     rts

; Code interval begins at 0x0170dc
0170DC: 7C50                     moveq   #$50, D6
0170DE: 4EB84580                 jsr     $4580.w
0170E2: 3202                     move.w  D2, D1
0170E4: 064100E0                 addi.w  #$e0, D1
0170E8: 0C4101C0                 cmpi.w  #$1c0, D1
0170EC: 64000086                 bcc     $17174
0170F0: 3203                     move.w  D3, D1
0170F2: 06410080                 addi.w  #$80, D1
0170F6: 0C410180                 cmpi.w  #$180, D1
0170FA: 64000078                 bcc     $17174
0170FE: 25400054                 move.l  D0, ($54,A2)
017102: 4EB84730                 jsr     $4730.w
017106: 48AA001C004C             movem.w D2-D4, ($4c,A2)
01710C: 35480052                 move.w  A0, ($52,A2)
017110: 302A0020                 move.w  ($20,A2), D0
017114: 4840                     swap    D0
017116: 302A0088                 move.w  ($88,A2), D0
01711A: 0C40000A                 cmpi.w  #$a, D0
01711E: 6C04                     bge     $17124
017120: 303C000A                 move.w  #$a, D0
017124: E648                     lsr.w   #3, D0
017126: D06A0058                 add.w   ($58,A2), D0
01712A: B046                     cmp.w   D6, D0
01712C: 6502                     bcs     $17130
01712E: 4240                     clr.w   D0
017130: 35400058                 move.w  D0, ($58,A2)
017134: 02400078                 andi.w  #$78, D0
017138: 082A00060001             btst    #$6, ($1,A2)
01713E: 6720                     beq     $17160
017140: 7265                     moveq   #$65, D1
017142: 4A00                     tst.b   D0
017144: 6708                     beq     $1714e
017146: 0C000028                 cmpi.b  #$28, D0
01714A: 6614                     bne     $17160
01714C: 5241                     addq.w  #1, D1
01714E: B02D0842                 cmp.b   ($842,A5), D0
017152: 670C                     beq     $17160
017154: 1B400842                 move.b  D0, ($842,A5)
017158: 3F01                     move.w  D1, -(A7)
01715A: 4EB81886                 jsr     $1886.w
01715E: 548F                     addq.l  #2, A7
017160: 322A005E                 move.w  ($5e,A2), D1
017164: 06010010                 addi.b  #$10, D1
017168: EA49                     lsr.w   #5, D1
01716A: D041                     add.w   D1, D0
01716C: D045                     add.w   D5, D0
01716E: 4EF9000031A0             jmp     $31a0.l
017174: 48AA001C004C             movem.w D2-D4, ($4c,A2)
01717A: 4E75                     rts

; Code interval begins at 0x01796e
01796E: 4CAA000C0006             movem.w ($6,A2), D2-D3
017974: 3F00                     move.w  D0, -(A7)
017976: 4EB84580                 jsr     $4580.w
01797A: 3202                     move.w  D2, D1
01797C: 064100E0                 addi.w  #$e0, D1
017980: 0C4101C0                 cmpi.w  #$1c0, D1
017984: 6434                     bcc     $179ba
017986: 3203                     move.w  D3, D1
017988: 06410080                 addi.w  #$80, D1
01798C: 0C410180                 cmpi.w  #$180, D1
017990: 6428                     bcc     $179ba
017992: 25400054                 move.l  D0, ($54,A2)
017996: 4EB84730                 jsr     $4730.w
01799A: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179A0: 35480052                 move.w  A0, ($52,A2)
0179A4: 302A0020                 move.w  ($20,A2), D0
0179A8: 4840                     swap    D0
0179AA: 302A005E                 move.w  ($5e,A2), D0
0179AE: 06000010                 addi.b  #$10, D0
0179B2: EA48                     lsr.w   #5, D0
0179B4: D05F                     add.w   (A7)+, D0
0179B6: 4EF831A0                 jmp     $31a0.w
0179BA: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179C0: 548F                     addq.l  #2, A7
0179C2: 4E75                     rts

; Code interval begins at 0x032d26
032D26: 4EBA000E                 jsr     ($e,PC) ; ($32d36)
032D2A: 3F3C0001                 move.w  #$1, -(A7)
032D2E: 4EB80974                 jsr     $974.w
032D32: 544F                     addq.w  #2, A7
032D34: 4E75                     rts
032D36: 4CAA000C0006             movem.w ($6,A2), D2-D3
032D3C: 4EB84580                 jsr     $4580.w
032D40: 3202                     move.w  D2, D1
032D42: 064100E0                 addi.w  #$e0, D1
032D46: 0C4101C0                 cmpi.w  #$1c0, D1
032D4A: 647C                     bcc     $32dc8
032D4C: 3203                     move.w  D3, D1
032D4E: 06410080                 addi.w  #$80, D1
032D52: 0C410180                 cmpi.w  #$180, D1
032D56: 6470                     bcc     $32dc8
032D58: 25400054                 move.l  D0, ($54,A2)
032D5C: 7A00                     moveq   #$0, D5
032D5E: 0C8000020000             cmpi.l  #$20000, D0
032D64: 6404                     bcc     $32d6a
032D66: D080                     add.l   D0, D0
032D68: 7A03                     moveq   #$3, D5
032D6A: 4EB84730                 jsr     $4730.w
032D6E: 48AA001C004C             movem.w D2-D4, ($4c,A2)
032D74: 35480052                 move.w  A0, ($52,A2)
032D78: 302A0020                 move.w  ($20,A2), D0
032D7C: 4840                     swap    D0
032D7E: 302A0088                 move.w  ($88,A2), D0
032D82: 3200                     move.w  D0, D1
032D84: E649                     lsr.w   #3, D1
032D86: 9041                     sub.w   D1, D0
032D88: E249                     lsr.w   #1, D1
032D8A: 9041                     sub.w   D1, D0
032D8C: 0C40000A                 cmpi.w  #$a, D0
032D90: 6404                     bcc     $32d96
032D92: 303C000A                 move.w  #$a, D0
032D96: E648                     lsr.w   #3, D0
032D98: D06A0058                 add.w   ($58,A2), D0
032D9C: 0C400040                 cmpi.w  #$40, D0
032DA0: 6502                     bcs     $32da4
032DA2: 4240                     clr.w   D0
032DA4: 35400058                 move.w  D0, ($58,A2)
032DA8: 02400078                 andi.w  #$78, D0
032DAC: 322A005E                 move.w  ($5e,A2), D1
032DB0: 06010010                 addi.b  #$10, D1
032DB4: EA49                     lsr.w   #5, D1
032DB6: D041                     add.w   D1, D0
032DB8: DA6DFC48                 add.w   (-$3b8,A5), D5
032DBC: D07B53200012             add.w   ($12,PC,D5.w*2), D0
032DC2: 4EF9000031A0             jmp     $31a0.l
032DC8: 48AA001C004C             movem.w D2-D4, ($4c,A2)
032DCE: 4E75                     rts

; Code interval begins at 0x032ddc
032DDC: 4EBA000E                 jsr     ($e,PC) ; ($32dec)
032DE0: 3F3C0001                 move.w  #$1, -(A7)
032DE4: 4EB80974                 jsr     $974.w
032DE8: 544F                     addq.w  #2, A7
032DEA: 4E75                     rts
032DEC: 4CAA000C0006             movem.w ($6,A2), D2-D3
032DF2: 4EB84580                 jsr     $4580.w
032DF6: 3202                     move.w  D2, D1
032DF8: 064100E0                 addi.w  #$e0, D1
032DFC: 0C4101C0                 cmpi.w  #$1c0, D1
032E00: 6462                     bcc     $32e64
032E02: 3203                     move.w  D3, D1
032E04: 06410080                 addi.w  #$80, D1
032E08: 0C410180                 cmpi.w  #$180, D1
032E0C: 6456                     bcc     $32e64
032E0E: 25400054                 move.l  D0, ($54,A2)
032E12: 7A00                     moveq   #$0, D5
032E14: 4EB84730                 jsr     $4730.w
032E18: 48AA000C004C             movem.w D2-D3, ($4c,A2)
032E1E: 302A0020                 move.w  ($20,A2), D0
032E22: 4840                     swap    D0
032E24: 302A0088                 move.w  ($88,A2), D0
032E28: E448                     lsr.w   #2, D0
032E2A: 0C400001                 cmpi.w  #$1, D0
032E2E: 6404                     bcc     $32e34
032E30: 303C0001                 move.w  #$1, D0
032E34: D06A0058                 add.w   ($58,A2), D0
032E38: 0C400050                 cmpi.w  #$50, D0
032E3C: 6502                     bcs     $32e40
032E3E: 4240                     clr.w   D0
032E40: 35400058                 move.w  D0, ($58,A2)
032E44: 02400078                 andi.w  #$78, D0
032E48: 322A005E                 move.w  ($5e,A2), D1
032E4C: 06010010                 addi.b  #$10, D1
032E50: EA49                     lsr.w   #5, D1
032E52: D041                     add.w   D1, D0
032E54: DA6DFC48                 add.w   (-$3b8,A5), D5
032E58: D07B53200012             add.w   ($12,PC,D5.w*2), D0
032E5E: 4EF9000031A0             jmp     $31a0.l
032E64: 48AA000C004C             movem.w D2-D3, ($4c,A2)
032E6A: 4E75                     rts

; Code interval begins at 0x032e78
032E78: 302DFC48                 move.w  (-$3b8,A5), D0
032E7C: 303B03200016             move.w  ($16,PC,D0.w*2), D0
032E82: 4EB90001796E             jsr     $1796e.l
032E88: 3F3C0001                 move.w  #$1, -(A7)
032E8C: 4EB80974                 jsr     $974.w
032E90: 544F                     addq.w  #2, A7
032E92: 4E75                     rts

; ROM DATA 0x01561c..0x015624 exclusive: first contact overlay bases
; SHA256 61b63017415bcaa9d28bcf548440f6de0ef2c0c17dfa9d1e6f0c0367185e261e
01561C: 07BC0FEA0FEA16AC                 dc.w $07BC, $0FEA, $0FEA, $16AC

; ROM DATA 0x015624..0x01562c exclusive: second contact overlay bases
; SHA256 6f34176dddd830aedaf22fa4c8922ccbfa2682162364dd6e66963b31f9d422ce
015624: 07A40FD20FD21694                 dc.w $07A4, $0FD2, $0FD2, $1694

; ROM DATA 0x01562c..0x015634 exclusive: contact body bases
; SHA256 1d1c20da3fc072b303be80f73cf7d27ef2d8e4cf83354aad8ac36966d7d7de84
01562C: 0C4A0F02157C1AF4                 dc.w $0C4A, $0F02, $157C, $1AF4

; ROM DATA 0x0156ca..0x0156da exclusive: ordinary and special body bases
; SHA256 b13ac56b2ae36ef570b092be967bd2dd35f84ab4c5a2fb55d7255b6d8a81f4d9
0156CA: 0ABE0DF2138119801DAD1EA921242252 dc.w $0ABE, $0DF2, $1381, $1980, $1DAD, $1EA9, $2124, $2252

; ROM DATA 0x032dd0..0x032ddc exclusive: condition-walk bases with enlargement branch
; SHA256 e88509e82f0a6aa94ca247b77dc1194e3f3d04eed4dbd10cea59b4084290f2c2
032DD0: 15DC15DC15DC1B441B441B44         dc.w $15DC, $15DC, $15DC, $1B44, $1B44, $1B44

; ROM DATA 0x032e6c..0x032e78 exclusive: slow-walk bases
; SHA256 aa264b5c440f62238e30013919c27fce46f876e9444aecaa6718ee9d39c066d8
032E6C: 0BFA0EB2152C1AA41AA41AA4         dc.w $0BFA, $0EB2, $152C, $1AA4, $1AA4, $1AA4

; ROM DATA 0x032e94..0x032e9a exclusive: formation-pose bases
; SHA256 5b4bb670df89a85a94ce016ded2c6ea669471537e44544675874614158a8c7b9
032E94: 09420CEA11AA                     dc.w $0942, $0CEA, $11AA
