009DDA: 4FEF FFEE           lea     (-$12,A7), A7
009DDE: 4DD7                lea     (A7), A6
009DE0: 45F9 0062 A260      lea     $62a260.l, A2
009DE6: D4ED 810C           adda.w  (-$7ef4,A5), A2
009DEA: 2CBC 0061 1448      move.l  #$611448, (A6)
009DF0: 2D7C 0061 0414 0004 move.l  #$610414, ($4,A6)
009DF8: 343C 15F0           move.w  #$15f0, D2
009DFC: 363C EA10           move.w  #$ea10, D3
009E00: 7010                moveq   #$10, D0
009E02: 323C 01A0           move.w  #$1a0, D1
009E06: 4A6D 810A           tst.w   (-$7ef6,A5)
009E0A: 6606                bne     $9e12
009E0C: 4440                neg.w   D0
009E0E: 4441                neg.w   D1
009E10: C543                exg     D2, D3
009E12: 3D40 000E           move.w  D0, ($e,A6)
009E16: 3D41 000C           move.w  D1, ($c,A6)
009E1A: 3D42 0008           move.w  D2, ($8,A6)
009E1E: 3D43 000A           move.w  D3, ($a,A6)
009E22: 426D 8124           clr.w   (-$7edc,A5)
009E26: 426D 811C           clr.w   (-$7ee4,A5)
009E2A: 426D 8134           clr.w   (-$7ecc,A5)
009E2E: 426D 812C           clr.w   (-$7ed4,A5)
009E32: 4EBA 018C           jsr     ($18c,PC) ; ($9fc0)
009E36: 3F3C 0001           move.w  #$1, -(A7)
009E3A: 4EB8 0974           jsr     $974.w
009E3E: 544F                addq.w  #2, A7
009E40: 7000                moveq   #$0, D0
009E42: 102D 06C4           move.b  ($6c4,A5), D0
009E46: 5340                subq.w  #1, D0
009E48: 6B00 0104           bmi     $9f4e
009E4C: 267B 0520 FF74      movea.l (-$8c,PC,D0.w*4), A3
009E52: 102D 06C5           move.b  ($6c5,A5), D0
009E56: 5340                subq.w  #1, D0
009E58: 6B00 00F4           bmi     $9f4e
009E5C: 287B 0520 FF64      movea.l (-$9c,PC,D0.w*4), A4
009E62: 3D7C 001A 0010      move.w  #$1a, ($10,A6)
009E68: 7E00                moveq   #$0, D7
009E6A: 302E 000C           move.w  ($c,A6), D0
009E6E: 9440                sub.w   D0, D2
009E70: D640                add.w   D0, D3
009E72: 3D42 0008           move.w  D2, ($8,A6)
009E76: 3D43 000A           move.w  D3, ($a,A6)
009E7A: 906E 000E           sub.w   ($e,A6), D0
009E7E: 536E 0010           subq.w  #1, ($10,A6)
009E82: 6C58                bge     $9edc
009E84: 7000                moveq   #$0, D0
009E86: 7400                moveq   #$0, D2
009E88: 7600                moveq   #$0, D3
009E8A: 3D40 000C           move.w  D0, ($c,A6)
009E8E: 3D42 0008           move.w  D2, ($8,A6)
009E92: 3D43 000A           move.w  D3, ($a,A6)
009E96: 4EBA 0128           jsr     ($128,PC) ; ($9fc0)
009E9A: 206E 0004           movea.l ($4,A6), A0
009E9E: 41E8 0184           lea     ($184,A0), A0
009EA2: 2D7C 0061 1414 0004 move.l  #$611414, ($4,A6)
009EAA: 303C 1000           move.w  #$1000, D0
009EAE: 7406                moveq   #$6, D2
009EB0: 7607                moveq   #$7, D3
009EB2: 4EB8 375E           jsr     $375e.w
009EB6: 4879 0000 9EF6      pea     $9ef6.l
009EBC: 4EB8 0B7E           jsr     $b7e.w
009EC0: 584F                addq.w  #4, A7
009EC2: 3F3C 002C           move.w  #$2c, -(A7)
009EC6: 4EB8 0B8A           jsr     $b8a.w
009ECA: 544F                addq.w  #2, A7
009ECC: 4EBA 00A6           jsr     ($a6,PC) ; ($9f74)
009ED0: 3F3C 0001           move.w  #$1, -(A7)
009ED4: 4EB8 0974           jsr     $974.w
009ED8: 544F                addq.w  #2, A7
009EDA: 60F0                bra     $9ecc
009EDC: 3D40 000C           move.w  D0, ($c,A6)
009EE0: 4EBA 00DE           jsr     ($de,PC) ; ($9fc0)
009EE4: 4EBA 008E           jsr     ($8e,PC) ; ($9f74)
009EE8: 3F3C 0001           move.w  #$1, -(A7)
009EEC: 4EB8 0974           jsr     $974.w
009EF0: 544F                addq.w  #2, A7
009EF2: 6000 FF76           bra     $9e6a
009EF6: 206E 0004           movea.l ($4,A6), A0
009EFA: 41E8 0184           lea     ($184,A0), A0
009EFE: 2D7C 0061 0414 0004 move.l  #$610414, ($4,A6)
009F06: 303C F000           move.w  #$f000, D0
009F0A: 7406                moveq   #$6, D2
009F0C: 7607                moveq   #$7, D3
009F0E: 4EB8 375E           jsr     $375e.w
009F12: 3D7C 001A 0010      move.w  #$1a, ($10,A6)
009F18: 7400                moveq   #$0, D2
009F1A: 7600                moveq   #$0, D3
009F1C: 302E 000C           move.w  ($c,A6), D0
009F20: D06E 000E           add.w   ($e,A6), D0
009F24: 536E 0010           subq.w  #1, ($10,A6)
009F28: 6D24                blt     $9f4e
009F2A: D440                add.w   D0, D2
009F2C: 9640                sub.w   D0, D3
009F2E: 3D42 0008           move.w  D2, ($8,A6)
009F32: 3D43 000A           move.w  D3, ($a,A6)
009F36: 3D40 000C           move.w  D0, ($c,A6)
009F3A: 4EBA 0084           jsr     ($84,PC) ; ($9fc0)
009F3E: 4EBA 0034           jsr     ($34,PC) ; ($9f74)
009F42: 3F3C 0001           move.w  #$1, -(A7)
009F46: 4EB8 0974           jsr     $974.w
009F4A: 544F                addq.w  #2, A7
009F4C: 60CE                bra     $9f1c
009F4E: 2056                movea.l (A6), A0
009F50: 41E8 0184           lea     ($184,A0), A0
009F54: 7406                moveq   #$6, D2
009F56: 7607                moveq   #$7, D3
009F58: 4EB8 3744           jsr     $3744.w
009F5C: 206E 0004           movea.l ($4,A6), A0
009F60: 41E8 0184           lea     ($184,A0), A0
009F64: 7406                moveq   #$6, D2
009F66: 7607                moveq   #$7, D3
009F68: 4EB8 3744           jsr     $3744.w
009F6C: 426D 06C4           clr.w   ($6c4,A5)
009F70: 4EF8 0B18           jmp     $b18.w
009F74: 5347                subq.w  #1, D7
009F76: 6E1E                bgt     $9f96
009F78: 3E1B                move.w  (A3)+, D7
009F7A: 6A06                bpl     $9f82
009F7C: D6C7                adda.w  D7, A3
009F7E: 4247                clr.w   D7
009F80: 60F2                bra     $9f74
009F82: 2056                movea.l (A6), A0
009F84: 43ED 39C8           lea     ($39c8,A5), A1
009F88: 301B                move.w  (A3)+, D0
009F8A: 122D 06C0           move.b  ($6c0,A5), D1
009F8E: 4881                ext.w   D1
009F90: 4EB9 0000 A4AE      jsr     $a4ae.l
009F96: 4847                swap    D7
009F98: 5347                subq.w  #1, D7
009F9A: 6E20                bgt     $9fbc
009F9C: 3E1C                move.w  (A4)+, D7
009F9E: 6A06                bpl     $9fa6
009FA0: D8C7                adda.w  D7, A4
009FA2: 4247                clr.w   D7
009FA4: 60F2                bra     $9f98
009FA6: 206E 0004           movea.l ($4,A6), A0
009FAA: 43ED 3A48           lea     ($3a48,A5), A1
009FAE: 301C                move.w  (A4)+, D0
009FB0: 122D 06C1           move.b  ($6c1,A5), D1
009FB4: 4881                ext.w   D1
009FB6: 4EB9 0000 A4AE      jsr     $a4ae.l
009FBC: 4847                swap    D7
009FBE: 4E75                rts
009FC0: 43D2                lea     (A2), A1
009FC2: 3002                move.w  D2, D0
009FC4: 0A40 003F           eori.w  #$3f, D0
009FC8: 3200                move.w  D0, D1
009FCA: 4840                swap    D0
009FCC: 3001                move.w  D1, D0
009FCE: 723F                moveq   #$3f, D1
009FD0: 4EB8 35F0           jsr     $35f0.w
009FD4: 43EA FE00           lea     (-$200,A2), A1
009FD8: 3003                move.w  D3, D0
009FDA: 0A40 003F           eori.w  #$3f, D0
009FDE: 3200                move.w  D0, D1
009FE0: 4840                swap    D0
009FE2: 3001                move.w  D1, D0
009FE4: 723F                moveq   #$3f, D1
009FE6: 4EF8 35F0           jmp     $35f0.w
