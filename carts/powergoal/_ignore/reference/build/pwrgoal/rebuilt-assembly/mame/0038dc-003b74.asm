0038DC: 41F5 0120 F548      lea     (-$ab8,A5,D0.w), A0
0038E2: 50D8                st      (A0)+
0038E4: 51C9 FFFC           dbra    D1, $38e2
0038E8: 4E75                rts
0038EA: 41F5 0120 F548      lea     (-$ab8,A5,D0.w), A0
0038F0: 51D8                sf      (A0)+
0038F2: 51C9 FFFC           dbra    D1, $38f0
0038F6: 4E75                rts
0038F8: 3F00                move.w  D0, -(A7)
0038FA: 48E7 4080           movem.l D1/A0, -(A7)
0038FE: 3200                move.w  D0, D1
003900: 0240 01FF           andi.w  #$1ff, D0
003904: E9C1 1542           bfextu  D1 {21:2}, D1; (2+)
003908: 4EBA FFD2           jsr     (-$2e,PC) ; ($38dc)
00390C: 4CDF 0102           movem.l (A7)+, D1/A0
003910: 3017                move.w  (A7), D0
003912: 43ED F73E           lea     (-$8c2,A5), A1
003916: 7008                moveq   #$8, D0
003918: 43E9 000A           lea     ($a,A1), A1
00391C: 4A91                tst.l   (A1)
00391E: 57C8 FFF8           dbeq    D0, $3918
003922: 661E                bne     $3942
003924: 2281                move.l  D1, (A1)
003926: 301F                move.w  (A7)+, D0
003928: 3340 0004           move.w  D0, ($4,A1)
00392C: 2348 0006           move.l  A0, ($6,A1)
003930: 526D F546           addq.w  #1, (-$aba,A5)
003934: 2F09                move.l  A1, -(A7)
003936: 3F3C 0003           move.w  #$3, -(A7)
00393A: 4EB8 0A8A           jsr     $a8a.w
00393E: 5C4F                addq.w  #6, A7
003940: 4E75                rts
003942: 7000                moveq   #$0, D0
003944: 5340                subq.w  #1, D0
003946: 4C9F 0001           movem.w (A7)+, D0
00394A: 4E75                rts
00394C: 205F                movea.l (A7)+, A0
00394E: 4E56 FE74           link    A6, #-$18c
003952: E9E8 3103 0004      bfextu  ($4,A0) {4:3}, D3; (2+)
003958: E94B                lsl.w   #4, D3
00395A: 0643 000F           addi.w  #$f, D3
00395E: 3D43 FFFE           move.w  D3, (-$2,A6)
003962: 3028 0004           move.w  ($4,A0), D0
003966: 0240 01FF           andi.w  #$1ff, D0
00396A: ED48                lsl.w   #6, D0
00396C: 43F0 01B0 0044 0000 lea     ($440000,D0.w), A1
003974: 2D49 FFF6           move.l  A1, (-$a,A6)
003978: 2D50 FFFA           move.l  (A0), (-$6,A6)
00397C: 4A2E FFFA           tst.b   (-$6,A6)
003980: 6604                bne     $3986
003982: 50EE FFFA           st      (-$6,A6)
003986: 4A2E FFFB           tst.b   (-$5,A6)
00398A: 6606                bne     $3992
00398C: 1D7C 0001 FFFB      move.b  #$1, (-$5,A6)
003992: 0828 0006 0004      btst    #$6, ($4,A0)
003998: 6614                bne     $39ae
00399A: 49EE FE74           lea     (-$18c,A6), A4
00399E: 4A28 0004           tst.b   ($4,A0)
0039A2: 6B18                bmi     $39bc
0039A4: 2668 0006           movea.l ($6,A0), A3
0039A8: 4EB8 3518           jsr     $3518.w
0039AC: 6028                bra     $39d6
0039AE: 43EE FE74           lea     (-$18c,A6), A1
0039B2: 7030                moveq   #$30, D0
0039B4: 4299                clr.l   (A1)+
0039B6: 51C8 FFFC           dbra    D0, $39b4
0039BA: 601A                bra     $39d6
0039BC: 2268 0006           movea.l ($6,A0), A1
0039C0: E9E8 2103 0004      bfextu  ($4,A0) {4:3}, D2; (2+)
0039C6: 2649                movea.l A1, A3
0039C8: D6D3                adda.w  (A3), A3
0039CA: 760F                moveq   #$f, D3
0039CC: 4EB8 3518           jsr     $3518.w
0039D0: 5489                addq.l  #2, A1
0039D2: 51CA FFF2           dbra    D2, $39c6
0039D6: 2F08                move.l  A0, -(A7)
0039D8: 206E FFF6           movea.l (-$a,A6), A0
0039DC: 43EE FF34           lea     (-$cc,A6), A1
0039E0: 302E FFFE           move.w  (-$2,A6), D0
0039E4: 4EB8 364C           jsr     $364c.w
0039E8: 670C                beq     $39f6
0039EA: 3F3C 0001           move.w  #$1, -(A7)
0039EE: 4EB8 0974           jsr     $974.w
0039F2: 544F                addq.w  #2, A7
0039F4: 60E2                bra     $39d8
0039F6: 205F                movea.l (A7)+, A0
0039F8: 3F3C 0001           move.w  #$1, -(A7)
0039FC: 4EB8 0974           jsr     $974.w
003A00: 544F                addq.w  #2, A7
003A02: 4290                clr.l   (A0)
003A04: 3D6E FFFC FFF4      move.w  (-$4,A6), (-$c,A6)
003A0A: 3E2E FFFE           move.w  (-$2,A6), D7
003A0E: DE47                add.w   D7, D7
003A10: DE6E FFFE           add.w   (-$2,A6), D7
003A14: 5447                addq.w  #2, D7
003A16: 1C2E FFFB           move.b  (-$5,A6), D6
003A1A: 51C5                sf      D5
003A1C: 41EE FE74           lea     (-$18c,A6), A0
003A20: 43EE FF34           lea     (-$cc,A6), A1
003A24: 3007                move.w  D7, D0
003A26: 1219                move.b  (A1)+, D1
003A28: 9218                sub.b   (A0)+, D1
003A2A: 6716                beq     $3a42
003A2C: 6504                bcs     $3a32
003A2E: 9206                sub.b   D6, D1
003A30: 6002                bra     $3a34
003A32: D206                add.b   D6, D1
003A34: 6402                bcc     $3a38
003A36: 7200                moveq   #$0, D1
003A38: D228 FFFF           add.b   (-$1,A0), D1
003A3C: 1341 FFFF           move.b  D1, (-$1,A1)
003A40: 50C5                st      D5
003A42: 51C8 FFE2           dbra    D0, $3a26
003A46: 41EE FF34           lea     (-$cc,A6), A0
003A4A: 226E FFF6           movea.l (-$a,A6), A1
003A4E: 302E FFFE           move.w  (-$2,A6), D0
003A52: 4EB8 3644           jsr     $3644.w
003A56: 6718                beq     $3a70
003A58: 4A6E FFF4           tst.w   (-$c,A6)
003A5C: 6F06                ble     $3a64
003A5E: 046E 0010 FFF4      subi.w  #$10, (-$c,A6)
003A64: 3F3C 0001           move.w  #$1, -(A7)
003A68: 4EB8 0974           jsr     $974.w
003A6C: 544F                addq.w  #2, A7
003A6E: 60E2                bra     $3a52
003A70: 3F3C 0001           move.w  #$1, -(A7)
003A74: 4EB8 0974           jsr     $974.w
003A78: 544F                addq.w  #2, A7
003A7A: 4A6E FFF4           tst.w   (-$c,A6)
003A7E: 6F06                ble     $3a86
003A80: 046E 0010 FFF4      subi.w  #$10, (-$c,A6)
003A86: 4A10                tst.b   (A0)
003A88: 6EE6                bgt     $3a70
003A8A: 4A05                tst.b   D5
003A8C: 672A                beq     $3ab8
003A8E: 532E FFFA           subq.b  #1, (-$6,A6)
003A92: 6724                beq     $3ab8
003A94: 4A6E FFF4           tst.w   (-$c,A6)
003A98: 6F12                ble     $3aac
003A9A: 3F3C 0001           move.w  #$1, -(A7)
003A9E: 4EB8 0974           jsr     $974.w
003AA2: 544F                addq.w  #2, A7
003AA4: 046E 0010 FFF4      subi.w  #$10, (-$c,A6)
003AAA: 6EEE                bgt     $3a9a
003AAC: 302E FFFC           move.w  (-$4,A6), D0
003AB0: D16E FFF4           add.w   D0, (-$c,A6)
003AB4: 6000 FF64           bra     $3a1a
003AB8: 536D F546           subq.w  #1, (-$aba,A5)
003ABC: 4EF8 0B18           jmp     $b18.w
003AC0: 0840 001A           bchg    #$1a, D0
003AC4: 526D F546           addq.w  #1, (-$aba,A5)
003AC8: 2F00                move.l  D0, -(A7)
003ACA: 3F3C 0004           move.w  #$4, -(A7)
003ACE: 4EB8 0A80           jsr     $a80.w
003AD2: 5C4F                addq.w  #6, A7
003AD4: 4E75                rts
003AD6: 45F9 0062 6200      lea     $626200.l, A2
003ADC: D4ED 810C           adda.w  (-$7ef4,A5), A2
003AE0: 3412                move.w  (A2), D2
003AE2: 7800                moveq   #$0, D4
003AE4: 7603                moveq   #$3, D3
003AE6: E95A                rol.w   #4, D2
003AE8: 0717                btst    D3, (A7)
003AEA: 6726                beq     $3b12
003AEC: 1002                move.b  D2, D0
003AEE: 0200 000F           andi.b  #$f, D0
003AF2: 4A17                tst.b   (A7)
003AF4: 6B06                bmi     $3afc
003AF6: 5300                subq.b  #1, D0
003AF8: 6518                bcs     $3b12
003AFA: 6008                bra     $3b04
003AFC: 5200                addq.b  #1, D0
003AFE: 0C00 0010           cmpi.b  #$10, D0
003B02: 640E                bcc     $3b12
003B04: 0200 000F           andi.b  #$f, D0
003B08: 0202 00F0           andi.b  #$f0, D2
003B0C: 8400                or.b    D0, D2
003B0E: 08C3 001F           bset    #$1f, D3
003B12: 51CB FFD2           dbra    D3, $3ae6
003B16: 4A83                tst.l   D3
003B18: 6752                beq     $3b6c
003B1A: D86F 0002           add.w   ($2,A7), D4
003B1E: 3002                move.w  D2, D0
003B20: 323C 00DF           move.w  #$df, D1
003B24: 224A                movea.l A2, A1
003B26: 4EB8 35EA           jsr     $35ea.w
003B2A: 6710                beq     $3b3c
003B2C: 0444 0010           subi.w  #$10, D4
003B30: 3F3C 0001           move.w  #$1, -(A7)
003B34: 4EB8 0974           jsr     $974.w
003B38: 544F                addq.w  #2, A7
003B3A: 60EA                bra     $3b26
003B3C: 532F 0001           subq.b  #1, ($1,A7)
003B40: 6E0C                bgt     $3b4e
003B42: 3F3C 0001           move.w  #$1, -(A7)
003B46: 4EB8 0974           jsr     $974.w
003B4A: 544F                addq.w  #2, A7
003B4C: 601E                bra     $3b6c
003B4E: 4A44                tst.w   D4
003B50: 6A02                bpl     $3b54
003B52: 7800                moveq   #$0, D4
003B54: 3F3C 0001           move.w  #$1, -(A7)
003B58: 4EB8 0974           jsr     $974.w
003B5C: 544F                addq.w  #2, A7
003B5E: 0444 0010           subi.w  #$10, D4
003B62: 6EF0                bgt     $3b54
003B64: 4A2F 0001           tst.b   ($1,A7)
003B68: 6E00 FF7A           bgt     $3ae4
003B6C: 536D F546           subq.w  #1, (-$aba,A5)
003B70: 4EF8 0B18           jmp     $b18.w
