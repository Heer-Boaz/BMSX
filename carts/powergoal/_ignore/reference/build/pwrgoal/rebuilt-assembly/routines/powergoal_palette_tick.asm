; Paletteffect met echte queuegrenzen
; C: logic/recovered_presentation.c :: powergoal_palette_tick
; Contract: coroutine; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0039d6
; 
; Validation: build/pwrgoal/presentation/palette-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0039d6
0039D6: 2F08                     move.l  A0, -(A7)
0039D8: 206EFFF6                 movea.l (-$a,A6), A0
0039DC: 43EEFF34                 lea     (-$cc,A6), A1
0039E0: 302EFFFE                 move.w  (-$2,A6), D0
0039E4: 4EB8364C                 jsr     $364c.w
0039E8: 670C                     beq     $39f6
0039EA: 3F3C0001                 move.w  #$1, -(A7)
0039EE: 4EB80974                 jsr     $974.w
0039F2: 544F                     addq.w  #2, A7
0039F4: 60E2                     bra     $39d8
0039F6: 205F                     movea.l (A7)+, A0
0039F8: 3F3C0001                 move.w  #$1, -(A7)
0039FC: 4EB80974                 jsr     $974.w
003A00: 544F                     addq.w  #2, A7
003A02: 4290                     clr.l   (A0)
003A04: 3D6EFFFCFFF4             move.w  (-$4,A6), (-$c,A6)
003A0A: 3E2EFFFE                 move.w  (-$2,A6), D7
003A0E: DE47                     add.w   D7, D7
003A10: DE6EFFFE                 add.w   (-$2,A6), D7
003A14: 5447                     addq.w  #2, D7
003A16: 1C2EFFFB                 move.b  (-$5,A6), D6
003A1A: 51C5                     sf      D5
003A1C: 41EEFE74                 lea     (-$18c,A6), A0
003A20: 43EEFF34                 lea     (-$cc,A6), A1
003A24: 3007                     move.w  D7, D0
003A26: 1219                     move.b  (A1)+, D1
003A28: 9218                     sub.b   (A0)+, D1
003A2A: 6716                     beq     $3a42
003A2C: 6504                     bcs     $3a32
003A2E: 9206                     sub.b   D6, D1
003A30: 6002                     bra     $3a34
003A32: D206                     add.b   D6, D1
003A34: 6402                     bcc     $3a38
003A36: 7200                     moveq   #$0, D1
003A38: D228FFFF                 add.b   (-$1,A0), D1
003A3C: 1341FFFF                 move.b  D1, (-$1,A1)
003A40: 50C5                     st      D5
003A42: 51C8FFE2                 dbra    D0, $3a26
003A46: 41EEFF34                 lea     (-$cc,A6), A0
003A4A: 226EFFF6                 movea.l (-$a,A6), A1
003A4E: 302EFFFE                 move.w  (-$2,A6), D0
003A52: 4EB83644                 jsr     $3644.w
003A56: 6718                     beq     $3a70
003A58: 4A6EFFF4                 tst.w   (-$c,A6)
003A5C: 6F06                     ble     $3a64
003A5E: 046E0010FFF4             subi.w  #$10, (-$c,A6)
003A64: 3F3C0001                 move.w  #$1, -(A7)
003A68: 4EB80974                 jsr     $974.w
003A6C: 544F                     addq.w  #2, A7
003A6E: 60E2                     bra     $3a52
003A70: 3F3C0001                 move.w  #$1, -(A7)
003A74: 4EB80974                 jsr     $974.w
003A78: 544F                     addq.w  #2, A7
003A7A: 4A6EFFF4                 tst.w   (-$c,A6)
003A7E: 6F06                     ble     $3a86
003A80: 046E0010FFF4             subi.w  #$10, (-$c,A6)
003A86: 4A10                     tst.b   (A0)
003A88: 6EE6                     bgt     $3a70
003A8A: 4A05                     tst.b   D5
003A8C: 672A                     beq     $3ab8
003A8E: 532EFFFA                 subq.b  #1, (-$6,A6)
003A92: 6724                     beq     $3ab8
003A94: 4A6EFFF4                 tst.w   (-$c,A6)
003A98: 6F12                     ble     $3aac
003A9A: 3F3C0001                 move.w  #$1, -(A7)
003A9E: 4EB80974                 jsr     $974.w
003AA2: 544F                     addq.w  #2, A7
003AA4: 046E0010FFF4             subi.w  #$10, (-$c,A6)
003AAA: 6EEE                     bgt     $3a9a
003AAC: 302EFFFC                 move.w  (-$4,A6), D0
003AB0: D16EFFF4                 add.w   D0, (-$c,A6)
003AB4: 6000FF64                 bra     $3a1a
003AB8: 536DF546                 subq.w  #1, (-$aba,A5)
003ABC: 4EF80B18                 jmp     $b18.w
