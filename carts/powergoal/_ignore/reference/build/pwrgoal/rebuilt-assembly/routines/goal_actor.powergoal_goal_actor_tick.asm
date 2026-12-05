; Selected scorer, reaction10/12, genuine formation13, kickoff idle14 and official tasks
; C: logic/recovered_goal_actor.c :: powergoal_goal_actor_tick
; Contract: coroutine; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006fa8, 0x006fd0, 0x007108, 0x007a64, 0x00f550, 0x00f6f2, 0x00f7a0, 0x00ff04, 0x010344, 0x010584, 0x010608, 0x0106be
; A2 actor/A5 globals. D5 render state, D6 live turning/phase value, D7 target or counter, A3 sequence and native call stack survive974. Scorer f550 gate uses actual4580 projectedX; full RNG selection is retained, f6f2/f7a0/ff04 proceed. The ff04 branch preserves liveA4 callbacksffa6/ffbc, D5 lowword/bit31, byte speed stores and full signed counter behavior. It exits directlyf5f0 without the separate40-update f5d8 tail. Action10 consumes incomingD6 before first10d52/10d7c write. Action12 registers168d6 or1bedc. Formation13 calls original2d662 including claim, turns/moves and increments4106de only at106b0. Owner enters real106be idle10748 registration; others finish14ba8. Official7108 increments only7172; normal6fa8 and7a64 are complete to their next real yield. Result2b/2c are separate recovered_goal_result coroutines; general scheduler remains external. Render metadata preserves separate underlay/overlay and clip/cache ownership. M17: scorer10118/10296 now execute in this same C coroutine; their new execution evidence and exact added code/data scope are in build/pwrgoal/scorer-variants/routine-map.json. The historical goal-actor validation receipt is not a new test of those additions. Selector f5c8 now retains physical A3=variant; the unchanged M16 boundary fixtures retain their documented old offset-word adapter.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006e68
006E68: 3B7C00780138             move.w  #$78, ($138,A5)
006E6E: 3B7C0030013A             move.w  #$30, ($13a,A5)
006E74: 604A                     bra     $6ec0

; Code interval begins at 0x006ec0
006EC0: 08ED0006013E             bset    #$6, ($13e,A5)
006EC6: 4E75                     rts

; Code interval begins at 0x006fa8
006FA8: 4FD6                     lea     (A6), A7
006FAA: 4879000070E0             pea     $70e0.l
006FB0: 4EB80B7E                 jsr     $b7e.w
006FB4: 584F                     addq.w  #4, A7
006FB6: 51ED0151                 sf      ($151,A5)
006FBA: 51ED0150                 sf      ($150,A5)
006FBE: 4292                     clr.l   (A2)
006FC0: 422A003B                 clr.b   ($3b,A2)
006FC4: 50EA003C                 st      ($3c,A2)
006FC8: 257C00413B480020         move.l  #$413b48, ($20,A2)
006FD0: 4CB20003016200200006     movem.w ([$20,A2],$6), D0-D1
006FDA: 906A0006                 sub.w   ($6,A2), D0
006FDE: 926A0008                 sub.w   ($8,A2), D1
006FE2: 4EB84EA8                 jsr     $4ea8.w
006FE6: 3541000E                 move.w  D1, ($e,A2)
006FEA: 1400                     move.b  D0, D2
006FEC: 322A002E                 move.w  ($2e,A2), D1
006FF0: 4EB84FB8                 jsr     $4fb8.w
006FF4: 671C                     beq     $7012
006FF6: D000                     add.b   D0, D0
006FF8: 9202                     sub.b   D2, D1
006FFA: 6A02                     bpl     $6ffe
006FFC: 4401                     neg.b   D1
006FFE: B200                     cmp.b   D0, D1
007000: 6D10                     blt     $7012
007002: D12A002F                 add.b   D0, ($2f,A2)
007006: 022A00FE002F             andi.b  #$fe, ($2f,A2)
00700C: 356A002E002C             move.w  ($2e,A2), ($2c,A2)
007012: 302A002E                 move.w  ($2e,A2), D0
007016: 322A000E                 move.w  ($e,A2), D1
00701A: 4A6A0030                 tst.w   ($30,A2)
00701E: 6706                     beq     $7026
007020: 0C410400                 cmpi.w  #$400, D1
007024: 6004                     bra     $702a
007026: 0C410500                 cmpi.w  #$500, D1
00702A: 5EEA003B                 sgt     ($3b,A2)
00702E: 4A6D0090                 tst.w   ($90,A5)
007032: 6624                     bne     $7058
007034: 41EA0030                 lea     ($30,A2), A0
007038: 4A2A003B                 tst.b   ($3b,A2)
00703C: 670E                     beq     $704c
00703E: 5250                     addq.w  #1, (A0)
007040: 0C500010                 cmpi.w  #$10, (A0)
007044: 6F0C                     ble     $7052
007046: 30BC0010                 move.w  #$10, (A0)
00704A: 6006                     bra     $7052
00704C: 5350                     subq.w  #1, (A0)
00704E: 6E02                     bgt     $7052
007050: 4250                     clr.w   (A0)
007052: 35500004                 move.w  (A0), ($4,A2)
007056: 660C                     bne     $7064
007058: 4CAA000C0006             movem.w ($6,A2), D2-D3
00705E: 4EBA0B16                 jsr     ($b16,PC) ; ($7b76)
007062: 6018                     bra     $707c
007064: 3210                     move.w  (A0), D1
007066: 4EB82062                 jsr     $2062.w
00706A: D16A0006                 add.w   D0, ($6,A2)
00706E: D36A0008                 add.w   D1, ($8,A2)
007072: 4CAA000C0006             movem.w ($6,A2), D2-D3
007078: 4EBA0B28                 jsr     ($b28,PC) ; ($7ba2)
00707C: 3F3C0001                 move.w  #$1, -(A7)
007080: 4EB80974                 jsr     $974.w
007084: 544F                     addq.w  #2, A7
007086: 6000FF48                 bra     $6fd0

; Code interval begins at 0x007108
007108: 303C0000                 move.w  #$0, D0
00710C: 906A0006                 sub.w   ($6,A2), D0
007110: 323C1200                 move.w  #$1200, D1
007114: 926A0008                 sub.w   ($8,A2), D1
007118: 4EB84EA8                 jsr     $4ea8.w
00711C: 7000                     moveq   #$0, D0
00711E: 3001                     move.w  D1, D0
007120: 80FC003C                 divu.w  #$3c, D0
007124: 0C400010                 cmpi.w  #$10, D0
007128: 6C02                     bge     $712c
00712A: 7010                     moveq   #$10, D0
00712C: 35400032                 move.w  D0, ($32,A2)
007130: 3E3C1200                 move.w  #$1200, D7
007134: 4847                     swap    D7
007136: 3E3C0000                 move.w  #$0, D7
00713A: 4EBA0B24                 jsr     ($b24,PC) ; ($7c60)
00713E: 357C00C0000C             move.w  #$c0, ($c,A2)
007144: 322A002E                 move.w  ($2e,A2), D1
007148: 026A00FC002E             andi.w  #$fc, ($2e,A2)
00714E: 4CAA000C0006             movem.w ($6,A2), D2-D3
007154: 4EBA0A20                 jsr     ($a20,PC) ; ($7b76)
007158: 3F3C0001                 move.w  #$1, -(A7)
00715C: 4EB80974                 jsr     $974.w
007160: 544F                     addq.w  #2, A7
007162: 4EBA0AC0                 jsr     ($ac0,PC) ; ($7c24)
007166: 66E6                     bne     $714e
007168: 426A0030                 clr.w   ($30,A2)
00716C: 357C00C0002E             move.w  #$c0, ($2e,A2)
007172: 526D06DE                 addq.w  #1, ($6de,A5)
007176: 6000FE30                 bra     $6fa8

; Code interval begins at 0x007a64
007A64: 4879000070E0             pea     $70e0.l
007A6A: 4EB80B7E                 jsr     $b7e.w
007A6E: 584F                     addq.w  #4, A7
007A70: 47FAFFCC                 lea     (-$34,PC) ; ($7a3e), A3
007A74: 3E1B                     move.w  (A3)+, D7
007A76: 5347                     subq.w  #1, D7
007A78: 6E18                     bgt     $7a92
007A7A: 544B                     addq.w  #2, A3
007A7C: 3E1B                     move.w  (A3)+, D7
007A7E: 673C                     beq     $7abc
007A80: 6A10                     bpl     $7a92
007A82: 4887                     ext.w   D7
007A84: 3F3C0071                 move.w  #$71, -(A7)
007A88: 4EB81886                 jsr     $1886.w
007A8C: 548F                     addq.l  #2, A7
007A8E: 51ED07A2                 sf      ($7a2,A5)
007A92: 4CAA000C0006             movem.w ($6,A2), D2-D3
007A98: 4EB84580                 jsr     $4580.w
007A9C: 4EB84730                 jsr     $4730.w
007AA0: 7000                     moveq   #$0, D0
007AA2: 302DFC48                 move.w  (-$3b8,A5), D0
007AA6: 303B0290                 move.w  (-$70,PC,D0.w*2), D0
007AAA: D053                     add.w   (A3), D0
007AAC: 4EBA0128                 jsr     ($128,PC) ; ($7bd6)
007AB0: 3F3C0001                 move.w  #$1, -(A7)
007AB4: 4EB80974                 jsr     $974.w
007AB8: 544F                     addq.w  #2, A7
007ABA: 60BA                     bra     $7a76
007ABC: 022A00FC0001             andi.b  #$fc, ($1,A2)
007AC2: 50EA003C                 st      ($3c,A2)
007AC6: 6000F4E0                 bra     $6fa8

; Code interval begins at 0x007c24
007C24: 302A000C                 move.w  ($c,A2), D0
007C28: 322A002E                 move.w  ($2e,A2), D1
007C2C: 4EB84FB8                 jsr     $4fb8.w
007C30: 6710                     beq     $7c42
007C32: D000                     add.b   D0, D0
007C34: D000                     add.b   D0, D0
007C36: D12A002F                 add.b   D0, ($2f,A2)
007C3A: 356A002E002C             move.w  ($2e,A2), ($2c,A2)
007C40: 4A00                     tst.b   D0
007C42: 4E75                     rts

; Code interval begins at 0x007c60
007C60: 3007                     move.w  D7, D0
007C62: 4847                     swap    D7
007C64: 3207                     move.w  D7, D1
007C66: 4847                     swap    D7
007C68: 906A0006                 sub.w   ($6,A2), D0
007C6C: 926A0008                 sub.w   ($8,A2), D1
007C70: 4EB84EA8                 jsr     $4ea8.w
007C74: 3540002E                 move.w  D0, ($2e,A2)
007C78: 3540002C                 move.w  D0, ($2c,A2)
007C7C: 3541000E                 move.w  D1, ($e,A2)
007C80: 7400                     moveq   #$0, D2
007C82: 342A0030                 move.w  ($30,A2), D2
007C86: 5242                     addq.w  #1, D2
007C88: 3602                     move.w  D2, D3
007C8A: 5202                     addq.b  #1, D2
007C8C: 7000                     moveq   #$0, D0
007C8E: E24B                     lsr.w   #1, D3
007C90: 6402                     bcc     $7c94
007C92: D143                     addx.w  D3, D0
007C94: C4C3                     mulu.w  D3, D2
007C96: D440                     add.w   D0, D2
007C98: 302A0032                 move.w  ($32,A2), D0
007C9C: B242                     cmp.w   D2, D1
007C9E: 41EA0030                 lea     ($30,A2), A0
007CA2: 6F0A                     ble     $7cae
007CA4: 5250                     addq.w  #1, (A0)
007CA6: B050                     cmp.w   (A0), D0
007CA8: 6E0A                     bgt     $7cb4
007CAA: 3080                     move.w  D0, (A0)
007CAC: 6006                     bra     $7cb4
007CAE: 5350                     subq.w  #1, (A0)
007CB0: 6E02                     bgt     $7cb4
007CB2: 4250                     clr.w   (A0)
007CB4: 35500004                 move.w  (A0), ($4,A2)
007CB8: 0C6A0010000E             cmpi.w  #$10, ($e,A2)
007CBE: 6F2A                     ble     $7cea
007CC0: 302A002E                 move.w  ($2e,A2), D0
007CC4: 3210                     move.w  (A0), D1
007CC6: 4EB82062                 jsr     $2062.w
007CCA: D16A0006                 add.w   D0, ($6,A2)
007CCE: D36A0008                 add.w   D1, ($8,A2)
007CD2: 4CAA000C0006             movem.w ($6,A2), D2-D3
007CD8: 4EBAFEC8                 jsr     (-$138,PC) ; ($7ba2)
007CDC: 3F3C0001                 move.w  #$1, -(A7)
007CE0: 4EB80974                 jsr     $974.w
007CE4: 544F                     addq.w  #2, A7
007CE6: 6000FF78                 bra     $7c60
007CEA: 4847                     swap    D7
007CEC: 25470006                 move.l  D7, ($6,A2)
007CF0: 426A0004                 clr.w   ($4,A2)
007CF4: 42AA0030                 clr.l   ($30,A2)
007CF8: 4E75                     rts

; Code interval begins at 0x00f550
00F550: 4879000168D6             pea     $168d6.l
00F556: 4EB80B7E                 jsr     $b7e.w
00F55A: 584F                     addq.w  #4, A7
00F55C: 4EB86E68                 jsr     $6e68.w
00F560: 2F3C0000F4F6             move.l  #$f4f6, -(A7)
00F566: 3F3C0007                 move.w  #$7, -(A7)
00F56A: 4EB80A8A                 jsr     $a8a.w
00F56E: 5C4F                     addq.w  #6, A7
00F570: 4CAA000C0006             movem.w ($6,A2), D2-D3
00F576: 4EB84580                 jsr     $4580.w
00F57A: 3202                     move.w  D2, D1
00F57C: 06410120                 addi.w  #$120, D1
00F580: 0C410240                 cmpi.w  #$240, D1
00F584: 6446                     bcc     $f5cc
00F586: 302DE860                 move.w  (-$17a0,A5), D0
00F58A: 02400078                 andi.w  #$78, D0
00F58E: 47FB0120FEE6             lea     (-$11a,PC,D0.w), A3
00F594: 2E1B                     move.l  (A3)+, D7
00F596: 7A00                     moveq   #$0, D5
00F598: 3A2A0020                 move.w  ($20,A2), D5
00F59C: 08120000                 btst    #$0, (A2)
00F5A0: 6706                     beq     $f5a8
00F5A2: 08C5000F                 bset    #$f, D5
00F5A6: 4447                     neg.w   D7
00F5A8: 4845                     swap    D5
00F5AA: 302D39CA                 move.w  ($39ca,A5), D0
00F5AE: 322D3A4A                 move.w  ($3a4a,A5), D1
00F5B2: 4A85                     tst.l   D5
00F5B4: 6A02                     bpl     $f5b8
00F5B6: C141                     exg     D0, D1
00F5B8: 9041                     sub.w   D1, D0
00F5BA: 265B                     movea.l (A3)+, A3
00F5BC: 4EB81FBE                 jsr     $1fbe.w
00F5C0: C0DB                     mulu.w  (A3)+, D0
00F5C2: 4840                     swap    D0
00F5C4: 47F30200                 lea     (A3,D0.w*2), A3
00F5C8: D6D3                     adda.w  (A3), A3
00F5CA: 4ED3                     jmp     (A3)
00F5CC: 3F3C0001                 move.w  #$1, -(A7)
00F5D0: 4EB80974                 jsr     $974.w
00F5D4: 544F                     addq.w  #2, A7
00F5D6: 6098                     bra     $f570
00F5D8: 7E27                     moveq   #$27, D7
00F5DA: 4EBA169E                 jsr     ($169e,PC) ; ($10c7a)
00F5DE: 4EBA179C                 jsr     ($179c,PC) ; ($10d7c)
00F5E2: 3F3C0001                 move.w  #$1, -(A7)
00F5E6: 4EB80974                 jsr     $974.w
00F5EA: 544F                     addq.w  #2, A7
00F5EC: 51CFFFEC                 dbra    D7, $f5da
00F5F0: 4EBADE30                 jsr     (-$21d0,PC) ; ($d422)
00F5F4: 3F3C00B8                 move.w  #$b8, -(A7)
00F5F8: 4EB81A4E                 jsr     $1a4e.w
00F5FC: 548F                     addq.l  #2, A7
00F5FE: 3F3C00BE                 move.w  #$be, -(A7)
00F602: 4EB81A4E                 jsr     $1a4e.w
00F606: 548F                     addq.l  #2, A7
00F608: 3F3C00BA                 move.w  #$ba, -(A7)
00F60C: 4EB81A4E                 jsr     $1a4e.w
00F610: 548F                     addq.l  #2, A7
00F612: 2F3C0000F538             move.l  #$f538, -(A7)
00F618: 3F3C0007                 move.w  #$7, -(A7)
00F61C: 4EB80A8A                 jsr     $a8a.w
00F620: 5C4F                     addq.w  #6, A7
00F622: 2B7C00413B48012A         move.l  #$413b48, ($12a,A5)
00F62A: 08ED0007013E             bset    #$7, ($13e,A5)
00F630: 51ED06EB                 sf      ($6eb,A5)
00F634: 3B7C00003B4E             move.w  #$0, ($3b4e,A5)
00F63A: 3B7C10003B50             move.w  #$1000, ($3b50,A5)
00F640: 426D3B52                 clr.w   ($3b52,A5)
00F644: 426D3B6A                 clr.w   ($3b6a,A5)
00F648: 42AD3B74                 clr.l   ($3b74,A5)
00F64C: 2F3C0000F694             move.l  #$f694, -(A7)
00F652: 3F3C0007                 move.w  #$7, -(A7)
00F656: 4EB80AF8                 jsr     $af8.w
00F65A: 5C4F                     addq.w  #6, A7
00F65C: 51ED23C2                 sf      ($23c2,A5)
00F660: 2F3C0000F682             move.l  #$f682, -(A7)
00F666: 3F3C0007                 move.w  #$7, -(A7)
00F66A: 4EB80AF8                 jsr     $af8.w
00F66E: 5C4F                     addq.w  #6, A7
00F670: 303C000D                 move.w  #$d, D0
00F674: 4EBA11F8                 jsr     ($11f8,PC) ; ($1086e)
00F678: 357C000D003E             move.w  #$d, ($3e,A2)
00F67E: 4EFA0F88                 jmp     ($f88,PC) ; ($10608)

; Code interval begins at 0x00f6b6
00F6B6: 51ED07A1                 sf      ($7a1,A5)
00F6BA: 302D39CA                 move.w  ($39ca,A5), D0
00F6BE: 6718                     beq     $f6d8
00F6C0: 322D3A4A                 move.w  ($3a4a,A5), D1
00F6C4: 6712                     beq     $f6d8
00F6C6: 08120000                 btst    #$0, (A2)
00F6CA: 6702                     beq     $f6ce
00F6CC: C141                     exg     D0, D1
00F6CE: 9041                     sub.w   D1, D0
00F6D0: 6304                     bls     $f6d6
00F6D2: 5540                     subq.w  #2, D0
00F6D4: 6002                     bra     $f6d8
00F6D6: 70FF                     moveq   #-$1, D0
00F6D8: 4E75                     rts

; Code interval begins at 0x00f6f2
00F6F2: 3B7C00B80786             move.w  #$b8, ($786,A5)
00F6F8: 4EBAFFBC                 jsr     (-$44,PC) ; ($f6b6)
00F6FC: 6416                     bcc     $f714
00F6FE: 2007                     move.l  D7, D0
00F700: 4840                     swap    D0
00F702: 0C401000                 cmpi.w  #$1000, D0
00F706: 6B0C                     bmi     $f714
00F708: 7008                     moveq   #$8, D0
00F70A: 4EB852BE                 jsr     $52be.w
00F70E: 3B7C00BA0786             move.w  #$ba, ($786,A5)
00F714: 4EBA14F0                 jsr     ($14f0,PC) ; ($10c06)
00F718: 7002                     moveq   #$2, D0
00F71A: 4A2D07A1                 tst.b   ($7a1,A5)
00F71E: 6604                     bne     $f724
00F720: D000                     add.b   D0, D0
00F722: 6010                     bra     $f734
00F724: 41ED06C2                 lea     ($6c2,A5), A0
00F728: 1212                     move.b  (A2), D1
00F72A: 02410001                 andi.w  #$1, D1
00F72E: 11BC00051000             move.b  #$5, (A0,D1.w)
00F734: 3B400778                 move.w  D0, ($778,A5)
00F738: 47FAFFA6                 lea     (-$5a,PC) ; ($f6e0), A3
00F73C: 3E1B                     move.w  (A3)+, D7
00F73E: 5347                     subq.w  #1, D7
00F740: 6E10                     bgt     $f752
00F742: 544B                     addq.w  #2, A3
00F744: 3E1B                     move.w  (A3)+, D7
00F746: 6A0A                     bpl     $f752
00F748: 536D0778                 subq.w  #1, ($778,A5)
00F74C: 6F2E                     ble     $f77c
00F74E: D6C7                     adda.w  D7, A3
00F750: 60EA                     bra     $f73c
00F752: 4EBA1526                 jsr     ($1526,PC) ; ($10c7a)
00F756: 4EBA15FA                 jsr     ($15fa,PC) ; ($10d52)
00F75A: 4EBAE378                 jsr     (-$1c88,PC) ; ($dad4)
00F75E: 2005                     move.l  D5, D0
00F760: 302DFC48                 move.w  (-$3b8,A5), D0
00F764: 303B0320FF74             move.w  (-$8c,PC,D0.w*2), D0
00F76A: D053                     add.w   (A3), D0
00F76C: 4EB831A0                 jsr     $31a0.w
00F770: 3F3C0001                 move.w  #$1, -(A7)
00F774: 4EB80974                 jsr     $974.w
00F778: 544F                     addq.w  #2, A7
00F77A: 60C2                     bra     $f73e
00F77C: 4A2D07A1                 tst.b   ($7a1,A5)
00F780: 66000270                 bne     $f9f2
00F784: 6000FE52                 bra     $f5d8

; Code interval begins at 0x00f7a0
00F7A0: 3B7C00B80786             move.w  #$b8, ($786,A5)
00F7A6: 4EBAFF0E                 jsr     (-$f2,PC) ; ($f6b6)
00F7AA: 6416                     bcc     $f7c2
00F7AC: 2007                     move.l  D7, D0
00F7AE: 4840                     swap    D0
00F7B0: 0C401000                 cmpi.w  #$1000, D0
00F7B4: 6B0C                     bmi     $f7c2
00F7B6: 7008                     moveq   #$8, D0
00F7B8: 4EB852BE                 jsr     $52be.w
00F7BC: 3B7C00BA0786             move.w  #$ba, ($786,A5)
00F7C2: 4EBA1442                 jsr     ($1442,PC) ; ($10c06)
00F7C6: 7078                     moveq   #$78, D0
00F7C8: 4A2D07A1                 tst.b   ($7a1,A5)
00F7CC: 6604                     bne     $f7d2
00F7CE: D040                     add.w   D0, D0
00F7D0: 6010                     bra     $f7e2
00F7D2: 41ED06C2                 lea     ($6c2,A5), A0
00F7D6: 1212                     move.b  (A2), D1
00F7D8: 02410001                 andi.w  #$1, D1
00F7DC: 11BC00051000             move.b  #$5, (A0,D1.w)
00F7E2: 3B400778                 move.w  D0, ($778,A5)
00F7E6: 47FAFFA6                 lea     (-$5a,PC) ; ($f78e), A3
00F7EA: 3E1B                     move.w  (A3)+, D7
00F7EC: 5347                     subq.w  #1, D7
00F7EE: 6E0A                     bgt     $f7fa
00F7F0: 544B                     addq.w  #2, A3
00F7F2: 3E1B                     move.w  (A3)+, D7
00F7F4: 6A04                     bpl     $f7fa
00F7F6: D6C7                     adda.w  D7, A3
00F7F8: 60F0                     bra     $f7ea
00F7FA: 4EBA147E                 jsr     ($147e,PC) ; ($10c7a)
00F7FE: 4EBA1552                 jsr     ($1552,PC) ; ($10d52)
00F802: 4EBAE2D0                 jsr     (-$1d30,PC) ; ($dad4)
00F806: 302DFC48                 move.w  (-$3b8,A5), D0
00F80A: 303B0320FF7C             move.w  (-$84,PC,D0.w*2), D0
00F810: D053                     add.w   (A3), D0
00F812: 4EBA15C2                 jsr     ($15c2,PC) ; ($10dd6)
00F816: 3F3C0001                 move.w  #$1, -(A7)
00F81A: 4EB80974                 jsr     $974.w
00F81E: 544F                     addq.w  #2, A7
00F820: 536D0778                 subq.w  #1, ($778,A5)
00F824: 6EC6                     bgt     $f7ec
00F826: 4A2D07A1                 tst.b   ($7a1,A5)
00F82A: 660001C6                 bne     $f9f2
00F82E: 6000FDA8                 bra     $f5d8

; Code interval begins at 0x00ff04
00FF04: 3B7C00B80786             move.w  #$b8, ($786,A5)
00FF0A: 4EBA0C6E                 jsr     ($c6e,PC) ; ($10b7a)
00FF0E: 7010                     moveq   #$10, D0
00FF10: D02A005F                 add.b   ($5f,A2), D0
00FF14: EA08                     lsr.b   #5, D0
00FF16: 5500                     subq.b  #2, D0
00FF18: 6606                     bne     $ff20
00FF1A: 3A3C0006                 move.w  #$6, D5
00FF1E: 600C                     bra     $ff2c
00FF20: 6A06                     bpl     $ff28
00FF22: 0885001F                 bclr    #$1f, D5
00FF26: 6004                     bra     $ff2c
00FF28: 08C5001F                 bset    #$1f, D5
00FF2C: 156A005F005D             move.b  ($5f,A2), ($5d,A2)
00FF32: 3B7C001E0778             move.w  #$1e, ($778,A5)
00FF38: 1B6A0089077A             move.b  ($89,A2), ($77a,A5)
00FF3E: 422D077B                 clr.b   ($77b,A5)
00FF42: 47FAFF98                 lea     (-$68,PC) ; ($fedc), A3
00FF46: 49FA005E                 lea     ($5e,PC) ; ($ffa6), A4
00FF4A: 3E1B                     move.w  (A3)+, D7
00FF4C: 5347                     subq.w  #1, D7
00FF4E: 6E08                     bgt     $ff58
00FF50: 544B                     addq.w  #2, A3
00FF52: 3E1B                     move.w  (A3)+, D7
00FF54: 6A02                     bpl     $ff58
00FF56: 4E94                     jsr     (A4)
00FF58: 4EBA0D20                 jsr     ($d20,PC) ; ($10c7a)
00FF5C: 046D00C0077A             subi.w  #$c0, ($77a,A5)
00FF62: 6A04                     bpl     $ff68
00FF64: 426D077A                 clr.w   ($77a,A5)
00FF68: 156D077A0089             move.b  ($77a,A5), ($89,A2)
00FF6E: 4EB84580                 jsr     $4580.w
00FF72: 4EB84730                 jsr     $4730.w
00FF76: 2005                     move.l  D5, D0
00FF78: 302DFC48                 move.w  (-$3b8,A5), D0
00FF7C: 303B0320FF58             move.w  (-$a8,PC,D0.w*2), D0
00FF82: D053                     add.w   (A3), D0
00FF84: D045                     add.w   D5, D0
00FF86: 4EB831A0                 jsr     $31a0.w
00FF8A: 3F3C0001                 move.w  #$1, -(A7)
00FF8E: 4EB80974                 jsr     $974.w
00FF92: 544F                     addq.w  #2, A7
00FF94: 60B6                     bra     $ff4c

; Code interval begins at 0x00ffa6
00FFA6: 536D0778                 subq.w  #1, ($778,A5)
00FFAA: 6F08                     ble     $ffb4
00FFAC: 584F                     addq.w  #4, A7
00FFAE: D6C7                     adda.w  D7, A3
00FFB0: 6000FF98                 bra     $ff4a
00FFB4: 49FA0006                 lea     ($6,PC) ; ($ffbc), A4
00FFB8: 6000FF90                 bra     $ff4a
00FFBC: 47FAFFDE                 lea     (-$22,PC) ; ($ff9c), A3
00FFC0: 3E1B                     move.w  (A3)+, D7
00FFC2: 5347                     subq.w  #1, D7
00FFC4: 6E06                     bgt     $ffcc
00FFC6: 544B                     addq.w  #2, A3
00FFC8: 3E1B                     move.w  (A3)+, D7
00FFCA: 6728                     beq     $fff4
00FFCC: 4CAA000C0006             movem.w ($6,A2), D2-D3
00FFD2: 4EB84580                 jsr     $4580.w
00FFD6: 4EB84730                 jsr     $4730.w
00FFDA: 302DFC48                 move.w  (-$3b8,A5), D0
00FFDE: 303B02B6                 move.w  (-$4a,PC,D0.w*2), D0
00FFE2: D053                     add.w   (A3), D0
00FFE4: 4EBA0DF0                 jsr     ($df0,PC) ; ($10dd6)
00FFE8: 3F3C0001                 move.w  #$1, -(A7)
00FFEC: 4EB80974                 jsr     $974.w
00FFF0: 544F                     addq.w  #2, A7
00FFF2: 60CE                     bra     $ffc2
00FFF4: 6000F5FA                 bra     $f5f0

; Code interval begins at 0x010344
010344: 08920007                 bclr    #$7, (A2)
010348: 4879000168D6             pea     $168d6.l
01034E: 4EB80B7E                 jsr     $b7e.w
010352: 584F                     addq.w  #4, A7
010354: 47FAFFDC                 lea     (-$24,PC) ; ($10332), A3
010358: 7A01                     moveq   #$1, D5
01035A: 302D8114                 move.w  (-$7eec,A5), D0
01035E: 322A0024                 move.w  ($24,A2), D1
010362: C045                     and.w   D5, D0
010364: C245                     and.w   D5, D1
010366: 9001                     sub.b   D1, D0
010368: 1A00                     move.b  D0, D5
01036A: 6606                     bne     $10372
01036C: 49FA00B4                 lea     ($b4,PC) ; ($10422), A4
010370: 6004                     bra     $10376
010372: 49FA0A08                 lea     ($a08,PC) ; ($10d7c), A4
010376: 3E1B                     move.w  (A3)+, D7
010378: 5347                     subq.w  #1, D7
01037A: 6E0A                     bgt     $10386
01037C: 544B                     addq.w  #2, A3
01037E: 3E1B                     move.w  (A3)+, D7
010380: 6A04                     bpl     $10386
010382: D6C7                     adda.w  D7, A3
010384: 60F0                     bra     $10376
010386: 206D1B8A                 movea.l ($1b8a,A5), A0
01038A: 1010                     move.b  (A0), D0
01038C: 1212                     move.b  (A2), D1
01038E: B300                     eor.b   D1, D0
010390: 02000001                 andi.b  #$1, D0
010394: 6620                     bne     $103b6
010396: 0C6A00050024             cmpi.w  #$5, ($24,A2)
01039C: 6C18                     bge     $103b6
01039E: 302A0008                 move.w  ($8,A2), D0
0103A2: 0640FD80                 addi.w  #-$280, D0
0103A6: 04401B00                 subi.w  #$1b00, D0
0103AA: 54C6                     scc     D6
0103AC: 6408                     bcc     $103b6
0103AE: 4CA800030006             movem.w ($6,A0), D0-D1
0103B4: 6008                     bra     $103be
0103B6: 303C0000                 move.w  #$0, D0
0103BA: 323C1000                 move.w  #$1000, D1
0103BE: 906A0006                 sub.w   ($6,A2), D0
0103C2: 926A0008                 sub.w   ($8,A2), D1
0103C6: 4EB84EA8                 jsr     $4ea8.w
0103CA: 0C410400                 cmpi.w  #$400, D1
0103CE: 6E0C                     bgt     $103dc
0103D0: 7240                     moveq   #$40, D1
0103D2: 4A05                     tst.b   D5
0103D4: 6604                     bne     $103da
0103D6: D001                     add.b   D1, D0
0103D8: 6002                     bra     $103dc
0103DA: 9001                     sub.b   D1, D0
0103DC: 322A005C                 move.w  ($5c,A2), D1
0103E0: 4EB84FB8                 jsr     $4fb8.w
0103E4: 4A06                     tst.b   D6
0103E6: 6706                     beq     $103ee
0103E8: D000                     add.b   D0, D0
0103EA: D000                     add.b   D0, D0
0103EC: D000                     add.b   D0, D0
0103EE: D200                     add.b   D0, D1
0103F0: 3541005C                 move.w  D1, ($5c,A2)
0103F4: 3541005E                 move.w  D1, ($5e,A2)
0103F8: 302A0088                 move.w  ($88,A2), D0
0103FC: 322A0040                 move.w  ($40,A2), D1
010400: 5041                     addq.w  #8, D1
010402: 5240                     addq.w  #1, D0
010404: B041                     cmp.w   D1, D0
010406: 6F02                     ble     $1040a
010408: 3001                     move.w  D1, D0
01040A: 35400088                 move.w  D0, ($88,A2)
01040E: 4EBA086A                 jsr     ($86a,PC) ; ($10c7a)
010412: 4E94                     jsr     (A4)
010414: 3F3C0001                 move.w  #$1, -(A7)
010418: 4EB80974                 jsr     $974.w
01041C: 544F                     addq.w  #2, A7
01041E: 6000FF58                 bra     $10378
010422: 4EBA092E                 jsr     ($92e,PC) ; ($10d52)
010426: 4EBAD6AC                 jsr     (-$2954,PC) ; ($dad4)
01042A: 302DFC48                 move.w  (-$3b8,A5), D0
01042E: 303B0320FEFC             move.w  (-$104,PC,D0.w*2), D0
010434: D053                     add.w   (A3), D0
010436: 4EFA099E                 jmp     ($99e,PC) ; ($10dd6)

; Code interval begins at 0x010584
010584: 082A00050001             btst    #$5, ($1,A2)
01058A: 6608                     bne     $10594
01058C: 41F9000168D6             lea     $168d6.l, A0
010592: 6006                     bra     $1059a
010594: 41F90001BEDC             lea     $1bedc.l, A0
01059A: 4850                     pea     (A0)
01059C: 4EB80B7E                 jsr     $b7e.w
0105A0: 584F                     addq.w  #4, A7
0105A2: 08920007                 bclr    #$7, (A2)
0105A6: 082A00050001             btst    #$5, ($1,A2)
0105AC: 6606                     bne     $105b4
0105AE: 41FAFFB0                 lea     (-$50,PC) ; ($10560), A0
0105B2: 6004                     bra     $105b8
0105B4: 41FAFFC4                 lea     (-$3c,PC) ; ($1057a), A0
0105B8: 4EB81FBE                 jsr     $1fbe.w
0105BC: C0D8                     mulu.w  (A0)+, D0
0105BE: 4840                     swap    D0
0105C0: 4CF018000600             movem.l (A0,D0.w*8), A3-A4
0105C6: 3E1B                     move.w  (A3)+, D7
0105C8: 5347                     subq.w  #1, D7
0105CA: 6E0A                     bgt     $105d6
0105CC: 544B                     addq.w  #2, A3
0105CE: 3E1B                     move.w  (A3)+, D7
0105D0: 6A04                     bpl     $105d6
0105D2: D6C7                     adda.w  D7, A3
0105D4: 60F0                     bra     $105c6
0105D6: 4CAA000C0006             movem.w ($6,A2), D2-D3
0105DC: 4EB84580                 jsr     $4580.w
0105E0: 48AA000C004C             movem.w D2-D3, ($4c,A2)
0105E6: 25400054                 move.l  D0, ($54,A2)
0105EA: 4EB84730                 jsr     $4730.w
0105EE: 302DFC48                 move.w  (-$3b8,A5), D0
0105F2: 30340200                 move.w  (A4,D0.w*2), D0
0105F6: D053                     add.w   (A3), D0
0105F8: 4EBA07DC                 jsr     ($7dc,PC) ; ($10dd6)
0105FC: 3F3C0001                 move.w  #$1, -(A7)
010600: 4EB80974                 jsr     $974.w
010604: 544F                     addq.w  #2, A7
010606: 60C0                     bra     $105c8
010608: 082A00050001             btst    #$5, ($1,A2)
01060E: 66FF0000B7E8             bne     $1bdf8; (2+)
010614: 4879000168D6             pea     $168d6.l
01061A: 4EB80B7E                 jsr     $b7e.w
01061E: 584F                     addq.w  #4, A7
010620: 4EB90002D662             jsr     $2d662.l
010626: 3E01                     move.w  D1, D7
010628: 4847                     swap    D7
01062A: 3E00                     move.w  D0, D7
01062C: 906A0006                 sub.w   ($6,A2), D0
010630: 926A0008                 sub.w   ($8,A2), D1
010634: 4EB84EA8                 jsr     $4ea8.w
010638: 48AA0003000C             movem.w D0-D1, ($c,A2)
01063E: 3401                     move.w  D1, D2
010640: 322A005C                 move.w  ($5c,A2), D1
010644: 4EB84FB8                 jsr     $4fb8.w
010648: 6724                     beq     $1066e
01064A: D000                     add.b   D0, D0
01064C: D000                     add.b   D0, D0
01064E: 0C420400                 cmpi.w  #$400, D2
010652: 6E10                     bgt     $10664
010654: D000                     add.b   D0, D0
010656: 0C420100                 cmpi.w  #$100, D2
01065A: 6E08                     bgt     $10664
01065C: 7000                     moveq   #$0, D0
01065E: 356A000C005E             move.w  ($c,A2), ($5e,A2)
010664: D12A005F                 add.b   D0, ($5f,A2)
010668: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
01066E: 302A0088                 move.w  ($88,A2), D0
010672: 322A0040                 move.w  ($40,A2), D1
010676: 06410010                 addi.w  #$10, D1
01067A: 5240                     addq.w  #1, D0
01067C: B041                     cmp.w   D1, D0
01067E: 6F02                     ble     $10682
010680: 3001                     move.w  D1, D0
010682: 35400088                 move.w  D0, ($88,A2)
010686: 4EBA05F2                 jsr     ($5f2,PC) ; ($10c7a)
01068A: 4EBA06F0                 jsr     ($6f0,PC) ; ($10d7c)
01068E: 3F3C0001                 move.w  #$1, -(A7)
010692: 4EB80974                 jsr     $974.w
010696: 544F                     addq.w  #2, A7
010698: 302A005C                 move.w  ($5c,A2), D0
01069C: 906A000C                 sub.w   ($c,A2), D0
0106A0: 06400010                 addi.w  #$10, D0
0106A4: 04400020                 subi.w  #$20, D0
0106A8: 6400FF76                 bcc     $10620
0106AC: 4EBA0420                 jsr     ($420,PC) ; ($10ace)
0106B0: 526D06DE                 addq.w  #1, ($6de,A5)
0106B4: B5ED1B8A                 cmpa.l  ($1b8a,A5), A2
0106B8: 66FF000044EE             bne     $14ba8; (2+)
0106BE: 487900010748             pea     $10748.l
0106C4: 4EB80B7E                 jsr     $b7e.w
0106C8: 584F                     addq.w  #4, A7
0106CA: 426D06EA                 clr.w   ($6ea,A5)
0106CE: 303C0080                 move.w  #$80, D0
0106D2: 3E2A0020                 move.w  ($20,A2), D7
0106D6: 08120000                 btst    #$0, (A2)
0106DA: 6706                     beq     $106e2
0106DC: 7000                     moveq   #$0, D0
0106DE: 08C7000F                 bset    #$f, D7
0106E2: 3540000C                 move.w  D0, ($c,A2)
0106E6: 4847                     swap    D7
0106E8: 3E3C11B8                 move.w  #$11b8, D7
0106EC: 49F900015510             lea     $15510.l, A4
0106F2: 022A00FC005F             andi.b  #$fc, ($5f,A2)
0106F8: 4E94                     jsr     (A4)
0106FA: 4EBA0390                 jsr     ($390,PC) ; ($10a8c)
0106FE: 66F8                     bne     $106f8
010700: 4CAA000C0006             movem.w ($6,A2), D2-D3
010706: 4EB84580                 jsr     $4580.w
01070A: 48AA000C004C             movem.w D2-D3, ($4c,A2)
010710: 25400054                 move.l  D0, ($54,A2)
010714: 4EB84730                 jsr     $4730.w
010718: 2007                     move.l  D7, D0
01071A: 4EB831A0                 jsr     $31a0.w
01071E: 3F3C0001                 move.w  #$1, -(A7)
010722: 4EB80974                 jsr     $974.w
010726: 544F                     addq.w  #2, A7
010728: 60D6                     bra     $10700

; Code interval begins at 0x01086e
01086E: 41ED23C8                 lea     ($23c8,A5), A0
010872: 6104                     bsr     $10878
010874: 41ED2EC8                 lea     ($2ec8,A5), A0
010878: 7209                     moveq   #$9, D1
01087A: 6002                     bra     $1087e
01087C: 720A                     moveq   #$a, D1
01087E: B1CA                     cmpa.l  A2, A0
010880: 6718                     beq     $1089a
010882: 4A50                     tst.w   (A0)
010884: 6F14                     ble     $1089a
010886: 08E80000003D             bset    #$0, ($3d,A0)
01088C: 3140003E                 move.w  D0, ($3e,A0)
010890: 3F280022                 move.w  ($22,A0), -(A7)
010894: 4EB80B8A                 jsr     $b8a.w
010898: 544F                     addq.w  #2, A7
01089A: 41E80100                 lea     ($100,A0), A0
01089E: 51C9FFDE                 dbra    D1, $1087e
0108A2: 4E75                     rts

; Code interval begins at 0x010a8c
010A8C: 302A000C                 move.w  ($c,A2), D0
010A90: 322A005E                 move.w  ($5e,A2), D1
010A94: 4EB84FB8                 jsr     $4fb8.w
010A98: 670E                     beq     $10aa8
010A9A: D000                     add.b   D0, D0
010A9C: D000                     add.b   D0, D0
010A9E: D12A005F                 add.b   D0, ($5f,A2)
010AA2: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
010AA8: 4A00                     tst.b   D0
010AAA: 4E75                     rts
010AAC: 302A000C                 move.w  ($c,A2), D0
010AB0: 322A005E                 move.w  ($5e,A2), D1
010AB4: 4EB84FB8                 jsr     $4fb8.w
010AB8: 6710                     beq     $10aca
010ABA: D000                     add.b   D0, D0
010ABC: D000                     add.b   D0, D0
010ABE: D000                     add.b   D0, D0
010AC0: D12A005F                 add.b   D0, ($5f,A2)
010AC4: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
010ACA: 4A00                     tst.b   D0
010ACC: 4E75                     rts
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
010B7A: 3007                     move.w  D7, D0
010B7C: 4847                     swap    D7
010B7E: 3207                     move.w  D7, D1
010B80: 4847                     swap    D7
010B82: 906A0006                 sub.w   ($6,A2), D0
010B86: 926A0008                 sub.w   ($8,A2), D1
010B8A: 4EB84EA8                 jsr     $4ea8.w
010B8E: 3540005E                 move.w  D0, ($5e,A2)
010B92: 6014                     bra     $10ba8
010B94: 3007                     move.w  D7, D0
010B96: 4847                     swap    D7
010B98: 3207                     move.w  D7, D1
010B9A: 4847                     swap    D7
010B9C: 906A0006                 sub.w   ($6,A2), D0
010BA0: 926A0008                 sub.w   ($8,A2), D1
010BA4: 4EB84EA8                 jsr     $4ea8.w
010BA8: 3540005C                 move.w  D0, ($5c,A2)
010BAC: 3541000E                 move.w  D1, ($e,A2)
010BB0: 302A0088                 move.w  ($88,A2), D0
010BB4: B06D077C                 cmp.w   ($77c,A5), D0
010BB8: 6C06                     bge     $10bc0
010BBA: 5240                     addq.w  #1, D0
010BBC: 35400088                 move.w  D0, ($88,A2)
010BC0: B240                     cmp.w   D0, D1
010BC2: 6F16                     ble     $10bda
010BC4: 4EBA00B4                 jsr     ($b4,PC) ; ($10c7a)
010BC8: 4EBA01B2                 jsr     ($1b2,PC) ; ($10d7c)
010BCC: 3F3C0001                 move.w  #$1, -(A7)
010BD0: 4EB80974                 jsr     $974.w
010BD4: 544F                     addq.w  #2, A7
010BD6: 6000FFBC                 bra     $10b94
010BDA: 4847                     swap    D7
010BDC: 25470006                 move.l  D7, ($6,A2)
010BE0: 4E75                     rts
010BE2: 536A0088                 subq.w  #1, ($88,A2)
010BE6: 6F14                     ble     $10bfc
010BE8: 4EBA0090                 jsr     ($90,PC) ; ($10c7a)
010BEC: 4EBA018E                 jsr     ($18e,PC) ; ($10d7c)
010BF0: 3F3C0001                 move.w  #$1, -(A7)
010BF4: 4EB80974                 jsr     $974.w
010BF8: 544F                     addq.w  #2, A7
010BFA: 60E6                     bra     $10be2
010BFC: 426A0088                 clr.w   ($88,A2)
010C00: 426A0004                 clr.w   ($4,A2)
010C04: 4E75                     rts
010C06: 4EBAFF72                 jsr     (-$8e,PC) ; ($10b7a)
010C0A: 7000                     moveq   #$0, D0
010C0C: 08120000                 btst    #$0, (A2)
010C10: 6704                     beq     $10c16
010C12: 06000080                 addi.b  #-$80, D0
010C16: 3540000C                 move.w  D0, ($c,A2)
010C1A: 026A00F8005E             andi.w  #$f8, ($5e,A2)
010C20: 4EBAFE8A                 jsr     (-$176,PC) ; ($10aac)
010C24: 6712                     beq     $10c38
010C26: 6152                     bsr     $10c7a
010C28: 4EBA0152                 jsr     ($152,PC) ; ($10d7c)
010C2C: 3F3C0001                 move.w  #$1, -(A7)
010C30: 4EB80974                 jsr     $974.w
010C34: 544F                     addq.w  #2, A7
010C36: 60E8                     bra     $10c20
010C38: 4E75                     rts

; ROM DATA 0x005590..0x0055d0 exclusive: Original action table; actions9=f550,10=10344,11=1044e,12=10584,13=10608,14=106be
; SHA256 a714f649ecec3cdab209ca8fb999080530cd29bd5977a1ca72b74da5e3d2db14
005590: 00014BA80000DD900000E1DE0000E452 dc.l $00014BA8, $0000DD90, $0000E1DE, $0000E452
0055A0: 00010F0E0000E8100000EBB60000EF80 dc.l $00010F0E, $0000E810, $0000EBB6, $0000EF80
0055B0: 0000F3480000F550000103440001044E dc.l $0000F348, $0000F550, $00010344, $0001044E
0055C0: 0001058400010608000106BE0000FAA2 dc.l $00010584, $00010608, $000106BE, $0000FAA2

; ROM DATA 0x00f458..0x00f476 exclusive: Scorer choice counts and signed relative variant offsets
; SHA256 f6f9e37397aab7e8a8581424ec172b1163f1da71317c745eab9a6898d1be8c2c
00F458: 00030346029603F00002083609A40005 dc.w $0003, $0346, $0296, $03F0, $0002, $0836, $09A4, $0005
00F468: 0830099E0A980BC80CA800010E22     dc.w $0830, $099E, $0A98, $0BC8, $0CA8, $0001, $0E22

; ROM DATA 0x00f476..0x00f4f6 exclusive: Sixteen packed targetY:X/choice-pointer pairs
; SHA256 2a35598c9fc6b3a288b34dc30166dbcede105234788e564e8fb3d8d2ff98bd34
00F476: 1D7FF0000000F4581B7FFE400000F466 dc.l $1D7FF000, $0000F458, $1B7FFE40, $0000F466
00F486: 027FEC000000F4581B7FFE400000F466 dc.l $027FEC00, $0000F458, $1B7FFE40, $0000F466
00F496: 1B7FFE400000F4601B7FFE400000F466 dc.l $1B7FFE40, $0000F460, $1B7FFE40, $0000F466
00F4A6: 1D7FF0000000F4581B7FFE400000F466 dc.l $1D7FF000, $0000F458, $1B7FFE40, $0000F466
00F4B6: 17FFF0000000F4721B7FFE400000F466 dc.l $17FFF000, $0000F472, $1B7FFE40, $0000F466
00F4C6: 02FFFE400000F4601B7FFE400000F466 dc.l $02FFFE40, $0000F460, $1B7FFE40, $0000F466
00F4D6: 027FEC000000F4581B7FFE400000F466 dc.l $027FEC00, $0000F458, $1B7FFE40, $0000F466
00F4E6: 07FFF0000000F4721B7FFE400000F466 dc.l $07FFF000, $0000F472, $1B7FFE40, $0000F466

; ROM DATA 0x00f6da..0x00f6e0 exclusive: f6f2 direct overlay three LOD bases
; SHA256 627cd38041bbe65460e650da03707642f22752632e1b1984fe040ab6455df791
00F6DA: 11D211D211D2                     dc.w $11D2, $11D2, $11D2

; ROM DATA 0x00f6e0..0x00f6f2 exclusive: f6f2 counts/poses and signed relative rewind
; SHA256 434db4550b7ea4d6b570525d0aa4a04f21e2a7ee875a777f0fec93732d229729
00F6E0: 000A000000060001001E0002000C0001 dc.w $000A, $0000, $0006, $0001, $001E, $0002, $000C, $0001
00F6F0: FFEE                             dc.w $FFEE

; ROM DATA 0x00f788..0x00f78e exclusive: f7a0 direction-dependent overlay bases
; SHA256 9007f750dc5d2dd80127e2469a2ffc596be5f8373aca37012e627f5860219920
00F788: 09A20D4A122F                     dc.w $09A2, $0D4A, $122F

; ROM DATA 0x00f78e..0x00f7a0 exclusive: f7a0 cyclic counts6/6/6/6 and poses0/8/16/8
; SHA256 417a8cc6b2593580967c6298de5f47e1d898a1c37af5465c00c657e4cc0cfd1b
00F78E: 00060000000600080006001000060008 dc.w $0006, $0000, $0006, $0008, $0006, $0010, $0006, $0008
00F79E: FFEE                             dc.w $FFEE

; ROM DATA 0x01032c..0x010332 exclusive: Action10 overlay LOD bases
; SHA256 9007f750dc5d2dd80127e2469a2ffc596be5f8373aca37012e627f5860219920
01032C: 09A20D4A122F                     dc.w $09A2, $0D4A, $122F

; ROM DATA 0x010332..0x010344 exclusive: Action10 cyclic counts/poses
; SHA256 417a8cc6b2593580967c6298de5f47e1d898a1c37af5465c00c657e4cc0cfd1b
010332: 00060000000600080006001000060008 dc.w $0006, $0000, $0006, $0008, $0006, $0010, $0006, $0008
010342: FFEE                             dc.w $FFEE

; ROM DATA 0x01053a..0x010552 exclusive: Three fieldplayer and one keeper action12 LOD base triplets
; SHA256 7044b25fa34170fd273854e3e6e1a32a124c3630f87c48c0dd0534b32c033df6
01053A: 14761476147614C414C414C4150E150E dc.w $1476, $1476, $1476, $14C4, $14C4, $14C4, $150E, $150E
01054A: 150E223222322232                 dc.w $150E, $2232, $2232, $2232

; ROM DATA 0x010552..0x010560 exclusive: Action12 count/pose cycle8/0,8/8,8/16,relative rewind
; SHA256 5484665c60bb33589d679ce702f6d9b1470d1336e356c9987e272c1813c333df
010552: 000800000008000800080010FFFA     dc.w $0008, $0000, $0008, $0008, $0008, $0010, $FFFA

; ROM DATA 0x010560..0x010584 exclusive: Action12 field/keeper random pair pointers
; SHA256 ddc33687e7da241e8cc2435a63b7c0c6e08e4ab0f8278489f2023cb25dae3f6a
010560: 00030001055200010546000105520001 dc.w $0003, $0001, $0552, $0001, $0546, $0001, $0552, $0001
010570: 0540000105520001053A000100010552 dc.w $0540, $0001, $0552, $0001, $053A, $0001, $0001, $0552
010580: 0001054C                         dc.w $0001, $054C

; ROM DATA 0x007a38..0x007a3e exclusive: Official whistle direct-image bases
; SHA256 9c94d09ba717e7d6027dc25fa74c2e035828bad5cc800eae38251a48878dccc2
007A38: 253725372537                     dc.w $2537, $2537, $2537

; ROM DATA 0x007a3e..0x007a64 exclusive: Official whistle nine poses;8028 marker becomes40 and sound71
; SHA256 6a967cec4bd9b393ee79f12886a6ed265f9e77fe369dc094b04f356465e996f4
007A3E: 00060000000400010004000200040003 dc.w $0006, $0000, $0004, $0001, $0004, $0002, $0004, $0003
007A4E: 00040004802800050006000200060001 dc.w $0004, $0004, $8028, $0005, $0006, $0002, $0006, $0001
007A5E: 000600000000                     dc.w $0006, $0000, $0000

; ROM DATA 0x00fed6..0x00fedc exclusive: ff04 direct slide bases; liveD5 word adds0 or6 on ordinary inputs
; SHA256 e79b6ea8fb689b16b351e92af5d2627cfc5891dd152ddceba16e84d735736364
00FED6: 137513751375                     dc.w $1375, $1375, $1375

; ROM DATA 0x00fedc..0x00ff04 exclusive: ff04 count/pose stream: fff6 callback rewind, thirty-counter exit, final8/2 and8000 callback switch
; SHA256 a9d4e934a38350e37e72d99dcbc86cdc868a338512d700afa3cd1b80f9cc998a
00FEDC: 00080000000C000100080002003C0003 dc.w $0008, $0000, $000C, $0001, $0008, $0002, $003C, $0003
00FEEC: 00080002000800010004000400040005 dc.w $0008, $0002, $0008, $0001, $0004, $0004, $0004, $0005
00FEFC: FFF6000800028000                 dc.w $FFF6, $0008, $0002, $8000

; ROM DATA 0x00ff96..0x00ff9c exclusive: ffbc ending direction-dependent body bases
; SHA256 622f5616ef3d4523dda7acde774830c387b886dd8c3df8aea0ed91a283ba1a9f
00FF96: 0F7C0F7C0F7C                     dc.w $0F7C, $0F7C, $0F7C

; ROM DATA 0x00ff9c..0x00ffa6 exclusive: ffbc counts8/8, poses16/24 and zero branch to f5f0
; SHA256 cbef5b6662bddd33b7857793dec088bb4e9ba16c523c0143d6fc180a2c15b450
00FF9C: 00080010000800180000             dc.w $0008, $0010, $0008, $0018, $0000
