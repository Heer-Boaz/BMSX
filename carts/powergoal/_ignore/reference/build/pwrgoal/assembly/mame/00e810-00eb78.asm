00E810: 700B                moveq   #$b, D0
00E812: 0812 0000           btst    #$0, (A2)
00E816: 6702                beq     $e81a
00E818: 4440                neg.w   D0
00E81A: 4EB9 0000 8256      jsr     $8256.l
00E820: 51ED 015D           sf      ($15d,A5)
00E824: 2F3C 0000 E438      move.l  #$e438, -(A7)
00E82A: 3F3C 0007           move.w  #$7, -(A7)
00E82E: 4EB8 0A8A           jsr     $a8a.w
00E832: 5C4F                addq.w  #6, A7
00E834: 0892 0006           bclr    #$6, (A2)
00E838: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
00E83E: 2B6D 06E6 3B4E      move.l  ($6e6,A5), ($3b4e,A5)
00E844: 426D 3B52           clr.w   ($3b52,A5)
00E848: 426D 3B6A           clr.w   ($3b6a,A5)
00E84C: 42AD 3B74           clr.l   ($3b74,A5)
00E850: 302D 077A           move.w  ($77a,A5), D0
00E854: 2B7B 04A2 0134      move.l  (-$5e,PC,D0.w*4), ($134,A5)
00E85A: 08ED 0005 013E      bset    #$5, ($13e,A5)
00E860: 303B 02A6           move.w  (-$5a,PC,D0.w*2), D0
00E864: 3540 000C           move.w  D0, ($c,A2)
00E868: 0600 0080           addi.b  #-$80, D0
00E86C: 323C 0080           move.w  #$80, D1
00E870: 4EB8 2062           jsr     $2062.w
00E874: 3E01                move.w  D1, D7
00E876: DE6D 06E8           add.w   ($6e8,A5), D7
00E87A: 4847                swap    D7
00E87C: 3E00                move.w  D0, D7
00E87E: DE6D 06E6           add.w   ($6e6,A5), D7
00E882: 357C 0010 0088      move.w  #$10, ($88,A2)
00E888: 4EBA 2244           jsr     ($2244,PC) ; ($10ace)
00E88C: 2B7C 0041 3B48 012A move.l  #$413b48, ($12a,A5)
00E894: 08ED 0007 013E      bset    #$7, ($13e,A5)
00E89A: 4EB8 6E5A           jsr     $6e5a.w
00E89E: 4EB9 0002 B22A      jsr     $2b22a.l
00E8A4: 08ED 0003 3B48      bset    #$3, ($3b48,A5)
00E8AA: 49F9 0001 5510      lea     $15510.l, A4
00E8B0: 026A 00FC 005E      andi.w  #$fc, ($5e,A2)
00E8B6: 3B6A 000C 077A      move.w  ($c,A2), ($77a,A5)
00E8BC: 4A32 0162 0066 0016 tst.b   ([$66,A2],$16)
00E8C4: 6708                beq     $e8ce
00E8C6: 3B7C 00B4 0778      move.w  #$b4, ($778,A5)
00E8CC: 6006                bra     $e8d4
00E8CE: 3B7C 003C 0778      move.w  #$3c, ($778,A5)
00E8D4: 2B6D 06E6 078E      move.l  ($6e6,A5), ($78e,A5)
00E8DA: 4A6D 0162           tst.w   ($162,A5)
00E8DE: 6708                beq     $e8e8
00E8E0: 4EBA 21AA           jsr     ($21aa,PC) ; ($10a8c)
00E8E4: 4E94                jsr     (A4)
00E8E6: 60F2                bra     $e8da
00E8E8: 4EBA 1FFA           jsr     ($1ffa,PC) ; ($108e4)
00E8EC: 422D 079E           clr.b   ($79e,A5)
00E8F0: 4A6A 006E           tst.w   ($6e,A2)
00E8F4: 6A12                bpl     $e908
00E8F6: 4EB9 0003 0460      jsr     $30460.l
00E8FC: 0240 00FE           andi.w  #$fe, D0
00E900: 3540 000C           move.w  D0, ($c,A2)
00E904: 3B41 078A           move.w  D1, ($78a,A5)
00E908: 4A2D 1FEA           tst.b   ($1fea,A5)
00E90C: 6704                beq     $e912
00E90E: 4E94                jsr     (A4)
00E910: 60F6                bra     $e908
00E912: 4A6A 006E           tst.w   ($6e,A2)
00E916: 6A0E                bpl     $e926
00E918: 302A 000C           move.w  ($c,A2), D0
00E91C: 257C FFFF FF00 0028 move.l  #$ffffff00, ($28,A2)
00E924: 6020                bra     $e946
00E926: E9EA 7082 0029      bfextu  ($29,A2) {2:2}, D7; (2+)
00E92C: 7203                moveq   #$3, D1
00E92E: B307                eor.b   D1, D7
00E930: 6600 00E4           bne     $ea16
00E934: E9EA 0104 0029      bfextu  ($29,A2) {4:4}, D0; (2+)
00E93A: 303B 0320 F420      move.w  (-$be0,PC,D0.w*2), D0
00E940: 6A04                bpl     $e946
00E942: 7000                moveq   #$0, D0
00E944: 604E                bra     $e994
00E946: 322D 077A           move.w  ($77a,A5), D1
00E94A: 4EB8 4FB8           jsr     $4fb8.w
00E94E: D12D 077B           add.b   D0, ($77b,A5)
00E952: 4A6A 006E           tst.w   ($6e,A2)
00E956: 6A1C                bpl     $e974
00E958: 4A6D 0778           tst.w   ($778,A5)
00E95C: 6E16                bgt     $e974
00E95E: 4A00                tst.b   D0
00E960: 6612                bne     $e974
00E962: 51ED 079C           sf      ($79c,A5)
00E966: 50ED 079E           st      ($79e,A5)
00E96A: 1B7C 0002 07A0      move.b  #$2, ($7a0,A5)
00E970: 6000 00E2           bra     $ea54
00E974: 322D 077A           move.w  ($77a,A5), D1
00E978: 741F                moveq   #$1f, D2
00E97A: 3602                move.w  D2, D3
00E97C: 922A 000D           sub.b   ($d,A2), D1
00E980: 6A04                bpl     $e986
00E982: 4401                neg.b   D1
00E984: 4402                neg.b   D2
00E986: B203                cmp.b   D3, D1
00E988: 6F0A                ble     $e994
00E98A: D42A 000D           add.b   ($d,A2), D2
00E98E: 1B42 077B           move.b  D2, ($77b,A5)
00E992: 604A                bra     $e9de
00E994: 72C0                moveq   #-$40, D1
00E996: 4A00                tst.b   D0
00E998: 6744                beq     $e9de
00E99A: 6A02                bpl     $e99e
00E99C: 4401                neg.b   D1
00E99E: 302D 077A           move.w  ($77a,A5), D0
00E9A2: 3540 005E           move.w  D0, ($5e,A2)
00E9A6: D32A 005F           add.b   D1, ($5f,A2)
00E9AA: 0600 0080           addi.b  #-$80, D0
00E9AE: 323C 0080           move.w  #$80, D1
00E9B2: 4EB8 2062           jsr     $2062.w
00E9B6: D06D 06E6           add.w   ($6e6,A5), D0
00E9BA: D26D 06E8           add.w   ($6e8,A5), D1
00E9BE: 48AA 0003 0006      movem.w D0-D1, ($6,A2)
00E9C4: 3400                move.w  D0, D2
00E9C6: 3601                move.w  D1, D3
00E9C8: 357C 0010 0088      move.w  #$10, ($88,A2)
00E9CE: 4EBA 2354           jsr     ($2354,PC) ; ($10d24)
00E9D2: 3F3C 0001           move.w  #$1, -(A7)
00E9D6: 4EB8 0974           jsr     $974.w
00E9DA: 544F                addq.w  #2, A7
00E9DC: 6008                bra     $e9e6
00E9DE: 356D 077A 005E      move.w  ($77a,A5), ($5e,A2)
00E9E4: 4E94                jsr     (A4)
00E9E6: 4A2D 079D           tst.b   ($79d,A5)
00E9EA: 6600 FF1C           bne     $e908
00E9EE: 536D 0778           subq.w  #1, ($778,A5)
00E9F2: 6400 FF14           bcc     $e908
00E9F6: 4A6A 006E           tst.w   ($6e,A2)
00E9FA: 6B00 FF0C           bmi     $e908
00E9FE: 522D 079E           addq.b  #1, ($79e,A5)
00EA02: 422D 079F           clr.b   ($79f,A5)
00EA06: 51ED 079C           sf      ($79c,A5)
00EA0A: 50ED 079E           st      ($79e,A5)
00EA0E: 1B7C 0001 07A0      move.b  #$1, ($7a0,A5)
00EA14: 6038                bra     $ea4e
00EA16: 4E94                jsr     (A4)
00EA18: 522D 079E           addq.b  #1, ($79e,A5)
00EA1C: 422D 079F           clr.b   ($79f,A5)
00EA20: 51ED 079C           sf      ($79c,A5)
00EA24: 1B47 07A0           move.b  D7, ($7a0,A5)
00EA28: E9EA 0082 002B      bfextu  ($2b,A2) {2:2}, D0; (2+)
00EA2E: 670A                beq     $ea3a
00EA30: 442D 079E           neg.b   ($79e,A5)
00EA34: 422D 079F           clr.b   ($79f,A5)
00EA38: 6012                bra     $ea4c
00EA3A: 4E94                jsr     (A4)
00EA3C: 522D 079F           addq.b  #1, ($79f,A5)
00EA40: 0C2D 0005 079F      cmpi.b  #$5, ($79f,A5)
00EA46: 6FE0                ble     $ea28
00EA48: 5B2D 079F           subq.b  #5, ($79f,A5)
00EA4C: 6606                bne     $ea54
00EA4E: 47FA F99C           lea     (-$664,PC) ; ($e3ec), A3
00EA52: 6004                bra     $ea58
00EA54: 47FA F968           lea     (-$698,PC) ; ($e3be), A3
00EA58: 4EB9 0003 A1F6      jsr     $3a1f6.l
00EA5E: 2B7C 0000 E3B8 0782 move.l  #$e3b8, ($782,A5)
00EA66: 357C 0004 0088      move.w  #$4, ($88,A2)
00EA6C: 302D 077A           move.w  ($77a,A5), D0
00EA70: 3540 005E           move.w  D0, ($5e,A2)
00EA74: 3540 005C           move.w  D0, ($5c,A2)
00EA78: 3540 000C           move.w  D0, ($c,A2)
00EA7C: 3E1B                move.w  (A3)+, D7
00EA7E: 4A2D 079E           tst.b   ($79e,A5)
00EA82: 6F1E                ble     $eaa2
00EA84: E9EA 0082 002B      bfextu  ($2b,A2) {2:2}, D0; (2+)
00EA8A: 6704                beq     $ea90
00EA8C: 442D 079E           neg.b   ($79e,A5)
00EA90: 522D 079F           addq.b  #1, ($79f,A5)
00EA94: 0C2D 001E 079F      cmpi.b  #$1e, ($79f,A5)
00EA9A: 6F06                ble     $eaa2
00EA9C: 1B7C 001E 079F      move.b  #$1e, ($79f,A5)
00EAA2: 5347                subq.w  #1, D7
00EAA4: 6E00 0082           bgt     $eb28
00EAA8: 544B                addq.w  #2, A3
00EAAA: 3E1B                move.w  (A3)+, D7
00EAAC: 6700 00B0           beq     $eb5e
00EAB0: 6A00 0076           bpl     $eb28
00EAB4: 4887                ext.w   D7
00EAB6: 51ED 015E           sf      ($15e,A5)
00EABA: 08AD 0003 3B48      bclr    #$3, ($3b48,A5)
00EAC0: 08AA 0000 003D      bclr    #$0, ($3d,A2)
00EAC6: 426A 003E           clr.w   ($3e,A2)
00EACA: 426D 0090           clr.w   ($90,A5)
00EACE: 42AD 012A           clr.l   ($12a,A5)
00EAD2: 42AD 0134           clr.l   ($134,A5)
00EAD6: 002D 00A0 013E      ori.b   #$a0, ($13e,A5)
00EADC: 4EB8 6EA0           jsr     $6ea0.w
00EAE0: 4879 0001 68D6      pea     $168d6.l
00EAE6: 4EB8 0B7E           jsr     $b7e.w
00EAEA: 584F                addq.w  #4, A7
00EAEC: 3B6D 077A 0788      move.w  ($77a,A5), ($788,A5)
00EAF2: 7000                moveq   #$0, D0
00EAF4: 102D 07A0           move.b  ($7a0,A5), D0
00EAF8: 6602                bne     $eafc
00EAFA: 7001                moveq   #$1, D0
00EAFC: 3B7B 0320 F78A 078C move.w  (-$876,PC,D0.w*2), ($78c,A5)
00EB04: 4A6A 006E           tst.w   ($6e,A2)
00EB08: 6B10                bmi     $eb1a
00EB0A: 207B 0520 F784      movea.l (-$87c,PC,D0.w*4), A0
00EB10: 102D 079F           move.b  ($79f,A5), D0
00EB14: 3B70 0200 078A      move.w  (A0,D0.w*2), ($78a,A5)
00EB1A: 4EBA 1ED2           jsr     ($1ed2,PC) ; ($109ee)
00EB1E: 4EB9 0000 D44C      jsr     $d44c.l
00EB24: 50ED 033B           st      ($33b,A5)
00EB28: 4EBA 2150           jsr     ($2150,PC) ; ($10c7a)
00EB2C: 4EB8 4580           jsr     $4580.w
00EB30: 48AA 000C 004C      movem.w D2-D3, ($4c,A2)
00EB36: 2540 0054           move.l  D0, ($54,A2)
00EB3A: 4EB8 4730           jsr     $4730.w
00EB3E: 302D FC48           move.w  (-$3b8,A5), D0
00EB42: 3035 0325 0782      move.w  ([$782,A5],D0.w*2), D0
00EB48: 4E71                nop
00EB4A: D053                add.w   (A3), D0
00EB4C: 4EBA 2288           jsr     ($2288,PC) ; ($10dd6)
00EB50: 3F3C 0001           move.w  #$1, -(A7)
00EB54: 4EB8 0974           jsr     $974.w
00EB58: 544F                addq.w  #2, A7
00EB5A: 6000 FF22           bra     $ea7e
00EB5E: 0892 0005           bclr    #$5, (A2)
00EB62: 356A 000C 005E      move.w  ($c,A2), ($5e,A2)
00EB68: 356A 000C 005C      move.w  ($c,A2), ($5c,A2)
00EB6E: 426A 0088           clr.w   ($88,A2)
00EB72: 4EF9 0001 4BA8      jmp     $14ba8.l
