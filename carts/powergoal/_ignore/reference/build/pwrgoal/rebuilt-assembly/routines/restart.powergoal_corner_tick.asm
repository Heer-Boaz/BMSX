; Complete corneractor: approach, announcement, aiming, kick and JMP14ba8
; C: logic/recovered_restart.c :: powergoal_corner_tick
; Contract: coroutine; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00e810
; A2 is the corneractor and A5=410000. Callback168d6 selects pendingbit0 ->55e0/action5 ->e810; stacked16948 is abandoned at the final JMP14ba8. The approach target is live D7, packed Yhigh/Xlow. A4=15510 is the true yielding idle helper. Human buttonmode also survives a yield inD7. During the kick A3 points to the current poseword and D7.w is the live countdown. First duration is decremented before drawing: full e3be has65 draws/release30, short e3ec59/release24. Release resets matchstate immediately and registers168d6, but the actor completes the remaining sequence before14ba8. Original camera cache/clip and VRAM body are explicit presentation boundaries.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x008256
008256: 4A40                     tst.w   D0
008258: 67F8                     beq     $8252
00825A: 611A                     bsr     $8276
00825C: 3B400162                 move.w  D0, ($162,A5)
008260: 3F3C0025                 move.w  #$25, -(A7)
008264: 4EB80A80                 jsr     $a80.w
008268: 544F                     addq.w  #2, A7
00826A: 4E75                     rts
00826C: 3F3C0001                 move.w  #$1, -(A7)
008270: 4EB80974                 jsr     $974.w
008274: 544F                     addq.w  #2, A7
008276: 4A6D0162                 tst.w   ($162,A5)
00827A: 66F0                     bne     $826c
00827C: 4E75                     rts

; Code interval begins at 0x00d44c
00D44C: 3F3C00A8                 move.w  #$a8, -(A7)
00D450: 4EB81A4E                 jsr     $1a4e.w
00D454: 548F                     addq.l  #2, A7
00D456: 4E75                     rts

; Code interval begins at 0x00e810
00E810: 700B                     moveq   #$b, D0
00E812: 08120000                 btst    #$0, (A2)
00E816: 6702                     beq     $e81a
00E818: 4440                     neg.w   D0
00E81A: 4EB900008256             jsr     $8256.l
00E820: 51ED015D                 sf      ($15d,A5)
00E824: 2F3C0000E438             move.l  #$e438, -(A7)
00E82A: 3F3C0007                 move.w  #$7, -(A7)
00E82E: 4EB80A8A                 jsr     $a8a.w
00E832: 5C4F                     addq.w  #6, A7
00E834: 08920006                 bclr    #$6, (A2)
00E838: 08ED00033B48             bset    #$3, ($3b48,A5)
00E83E: 2B6D06E63B4E             move.l  ($6e6,A5), ($3b4e,A5)
00E844: 426D3B52                 clr.w   ($3b52,A5)
00E848: 426D3B6A                 clr.w   ($3b6a,A5)
00E84C: 42AD3B74                 clr.l   ($3b74,A5)
00E850: 302D077A                 move.w  ($77a,A5), D0
00E854: 2B7B04A20134             move.l  (-$5e,PC,D0.w*4), ($134,A5)
00E85A: 08ED0005013E             bset    #$5, ($13e,A5)
00E860: 303B02A6                 move.w  (-$5a,PC,D0.w*2), D0
00E864: 3540000C                 move.w  D0, ($c,A2)
00E868: 06000080                 addi.b  #-$80, D0
00E86C: 323C0080                 move.w  #$80, D1
00E870: 4EB82062                 jsr     $2062.w
00E874: 3E01                     move.w  D1, D7
00E876: DE6D06E8                 add.w   ($6e8,A5), D7
00E87A: 4847                     swap    D7
00E87C: 3E00                     move.w  D0, D7
00E87E: DE6D06E6                 add.w   ($6e6,A5), D7
00E882: 357C00100088             move.w  #$10, ($88,A2)
00E888: 4EBA2244                 jsr     ($2244,PC) ; ($10ace)
00E88C: 2B7C00413B48012A         move.l  #$413b48, ($12a,A5)
00E894: 08ED0007013E             bset    #$7, ($13e,A5)
00E89A: 4EB86E5A                 jsr     $6e5a.w
00E89E: 4EB90002B22A             jsr     $2b22a.l
00E8A4: 08ED00033B48             bset    #$3, ($3b48,A5)
00E8AA: 49F900015510             lea     $15510.l, A4
00E8B0: 026A00FC005E             andi.w  #$fc, ($5e,A2)
00E8B6: 3B6A000C077A             move.w  ($c,A2), ($77a,A5)
00E8BC: 4A32016200660016         tst.b   ([$66,A2],$16)
00E8C4: 6708                     beq     $e8ce
00E8C6: 3B7C00B40778             move.w  #$b4, ($778,A5)
00E8CC: 6006                     bra     $e8d4
00E8CE: 3B7C003C0778             move.w  #$3c, ($778,A5)
00E8D4: 2B6D06E6078E             move.l  ($6e6,A5), ($78e,A5)
00E8DA: 4A6D0162                 tst.w   ($162,A5)
00E8DE: 6708                     beq     $e8e8
00E8E0: 4EBA21AA                 jsr     ($21aa,PC) ; ($10a8c)
00E8E4: 4E94                     jsr     (A4)
00E8E6: 60F2                     bra     $e8da
00E8E8: 4EBA1FFA                 jsr     ($1ffa,PC) ; ($108e4)
00E8EC: 422D079E                 clr.b   ($79e,A5)
00E8F0: 4A6A006E                 tst.w   ($6e,A2)
00E8F4: 6A12                     bpl     $e908
00E8F6: 4EB900030460             jsr     $30460.l
00E8FC: 024000FE                 andi.w  #$fe, D0
00E900: 3540000C                 move.w  D0, ($c,A2)
00E904: 3B41078A                 move.w  D1, ($78a,A5)
00E908: 4A2D1FEA                 tst.b   ($1fea,A5)
00E90C: 6704                     beq     $e912
00E90E: 4E94                     jsr     (A4)
00E910: 60F6                     bra     $e908
00E912: 4A6A006E                 tst.w   ($6e,A2)
00E916: 6A0E                     bpl     $e926
00E918: 302A000C                 move.w  ($c,A2), D0
00E91C: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
00E924: 6020                     bra     $e946
00E926: E9EA70820029             bfextu  ($29,A2) {2:2}, D7; (2+)
00E92C: 7203                     moveq   #$3, D1
00E92E: B307                     eor.b   D1, D7
00E930: 660000E4                 bne     $ea16
00E934: E9EA01040029             bfextu  ($29,A2) {4:4}, D0; (2+)
00E93A: 303B0320F420             move.w  (-$be0,PC,D0.w*2), D0
00E940: 6A04                     bpl     $e946
00E942: 7000                     moveq   #$0, D0
00E944: 604E                     bra     $e994
00E946: 322D077A                 move.w  ($77a,A5), D1
00E94A: 4EB84FB8                 jsr     $4fb8.w
00E94E: D12D077B                 add.b   D0, ($77b,A5)
00E952: 4A6A006E                 tst.w   ($6e,A2)
00E956: 6A1C                     bpl     $e974
00E958: 4A6D0778                 tst.w   ($778,A5)
00E95C: 6E16                     bgt     $e974
00E95E: 4A00                     tst.b   D0
00E960: 6612                     bne     $e974
00E962: 51ED079C                 sf      ($79c,A5)
00E966: 50ED079E                 st      ($79e,A5)
00E96A: 1B7C000207A0             move.b  #$2, ($7a0,A5)
00E970: 600000E2                 bra     $ea54
00E974: 322D077A                 move.w  ($77a,A5), D1
00E978: 741F                     moveq   #$1f, D2
00E97A: 3602                     move.w  D2, D3
00E97C: 922A000D                 sub.b   ($d,A2), D1
00E980: 6A04                     bpl     $e986
00E982: 4401                     neg.b   D1
00E984: 4402                     neg.b   D2
00E986: B203                     cmp.b   D3, D1
00E988: 6F0A                     ble     $e994
00E98A: D42A000D                 add.b   ($d,A2), D2
00E98E: 1B42077B                 move.b  D2, ($77b,A5)
00E992: 604A                     bra     $e9de
00E994: 72C0                     moveq   #-$40, D1
00E996: 4A00                     tst.b   D0
00E998: 6744                     beq     $e9de
00E99A: 6A02                     bpl     $e99e
00E99C: 4401                     neg.b   D1
00E99E: 302D077A                 move.w  ($77a,A5), D0
00E9A2: 3540005E                 move.w  D0, ($5e,A2)
00E9A6: D32A005F                 add.b   D1, ($5f,A2)
00E9AA: 06000080                 addi.b  #-$80, D0
00E9AE: 323C0080                 move.w  #$80, D1
00E9B2: 4EB82062                 jsr     $2062.w
00E9B6: D06D06E6                 add.w   ($6e6,A5), D0
00E9BA: D26D06E8                 add.w   ($6e8,A5), D1
00E9BE: 48AA00030006             movem.w D0-D1, ($6,A2)
00E9C4: 3400                     move.w  D0, D2
00E9C6: 3601                     move.w  D1, D3
00E9C8: 357C00100088             move.w  #$10, ($88,A2)
00E9CE: 4EBA2354                 jsr     ($2354,PC) ; ($10d24)
00E9D2: 3F3C0001                 move.w  #$1, -(A7)
00E9D6: 4EB80974                 jsr     $974.w
00E9DA: 544F                     addq.w  #2, A7
00E9DC: 6008                     bra     $e9e6
00E9DE: 356D077A005E             move.w  ($77a,A5), ($5e,A2)
00E9E4: 4E94                     jsr     (A4)
00E9E6: 4A2D079D                 tst.b   ($79d,A5)
00E9EA: 6600FF1C                 bne     $e908
00E9EE: 536D0778                 subq.w  #1, ($778,A5)
00E9F2: 6400FF14                 bcc     $e908
00E9F6: 4A6A006E                 tst.w   ($6e,A2)
00E9FA: 6B00FF0C                 bmi     $e908
00E9FE: 522D079E                 addq.b  #1, ($79e,A5)
00EA02: 422D079F                 clr.b   ($79f,A5)
00EA06: 51ED079C                 sf      ($79c,A5)
00EA0A: 50ED079E                 st      ($79e,A5)
00EA0E: 1B7C000107A0             move.b  #$1, ($7a0,A5)
00EA14: 6038                     bra     $ea4e
00EA16: 4E94                     jsr     (A4)
00EA18: 522D079E                 addq.b  #1, ($79e,A5)
00EA1C: 422D079F                 clr.b   ($79f,A5)
00EA20: 51ED079C                 sf      ($79c,A5)
00EA24: 1B4707A0                 move.b  D7, ($7a0,A5)
00EA28: E9EA0082002B             bfextu  ($2b,A2) {2:2}, D0; (2+)
00EA2E: 670A                     beq     $ea3a
00EA30: 442D079E                 neg.b   ($79e,A5)
00EA34: 422D079F                 clr.b   ($79f,A5)
00EA38: 6012                     bra     $ea4c
00EA3A: 4E94                     jsr     (A4)
00EA3C: 522D079F                 addq.b  #1, ($79f,A5)
00EA40: 0C2D0005079F             cmpi.b  #$5, ($79f,A5)
00EA46: 6FE0                     ble     $ea28
00EA48: 5B2D079F                 subq.b  #5, ($79f,A5)
00EA4C: 6606                     bne     $ea54
00EA4E: 47FAF99C                 lea     (-$664,PC) ; ($e3ec), A3
00EA52: 6004                     bra     $ea58
00EA54: 47FAF968                 lea     (-$698,PC) ; ($e3be), A3
00EA58: 4EB90003A1F6             jsr     $3a1f6.l
00EA5E: 2B7C0000E3B80782         move.l  #$e3b8, ($782,A5)
00EA66: 357C00040088             move.w  #$4, ($88,A2)
00EA6C: 302D077A                 move.w  ($77a,A5), D0
00EA70: 3540005E                 move.w  D0, ($5e,A2)
00EA74: 3540005C                 move.w  D0, ($5c,A2)
00EA78: 3540000C                 move.w  D0, ($c,A2)
00EA7C: 3E1B                     move.w  (A3)+, D7
00EA7E: 4A2D079E                 tst.b   ($79e,A5)
00EA82: 6F1E                     ble     $eaa2
00EA84: E9EA0082002B             bfextu  ($2b,A2) {2:2}, D0; (2+)
00EA8A: 6704                     beq     $ea90
00EA8C: 442D079E                 neg.b   ($79e,A5)
00EA90: 522D079F                 addq.b  #1, ($79f,A5)
00EA94: 0C2D001E079F             cmpi.b  #$1e, ($79f,A5)
00EA9A: 6F06                     ble     $eaa2
00EA9C: 1B7C001E079F             move.b  #$1e, ($79f,A5)
00EAA2: 5347                     subq.w  #1, D7
00EAA4: 6E000082                 bgt     $eb28
00EAA8: 544B                     addq.w  #2, A3
00EAAA: 3E1B                     move.w  (A3)+, D7
00EAAC: 670000B0                 beq     $eb5e
00EAB0: 6A000076                 bpl     $eb28
00EAB4: 4887                     ext.w   D7
00EAB6: 51ED015E                 sf      ($15e,A5)
00EABA: 08AD00033B48             bclr    #$3, ($3b48,A5)
00EAC0: 08AA0000003D             bclr    #$0, ($3d,A2)
00EAC6: 426A003E                 clr.w   ($3e,A2)
00EACA: 426D0090                 clr.w   ($90,A5)
00EACE: 42AD012A                 clr.l   ($12a,A5)
00EAD2: 42AD0134                 clr.l   ($134,A5)
00EAD6: 002D00A0013E             ori.b   #$a0, ($13e,A5)
00EADC: 4EB86EA0                 jsr     $6ea0.w
00EAE0: 4879000168D6             pea     $168d6.l
00EAE6: 4EB80B7E                 jsr     $b7e.w
00EAEA: 584F                     addq.w  #4, A7
00EAEC: 3B6D077A0788             move.w  ($77a,A5), ($788,A5)
00EAF2: 7000                     moveq   #$0, D0
00EAF4: 102D07A0                 move.b  ($7a0,A5), D0
00EAF8: 6602                     bne     $eafc
00EAFA: 7001                     moveq   #$1, D0
00EAFC: 3B7B0320F78A078C         move.w  (-$876,PC,D0.w*2), ($78c,A5)
00EB04: 4A6A006E                 tst.w   ($6e,A2)
00EB08: 6B10                     bmi     $eb1a
00EB0A: 207B0520F784             movea.l (-$87c,PC,D0.w*4), A0
00EB10: 102D079F                 move.b  ($79f,A5), D0
00EB14: 3B700200078A             move.w  (A0,D0.w*2), ($78a,A5)
00EB1A: 4EBA1ED2                 jsr     ($1ed2,PC) ; ($109ee)
00EB1E: 4EB90000D44C             jsr     $d44c.l
00EB24: 50ED033B                 st      ($33b,A5)
00EB28: 4EBA2150                 jsr     ($2150,PC) ; ($10c7a)
00EB2C: 4EB84580                 jsr     $4580.w
00EB30: 48AA000C004C             movem.w D2-D3, ($4c,A2)
00EB36: 25400054                 move.l  D0, ($54,A2)
00EB3A: 4EB84730                 jsr     $4730.w
00EB3E: 302DFC48                 move.w  (-$3b8,A5), D0
00EB42: 303503250782             move.w  ([$782,A5],D0.w*2), D0
00EB48: 4E71                     nop
00EB4A: D053                     add.w   (A3), D0
00EB4C: 4EBA2288                 jsr     ($2288,PC) ; ($10dd6)
00EB50: 3F3C0001                 move.w  #$1, -(A7)
00EB54: 4EB80974                 jsr     $974.w
00EB58: 544F                     addq.w  #2, A7
00EB5A: 6000FF22                 bra     $ea7e
00EB5E: 08920005                 bclr    #$5, (A2)
00EB62: 356A000C005E             move.w  ($c,A2), ($5e,A2)
00EB68: 356A000C005C             move.w  ($c,A2), ($5c,A2)
00EB6E: 426A0088                 clr.w   ($88,A2)
00EB72: 4EF900014BA8             jmp     $14ba8.l

; Code interval begins at 0x010ace
010ACE: 610A                     bsr     $10ada
010AD0: 426A0088                 clr.w   ($88,A2)
010AD4: 426A0004                 clr.w   ($4,A2)
010AD8: 4E75                     rts
010ADA: 3B7C0020077C             move.w  #$20, ($77c,A5)
010AE0: 3B7C0010077E             move.w  #$10, ($77e,A5)
010AE6: 3007                     move.w  D7, D0
010AE8: 2207                     move.l  D7, D1
010AEA: 4841                     swap    D1
010AEC: 906A0006                 sub.w   ($6,A2), D0
010AF0: 926A0008                 sub.w   ($8,A2), D1
010AF4: 4EB84EA8                 jsr     $4ea8.w
010AF8: 3540005E                 move.w  D0, ($5e,A2)
010AFC: 6012                     bra     $10b10
010AFE: 3007                     move.w  D7, D0
010B00: 2207                     move.l  D7, D1
010B02: 4841                     swap    D1
010B04: 906A0006                 sub.w   ($6,A2), D0
010B08: 926A0008                 sub.w   ($8,A2), D1
010B0C: 4EB84EA8                 jsr     $4ea8.w
010B10: 3540005C                 move.w  D0, ($5c,A2)
010B14: 3541000E                 move.w  D1, ($e,A2)
010B18: 7400                     moveq   #$0, D2
010B1A: 342A0088                 move.w  ($88,A2), D2
010B1E: 5242                     addq.w  #1, D2
010B20: 3602                     move.w  D2, D3
010B22: 5202                     addq.b  #1, D2
010B24: 7000                     moveq   #$0, D0
010B26: E24B                     lsr.w   #1, D3
010B28: 6402                     bcc     $10b2c
010B2A: D143                     addx.w  D3, D0
010B2C: C4C3                     mulu.w  D3, D2
010B2E: D440                     add.w   D0, D2
010B30: 302D077C                 move.w  ($77c,A5), D0
010B34: B242                     cmp.w   D2, D1
010B36: 41EA0088                 lea     ($88,A2), A0
010B3A: 6F0A                     ble     $10b46
010B3C: 5250                     addq.w  #1, (A0)
010B3E: B050                     cmp.w   (A0), D0
010B40: 6E12                     bgt     $10b54
010B42: 3080                     move.w  D0, (A0)
010B44: 600E                     bra     $10b54
010B46: 5350                     subq.w  #1, (A0)
010B48: 3210                     move.w  (A0), D1
010B4A: B26D077E                 cmp.w   ($77e,A5), D1
010B4E: 6E04                     bgt     $10b54
010B50: 30AD077E                 move.w  ($77e,A5), (A0)
010B54: 0C6A0020000E             cmpi.w  #$20, ($e,A2)
010B5A: 6F16                     ble     $10b72
010B5C: 4EBA011C                 jsr     ($11c,PC) ; ($10c7a)
010B60: 4EBA021A                 jsr     ($21a,PC) ; ($10d7c)
010B64: 3F3C0001                 move.w  #$1, -(A7)
010B68: 4EB80974                 jsr     $974.w
010B6C: 544F                     addq.w  #2, A7
010B6E: 6000FF8E                 bra     $10afe
010B72: 4847                     swap    D7
010B74: 25470006                 move.l  D7, ($6,A2)
010B78: 4E75                     rts

; Code interval begins at 0x03a1f6
03A1F6: 51ED1FE9                 sf      ($1fe9,A5)

; ROM DATA 0x00e7f8..0x00e808 exclusive: Four packed camera offsets for the actual corner variant
; SHA256 b71e1f1863016b13b4dec7a3a867f6cdcf83a43c908ee0629a1fa3dd12e27ae6
00E7F8: FF70FFA00090FFA0FF70006000900060 dc.l $FF70FFA0, $0090FFA0, $FF700060, $00900060

; ROM DATA 0x00e808..0x00e810 exclusive: Four corner facing words a0/e0/60/20
; SHA256 a0048361818ddbd39d1d48a01582c1609974788849fced6499c8c926e1f160fa
00E808: 00A000E000600020                 dc.w $00A0, $00E0, $0060, $0020

; ROM DATA 0x00e3b8..0x00e3be exclusive: Three LOD bases09dc/0d62/1281 for original10dd6 body selector
; SHA256 62b21214b5e6d2864991fec63674e55a5a92a29032ad89566e3ac5b2d92e7d2c
00E3B8: 09DC0D621281                     dc.w $09DC, $0D62, $1281

; ROM DATA 0x00e3be..0x00e3ec exclusive: Full eleven-pose duration/offset pairs, release8006 and zero sentinel
; SHA256 f78de6f128cdd4c147efbcc5f7aabdb651a65f445d5ad87ac4170e3f6cccc281
00E3BE: 00060000000600080006001000060018 dc.w $0006, $0000, $0006, $0008, $0006, $0010, $0006, $0018
00E3CE: 00060020800600280006003000060038 dc.w $0006, $0020, $8006, $0028, $0006, $0030, $0006, $0038
00E3DE: 0006004000060048000600500000     dc.w $0006, $0040, $0006, $0048, $0006, $0050, $0000

; ROM DATA 0x00e3ec..0x00e416 exclusive: Short ten-pose duration/offset pairs, omitting pose18; release8006 and zero sentinel
; SHA256 3f283f4e49baa2d85118aeedb5004e9ece39021343dc7eac1a32bbd2f43024ac
00E3EC: 00060000000600080006001000060020 dc.w $0006, $0000, $0006, $0008, $0006, $0010, $0006, $0020
00E3FC: 80060028000600300006003800060040 dc.w $8006, $0028, $0006, $0030, $0006, $0038, $0006, $0040
00E40C: 00060048000600500000             dc.w $0006, $0048, $0006, $0050, $0000

; ROM DATA 0x00e288..0x00e290 exclusive: Four release speed words0/64/40/52
; SHA256 2daa9c3da44c9c53cf07724450225bcf110f04c567922dd42f38d139580d4803
00E288: 0000004000280034                 dc.w $0000, $0040, $0028, $0034

; ROM DATA 0x00e290..0x00e2a0 exclusive: Mode-dependent human distance-table pointers
; SHA256 0437a34b017e642c84071873c35b90cc5dd30669aff372c9cf3eb79c3f83f30b
00E290: 000000000000E2B00000E2EE0000E32C dc.l $00000000, $0000E2B0, $0000E2EE, $0000E32C

; ROM DATA 0x00e2b0..0x00e2ee exclusive: Mode1 distance for31 chargebyte values
; SHA256 3d0de6f20ef32f5df20fd39624edd21ec629a8d0069cc2a45e6119a6fe3c3827
00E2B0: 08000844088808CC09110955099909DD dc.w $0800, $0844, $0888, $08CC, $0911, $0955, $0999, $09DD
00E2C0: 0A220A660AAA0AEE0B330B770BBB0C00 dc.w $0A22, $0A66, $0AAA, $0AEE, $0B33, $0B77, $0BBB, $0C00
00E2D0: 0C440C880CCC0D110D550D990DDD0E22 dc.w $0C44, $0C88, $0CCC, $0D11, $0D55, $0D99, $0DDD, $0E22
00E2E0: 0E660EAA0EEE0F330F770FBB1000     dc.w $0E66, $0EAA, $0EEE, $0F33, $0F77, $0FBB, $1000

; ROM DATA 0x00e2ee..0x00e32c exclusive: Mode2 distance for31 chargebyte values
; SHA256 d784ae9c721c17ce9dd4e81b782a31c659f41f9825c7c268bace5c1d5c84b98a
00E2EE: 0A000A550AAA0B000B550BAA0C000C55 dc.w $0A00, $0A55, $0AAA, $0B00, $0B55, $0BAA, $0C00, $0C55
00E2FE: 0CAA0D000D550DAA0E000E550EAA0F00 dc.w $0CAA, $0D00, $0D55, $0DAA, $0E00, $0E55, $0EAA, $0F00
00E30E: 0F550FAA1000105510AA1100115511AA dc.w $0F55, $0FAA, $1000, $1055, $10AA, $1100, $1155, $11AA
00E31E: 1200125512AA1300135513AA1400     dc.w $1200, $1255, $12AA, $1300, $1355, $13AA, $1400

; ROM DATA 0x00e32c..0x00e36a exclusive: Mode3 distance for31 chargebyte values
; SHA256 6656f065b1944b06f6be76952e6017ca0d650561a7ce2f4d74a050404b4e626b
00E32C: 0900094C099909E60A330A800ACC0B19 dc.w $0900, $094C, $0999, $09E6, $0A33, $0A80, $0ACC, $0B19
00E33C: 0B660BB30C000C4C0C990CE60D330D80 dc.w $0B66, $0BB3, $0C00, $0C4C, $0C99, $0CE6, $0D33, $0D80
00E34C: 0DCC0E190E660EB30F000F4C0F990FE6 dc.w $0DCC, $0E19, $0E66, $0EB3, $0F00, $0F4C, $0F99, $0FE6
00E35C: 1033108010CC1119116611B31200     dc.w $1033, $1080, $10CC, $1119, $1166, $11B3, $1200

; ROM DATA 0x00dd5c..0x00dd7c exclusive: Sixteen original direction-input words
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
00DD5C: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $00A0, $0060, $0080
00DD6C: FFFF00E000200000FFFF00C00040FFFF dc.w $FFFF, $00E0, $0020, $0000, $FFFF, $00C0, $0040, $FFFF
