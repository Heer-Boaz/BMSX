; Complete original result panels, goal/foul details and actual result clear
; C: logic/recovered_goal_result.c :: powergoal_goal_result_resume
; Contract: coroutine; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x009dda, 0x009ef6, 0x04324c, 0x04326c
; Original18-byte A6 context, liveA2/A3/A4 andD7 retained.26 panel entry intervals, genuine callback2c, unbounded real hold on its callback,26 exit intervals,9f6c result clear and JMPb18.2c uses action9 or1 data; other actions callback2b and exit. Palette-copy wrappers are specialized to actual source3c40/group8 and defaultsource45f52/group5; generic queue execution remains external. All b8a carry results are ignored exactly as in ROM. The scorer alone clears4123c2.b before the text task exits.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001f98
001F98: 3F07                     move.w  D7, -(A7)
001F9A: 4247                     clr.w   D7
001F9C: 5340                     subq.w  #1, D0
001F9E: 5341                     subq.w  #1, D1
001FA0: 2F08                     move.l  A0, -(A7)
001FA2: 3F00                     move.w  D0, -(A7)
001FA4: 3107                     move.w  D7, -(A0)
001FA6: 51C8FFFC                 dbra    D0, $1fa4
001FAA: 301F                     move.w  (A7)+, D0
001FAC: 205F                     movea.l (A7)+, A0
001FAE: 41E8FF80                 lea     (-$80,A0), A0
001FB2: 51C9FFEC                 dbra    D1, $1fa0
001FB6: 3E1F                     move.w  (A7)+, D7
001FB8: 4E75                     rts

; Code interval begins at 0x0037b8
0037B8: 3F00                     move.w  D0, -(A7)
0037BA: 024001FF                 andi.w  #$1ff, D0
0037BE: 024101FF                 andi.w  #$1ff, D1
0037C2: 48A7C000                 movem.w D0-D1, -(A7)
0037C6: 4EBA0122                 jsr     ($122,PC) ; ($38ea)
0037CA: 4C9F0003                 movem.w (A7)+, D0-D1
0037CE: EB48                     lsl.w   #5, D0
0037D0: 41F001B000045EB2         lea     ($45eb2,D0.w), A0
0037D8: 0C402000                 cmpi.w  #$2000, D0
0037DC: 6508                     bcs     $37e6

; Code interval begins at 0x0037e6
0037E6: D040                     add.w   D0, D0
0037E8: 43F001B000440000         lea     ($440000,D0.w), A1
0037F0: E949                     lsl.w   #4, D1
0037F2: 0641000F                 addi.w  #$f, D1
0037F6: 3001                     move.w  D1, D0
0037F8: 4EB8363E                 jsr     $363e.w
0037FC: 670C                     beq     $380a
0037FE: 3F3C0001                 move.w  #$1, -(A7)
003802: 4EB80974                 jsr     $974.w
003806: 544F                     addq.w  #2, A7
003808: 60EE                     bra     $37f8
00380A: 4A5F                     tst.w   (A7)+
00380C: 6A0E                     bpl     $381c
00380E: 3F3C0001                 move.w  #$1, -(A7)
003812: 4EB80974                 jsr     $974.w
003816: 544F                     addq.w  #2, A7
003818: 4A10                     tst.b   (A0)
00381A: 6EF2                     bgt     $380e
00381C: 4E75                     rts
00381E: 3F00                     move.w  D0, -(A7)
003820: 024001FF                 andi.w  #$1ff, D0
003824: 024101FF                 andi.w  #$1ff, D1
003828: 48E7C080                 movem.l D0-D1/A0, -(A7)
00382C: 4EBA00AE                 jsr     ($ae,PC) ; ($38dc)
003830: 4CDF0103                 movem.l (A7)+, D0-D1/A0
003834: ED48                     lsl.w   #6, D0
003836: 60B0                     bra     $37e8

; Code interval begins at 0x009dda
009DDA: 4FEFFFEE                 lea     (-$12,A7), A7
009DDE: 4DD7                     lea     (A7), A6
009DE0: 45F90062A260             lea     $62a260.l, A2
009DE6: D4ED810C                 adda.w  (-$7ef4,A5), A2
009DEA: 2CBC00611448             move.l  #$611448, (A6)
009DF0: 2D7C006104140004         move.l  #$610414, ($4,A6)
009DF8: 343C15F0                 move.w  #$15f0, D2
009DFC: 363CEA10                 move.w  #$ea10, D3
009E00: 7010                     moveq   #$10, D0
009E02: 323C01A0                 move.w  #$1a0, D1
009E06: 4A6D810A                 tst.w   (-$7ef6,A5)
009E0A: 6606                     bne     $9e12
009E0C: 4440                     neg.w   D0
009E0E: 4441                     neg.w   D1
009E10: C543                     exg     D2, D3
009E12: 3D40000E                 move.w  D0, ($e,A6)
009E16: 3D41000C                 move.w  D1, ($c,A6)
009E1A: 3D420008                 move.w  D2, ($8,A6)
009E1E: 3D43000A                 move.w  D3, ($a,A6)
009E22: 426D8124                 clr.w   (-$7edc,A5)
009E26: 426D811C                 clr.w   (-$7ee4,A5)
009E2A: 426D8134                 clr.w   (-$7ecc,A5)
009E2E: 426D812C                 clr.w   (-$7ed4,A5)
009E32: 4EBA018C                 jsr     ($18c,PC) ; ($9fc0)
009E36: 3F3C0001                 move.w  #$1, -(A7)
009E3A: 4EB80974                 jsr     $974.w
009E3E: 544F                     addq.w  #2, A7
009E40: 7000                     moveq   #$0, D0
009E42: 102D06C4                 move.b  ($6c4,A5), D0
009E46: 5340                     subq.w  #1, D0
009E48: 6B000104                 bmi     $9f4e
009E4C: 267B0520FF74             movea.l (-$8c,PC,D0.w*4), A3
009E52: 102D06C5                 move.b  ($6c5,A5), D0
009E56: 5340                     subq.w  #1, D0
009E58: 6B0000F4                 bmi     $9f4e
009E5C: 287B0520FF64             movea.l (-$9c,PC,D0.w*4), A4
009E62: 3D7C001A0010             move.w  #$1a, ($10,A6)
009E68: 7E00                     moveq   #$0, D7
009E6A: 302E000C                 move.w  ($c,A6), D0
009E6E: 9440                     sub.w   D0, D2
009E70: D640                     add.w   D0, D3
009E72: 3D420008                 move.w  D2, ($8,A6)
009E76: 3D43000A                 move.w  D3, ($a,A6)
009E7A: 906E000E                 sub.w   ($e,A6), D0
009E7E: 536E0010                 subq.w  #1, ($10,A6)
009E82: 6C58                     bge     $9edc
009E84: 7000                     moveq   #$0, D0
009E86: 7400                     moveq   #$0, D2
009E88: 7600                     moveq   #$0, D3
009E8A: 3D40000C                 move.w  D0, ($c,A6)
009E8E: 3D420008                 move.w  D2, ($8,A6)
009E92: 3D43000A                 move.w  D3, ($a,A6)
009E96: 4EBA0128                 jsr     ($128,PC) ; ($9fc0)
009E9A: 206E0004                 movea.l ($4,A6), A0
009E9E: 41E80184                 lea     ($184,A0), A0
009EA2: 2D7C006114140004         move.l  #$611414, ($4,A6)
009EAA: 303C1000                 move.w  #$1000, D0
009EAE: 7406                     moveq   #$6, D2
009EB0: 7607                     moveq   #$7, D3
009EB2: 4EB8375E                 jsr     $375e.w
009EB6: 487900009EF6             pea     $9ef6.l
009EBC: 4EB80B7E                 jsr     $b7e.w
009EC0: 584F                     addq.w  #4, A7
009EC2: 3F3C002C                 move.w  #$2c, -(A7)
009EC6: 4EB80B8A                 jsr     $b8a.w
009ECA: 544F                     addq.w  #2, A7
009ECC: 4EBA00A6                 jsr     ($a6,PC) ; ($9f74)
009ED0: 3F3C0001                 move.w  #$1, -(A7)
009ED4: 4EB80974                 jsr     $974.w
009ED8: 544F                     addq.w  #2, A7
009EDA: 60F0                     bra     $9ecc
009EDC: 3D40000C                 move.w  D0, ($c,A6)
009EE0: 4EBA00DE                 jsr     ($de,PC) ; ($9fc0)
009EE4: 4EBA008E                 jsr     ($8e,PC) ; ($9f74)
009EE8: 3F3C0001                 move.w  #$1, -(A7)
009EEC: 4EB80974                 jsr     $974.w
009EF0: 544F                     addq.w  #2, A7
009EF2: 6000FF76                 bra     $9e6a
009EF6: 206E0004                 movea.l ($4,A6), A0
009EFA: 41E80184                 lea     ($184,A0), A0
009EFE: 2D7C006104140004         move.l  #$610414, ($4,A6)
009F06: 303CF000                 move.w  #$f000, D0
009F0A: 7406                     moveq   #$6, D2
009F0C: 7607                     moveq   #$7, D3
009F0E: 4EB8375E                 jsr     $375e.w
009F12: 3D7C001A0010             move.w  #$1a, ($10,A6)
009F18: 7400                     moveq   #$0, D2
009F1A: 7600                     moveq   #$0, D3
009F1C: 302E000C                 move.w  ($c,A6), D0
009F20: D06E000E                 add.w   ($e,A6), D0
009F24: 536E0010                 subq.w  #1, ($10,A6)
009F28: 6D24                     blt     $9f4e
009F2A: D440                     add.w   D0, D2
009F2C: 9640                     sub.w   D0, D3
009F2E: 3D420008                 move.w  D2, ($8,A6)
009F32: 3D43000A                 move.w  D3, ($a,A6)
009F36: 3D40000C                 move.w  D0, ($c,A6)
009F3A: 4EBA0084                 jsr     ($84,PC) ; ($9fc0)
009F3E: 4EBA0034                 jsr     ($34,PC) ; ($9f74)
009F42: 3F3C0001                 move.w  #$1, -(A7)
009F46: 4EB80974                 jsr     $974.w
009F4A: 544F                     addq.w  #2, A7
009F4C: 60CE                     bra     $9f1c
009F4E: 2056                     movea.l (A6), A0
009F50: 41E80184                 lea     ($184,A0), A0
009F54: 7406                     moveq   #$6, D2
009F56: 7607                     moveq   #$7, D3
009F58: 4EB83744                 jsr     $3744.w
009F5C: 206E0004                 movea.l ($4,A6), A0
009F60: 41E80184                 lea     ($184,A0), A0
009F64: 7406                     moveq   #$6, D2
009F66: 7607                     moveq   #$7, D3
009F68: 4EB83744                 jsr     $3744.w
009F6C: 426D06C4                 clr.w   ($6c4,A5)
009F70: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x04324c
04324C: 48790004326C             pea     $4326c.l
043252: 4EB80B7E                 jsr     $b7e.w
043256: 584F                     addq.w  #4, A7
043258: 245F                     movea.l (A7)+, A2
04325A: 3B7CFFFF23C2             move.w  #$ffff, ($23c2,A5)
043260: 3F3C0001                 move.w  #$1, -(A7)
043264: 4EB80974                 jsr     $974.w
043268: 544F                     addq.w  #2, A7
04326A: 60F4                     bra     $43260
04326C: 4FEFFFEE                 lea     (-$12,A7), A7
043270: 4DD7                     lea     (A7), A6
043272: 0C6A0009003E             cmpi.w  #$9, ($3e,A2)
043278: 6652                     bne     $432cc
04327A: 2CBC006104AC             move.l  #$6104ac, (A6)
043280: 3B7C00088124             move.w  #$8, (-$7edc,A5)
043286: 41ED811C                 lea     (-$7ee4,A5), A0
04328A: 2D480004                 move.l  A0, ($4,A6)
04328E: 3C3C0012                 move.w  #$12, D6
043292: 3D460008                 move.w  D6, ($8,A6)
043296: 3D46000A                 move.w  D6, ($a,A6)
04329A: 3D7C0001000C             move.w  #$1, ($c,A6)
0432A0: 3D46000E                 move.w  D6, ($e,A6)
0432A4: 3D7C00AB0010             move.w  #$ab, ($10,A6)
0432AA: 49FAFF94                 lea     (-$6c,PC) ; ($43240), A4
0432AE: 41ED06C4                 lea     ($6c4,A5), A0
0432B2: 08120000                 btst    #$0, (A2)
0432B6: 6702                     beq     $432ba
0432B8: 5248                     addq.w  #1, A0
0432BA: 1010                     move.b  (A0), D0
0432BC: 4880                     ext.w   D0
0432BE: E208                     lsr.b   #1, D0
0432C0: 267B0520FF6A             movea.l (-$96,PC,D0.w*4), A3
0432C6: 3E2A002C                 move.w  ($2c,A2), D7
0432CA: 6072                     bra     $4333e
0432CC: 0C6A0001003E             cmpi.w  #$1, ($3e,A2)
0432D2: 6654                     bne     $43328
0432D4: 41F9006104BC             lea     $6104bc.l, A0
0432DA: 43ED8124                 lea     (-$7edc,A5), A1
0432DE: 32BC0008                 move.w  #$8, (A1)
0432E2: 426D811C                 clr.w   (-$7ee4,A5)
0432E6: 2D490004                 move.l  A1, ($4,A6)
0432EA: 303C000F                 move.w  #$f, D0
0432EE: 3D400008                 move.w  D0, ($8,A6)
0432F2: 3D40000A                 move.w  D0, ($a,A6)
0432F6: 72FF                     moveq   #-$1, D1
0432F8: 343CFFF1                 move.w  #$fff1, D2
0432FC: 363CFF88                 move.w  #$ff88, D3
043300: 08120000                 btst    #$0, (A2)
043304: 670A                     beq     $43310
043306: 41E8FFE0                 lea     (-$20,A0), A0
04330A: 4441                     neg.w   D1
04330C: 4442                     neg.w   D2
04330E: 4443                     neg.w   D3
043310: 2C88                     move.l  A0, (A6)
043312: 5043                     addq.w  #8, D3
043314: 48AE000E000C             movem.w D1-D3, ($c,A6)
04331A: 49FAFF2A                 lea     (-$d6,PC) ; ($43246), A4
04331E: 267AFF18                 movea.l (-$e8,PC) ; ($43238), A3
043322: 3E2A0030                 move.w  ($30,A2), D7
043326: 6016                     bra     $4333e
043328: 3F3C002B                 move.w  #$2b, -(A7)
04332C: 4EB80B8A                 jsr     $b8a.w
043330: 544F                     addq.w  #2, A7
043332: 426D8124                 clr.w   (-$7edc,A5)
043336: 426D811C                 clr.w   (-$7ee4,A5)
04333A: 4EF80B18                 jmp     $b18.w
04333E: 4847                     swap    D7
043340: 4247                     clr.w   D7
043342: 43F90062A000             lea     $62a000.l, A1
043348: D2ED810C                 adda.w  (-$7ef4,A5), A1
04334C: 7000                     moveq   #$0, D0
04334E: 726F                     moveq   #$6f, D1
043350: 4EB835F0                 jsr     $35f0.w
043354: 41F83C40                 lea     $3c40.w, A0
043358: 303C8008                 move.w  #$8008, D0
04335C: 7202                     moveq   #$2, D1
04335E: 4EB8381E                 jsr     $381e.w
043362: 7008                     moveq   #$8, D0
043364: 7202                     moveq   #$2, D1
043366: 4EB838EA                 jsr     $38ea.w
04336A: 41F9006102B0             lea     $6102b0.l, A0
043370: 303201610066             move.w  ([$66,A2]), D0
043376: 3400                     move.w  D0, D2
043378: 0C400019                 cmpi.w  #$19, D0
04337C: 660A                     bne     $43388
04337E: 0CAD4D41580021C7         cmpi.l  #$4d415800, ($21c7,A5)
043386: 660E                     bne     $43396
043388: 0C32000101620066005E     cmpi.b  #$1, ([$66,A2],$5e)
043392: 6D04                     blt     $43398
043394: 702B                     moveq   #$2b, D0
043396: 5848                     addq.w  #4, A0
043398: 323CC408                 move.w  #$c408, D1
04339C: 4EBAFDCA                 jsr     (-$236,PC) ; ($43168)
0433A0: 3002                     move.w  D2, D0
0433A2: 0C400019                 cmpi.w  #$19, D0
0433A6: 6610                     bne     $433b8
0433A8: 0CAD4D41580021C7         cmpi.l  #$4d415800, ($21c7,A5)
0433B0: 6706                     beq     $433b8
0433B2: 43ED21C7                 lea     ($21c7,A5), A1
0433B6: 6016                     bra     $433ce
0433B8: 0C32000101620066005E     cmpi.b  #$1, ([$66,A2],$5e)
0433C2: 6D36                     blt     $433fa
0433C4: 43ED21BC                 lea     ($21bc,A5), A1
0433C8: 6604                     bne     $433ce
0433CA: 43FA0024                 lea     ($24,PC) ; ($433f0), A1
0433CE: 41F90061C5AE             lea     $61c5ae.l, A0
0433D4: 3C3C9400                 move.w  #$9400, D6
0433D8: 4EB8269C                 jsr     $269c.w
0433DC: 41F90061C52E             lea     $61c52e.l, A0
0433E2: 1C3C004E                 move.b  #$4e, D6
0433E6: 3106                     move.w  D6, -(A0)
0433E8: 1C3C004F                 move.b  #$4f, D6
0433EC: 3106                     move.w  D6, -(A0)
0433EE: 6018                     bra     $43408

; Code interval begins at 0x0433fa
0433FA: 41F90061C52A             lea     $61c52a.l, A0
043400: 3C3C9400                 move.w  #$9400, D6
043404: 4EBAE492                 jsr     (-$1b6e,PC) ; ($41898)
043408: 302A0026                 move.w  ($26,A2), D0
04340C: 1C3C003A                 move.b  #$3a, D6
043410: 3106                     move.w  D6, -(A0)
043412: 4EBA00AA                 jsr     ($aa,PC) ; ($434be)
043416: 41F90061C428             lea     $61c428.l, A0
04341C: 4EBAE5C8                 jsr     (-$1a38,PC) ; ($419e6)
043420: 41F90061C32E             lea     $61c32e.l, A0
043426: 43D4                     lea     (A4), A1
043428: 4EB8269C                 jsr     $269c.w
04342C: 2007                     move.l  D7, D0
04342E: 4840                     swap    D0
043430: 4EBA008C                 jsr     ($8c,PC) ; ($434be)
043434: 41FAFD48                 lea     (-$2b8,PC) ; ($4317e), A0
043438: 303C0408                 move.w  #$408, D0
04343C: 223C00040010             move.l  #$40010, D1
043442: 4EB838F8                 jsr     $38f8.w
043446: 7008                     moveq   #$8, D0
043448: 7202                     moveq   #$2, D1
04344A: 4EB838EA                 jsr     $38ea.w
04344E: 3F3C0001                 move.w  #$1, -(A7)
043452: 4EB80974                 jsr     $974.w
043456: 544F                     addq.w  #2, A7
043458: 4A2D23C2                 tst.b   ($23c2,A5)
04345C: 66F0                     bne     $4344e
04345E: 41F9006102B4             lea     $6102b4.l, A0
043464: 4290                     clr.l   (A0)
043466: 42A0                     clr.l   -(A0)
043468: 42A0                     clr.l   -(A0)
04346A: 41F90061C5BA             lea     $61c5ba.l, A0
043470: 7012                     moveq   #$12, D0
043472: 7206                     moveq   #$6, D1
043474: 4EB81F98                 jsr     $1f98.w
043478: 426D8124                 clr.w   (-$7edc,A5)
04347C: 426D811C                 clr.w   (-$7ee4,A5)
043480: 303C8005                 move.w  #$8005, D0
043484: 7202                     moveq   #$2, D1
043486: 4EB837B8                 jsr     $37b8.w
04348A: 3F3C0001                 move.w  #$1, -(A7)
04348E: 4EB80974                 jsr     $974.w
043492: 544F                     addq.w  #2, A7
043494: 3F3C002B                 move.w  #$2b, -(A7)
043498: 4EB80B8A                 jsr     $b8a.w
04349C: 544F                     addq.w  #2, A7
04349E: 426D23C2                 clr.w   ($23c2,A5)
0434A2: 4EF80B18                 jmp     $b18.w

; ROM DATA 0x009dc2..0x009dda exclusive: Six pointers to original panel sequences
; SHA256 005102e70874eb29ef97e609742b7ba985e68965949fdea82bd17d875ca6813e
009DC2: 00009D6600009D6C00009D7E00009D90 dc.l $00009D66, $00009D6C, $00009D7E, $00009D90
009DD2: 00009DA200009DB4                 dc.l $00009DA2, $00009DB4

; ROM DATA 0x04322c..0x043240 exclusive: Five detail sequence pointers, retained even though434a6 is not called in this actual path
; SHA256 64b7eb049332f9d2ccd124104c79c7dbdee11009fb56531fef7f63e0ed2ac1e4
04322C: 000431DE000431E4000431F600043208 dc.l $000431DE, $000431E4, $000431F6, $00043208
04323C: 0004321A                         dc.l $0004321A

; ROM DATA 0x043240..0x04324c exclusive: Original GOAL: and FOUL: text bytes
; SHA256 dec91d70f9019ea387ceb026cdae3b5228556c6ae7b8cd6ddfefc3ffae9314e9
043240: 474F414C3A00464F554C3A00         dc.b $47, $4F, $41, $4C, $3A, $00, $46, $4F, $55, $4C, $3A, $00

; ROM DATA 0x0433f0..0x0433fa exclusive: Original PERSONAL text bytes
; SHA256 7c76d4cf6bbaa10f3c39fbf026ba28f34d186f785e5096748da42cf50d1b0da0
0433F0: 504552534F4E414C00FF             dc.b $50, $45, $52, $53, $4F, $4E, $41, $4C, $00, $FF
