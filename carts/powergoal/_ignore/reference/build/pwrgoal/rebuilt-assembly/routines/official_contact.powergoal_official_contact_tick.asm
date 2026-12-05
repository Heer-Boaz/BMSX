; Registered official reactions71ea/738a, exact timed recovery and real6fa8 tail
; C: logic/recovered_official_contact.c :: powergoal_official_contact_tick
; Contract: coroutine; source SHA256: 48e1ee04f3464f4f2d4c4e57d0e41995a32a751c6a8a9dc7e760694dbab66d12
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0071ea, 0x00738a
; 70e0 dispatcher chooses71ea forword4000 or738a forword2000 after accepted callbackb8a; contact writesangle+24 andspeed+26 only after callback acceptance. 738a gates signed owner+4a>32 orballbytebit0 to74c4(sound94), else sound80 and spin.73b8 usesBPL onwrappedCMP.W, notsignedmax. Sharedairborne movement/height usesADD.W/BLE NxorV; landing requests8e, exactly180grounddraws then37getupdraws. Alternate33count/posepairs yield319 pairedimages before37getupdraws.7340 re-registers70e0 before last6getupdraws and clears410150. Final7338 isBRA6fa8, notRTS; oldgoal_actor reset continues sameupdate. FullD5/D6/D7 andA3 persist; distinct974 returnaddresses retained. Scheduler/audio/projection/queue are explicit boundaries.
; Validation: build/pwrgoal/official-contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0071ea
0071EA: 50ED0150                 st      ($150,A5)
0071EE: 426A000A                 clr.w   ($a,A2)
0071F2: 426A0032                 clr.w   ($32,A2)
0071F6: 302A0026                 move.w  ($26,A2), D0
0071FA: E448                     lsr.w   #2, D0
0071FC: 0C400008                 cmpi.w  #$8, D0
007200: 6C02                     bge     $7204
007202: 7008                     moveq   #$8, D0
007204: 35400030                 move.w  D0, ($30,A2)
007208: 302A0024                 move.w  ($24,A2), D0
00720C: 3200                     move.w  D0, D1
00720E: 902A002F                 sub.b   ($2f,A2), D0
007212: 6A06                     bpl     $721a
007214: 4400                     neg.b   D0
007216: 6802                     bvc     $721a
007218: 4200                     clr.b   D0
00721A: 7A00                     moveq   #$0, D5
00721C: 0C000040                 cmpi.b  #$40, D0
007220: 6D08                     blt     $722a
007222: 103C0080                 move.b  #$80, D0
007226: 7A06                     moveq   #$6, D5
007228: 6002                     bra     $722c
00722A: 7000                     moveq   #$0, D0
00722C: 4845                     swap    D5
00722E: 3541002E                 move.w  D1, ($2e,A2)
007232: 9200                     sub.b   D0, D1
007234: 3541002C                 move.w  D1, ($2c,A2)
007238: 06010020                 addi.b  #$20, D1
00723C: EC09                     lsr.b   #6, D1
00723E: C2FC0006                 mulu.w  #$6, D1
007242: 3A01                     move.w  D1, D5
007244: 103501621B8A004A         move.b  ([$1b8a,A5],$4a), D0
00724C: E408                     lsr.b   #2, D0
00724E: 02400006                 andi.w  #$6, D0
007252: 303B0120FF70             move.w  (-$90,PC,D0.w), D0
007258: 35400032                 move.w  D0, ($32,A2)
00725C: 7201                     moveq   #$1, D1
00725E: 4841                     swap    D1
007260: 82C0                     divu.w  D0, D1
007262: 3E01                     move.w  D1, D7
007264: 47FAFF2C                 lea     (-$d4,PC) ; ($7192), A3
007268: 4847                     swap    D7
00726A: 3E1B                     move.w  (A3)+, D7
00726C: 426A0038                 clr.w   ($38,A2)
007270: BE6A0038                 cmp.w   ($38,A2), D7
007274: 6404                     bcc     $727a
007276: 544B                     addq.w  #2, A3
007278: 3E1B                     move.w  (A3)+, D7
00727A: 4847                     swap    D7
00727C: DF6A0038                 add.w   D7, ($38,A2)
007280: 4847                     swap    D7
007282: 4EBA09C0                 jsr     ($9c0,PC) ; ($7c44)
007286: 302A0032                 move.w  ($32,A2), D0
00728A: D16A000A                 add.w   D0, ($a,A2)
00728E: 6F38                     ble     $72c8
007290: 556A0032                 subq.w  #2, ($32,A2)
007294: 382A000A                 move.w  ($a,A2), D4
007298: 4EB845FA                 jsr     $45fa.w
00729C: 4EB84730                 jsr     $4730.w
0072A0: 4EBAFF2A                 jsr     (-$d6,PC) ; ($71cc)
0072A4: 4CAA000C0006             movem.w ($6,A2), D2-D3
0072AA: 4EB84580                 jsr     $4580.w
0072AE: 4EB84730                 jsr     $4730.w
0072B2: 7000                     moveq   #$0, D0
0072B4: 303C03D5                 move.w  #$3d5, D0
0072B8: 4EB83220                 jsr     $3220.w
0072BC: 3F3C0001                 move.w  #$1, -(A7)
0072C0: 4EB80974                 jsr     $974.w
0072C4: 544F                     addq.w  #2, A7
0072C6: 60A8                     bra     $7270
0072C8: 3F3C008E                 move.w  #$8e, -(A7)
0072CC: 4EB81886                 jsr     $1886.w
0072D0: 548F                     addq.l  #2, A7
0072D2: 544B                     addq.w  #2, A3
0072D4: 357C00B40038             move.w  #$b4, ($38,A2)
0072DA: 426A000A                 clr.w   ($a,A2)
0072DE: 426A0032                 clr.w   ($32,A2)
0072E2: 3E1B                     move.w  (A3)+, D7
0072E4: 5347                     subq.w  #1, D7
0072E6: 6E04                     bgt     $72ec
0072E8: 544B                     addq.w  #2, A3
0072EA: 3E1B                     move.w  (A3)+, D7
0072EC: 4EBA0956                 jsr     ($956,PC) ; ($7c44)
0072F0: 4EB84580                 jsr     $4580.w
0072F4: 4EB84730                 jsr     $4730.w
0072F8: 4EBAFED2                 jsr     (-$12e,PC) ; ($71cc)
0072FC: 3F3C0001                 move.w  #$1, -(A7)
007300: 4EB80974                 jsr     $974.w
007304: 544F                     addq.w  #2, A7
007306: 302A0030                 move.w  ($30,A2), D0
00730A: 5340                     subq.w  #1, D0
00730C: 6D04                     blt     $7312
00730E: 35400030                 move.w  D0, ($30,A2)
007312: 536A0038                 subq.w  #1, ($38,A2)
007316: 6ECC                     bgt     $72e4
007318: 426A0030                 clr.w   ($30,A2)
00731C: 356A002C002E             move.w  ($2c,A2), ($2e,A2)
007322: 0212009F                 andi.b  #$9f, (A2)
007326: 50EA003C                 st      ($3c,A2)
00732A: 47FAFE7E                 lea     (-$182,PC) ; ($71aa), A3
00732E: 3E1B                     move.w  (A3)+, D7
007330: 5347                     subq.w  #1, D7
007332: 6E1C                     bgt     $7350
007334: 544B                     addq.w  #2, A3
007336: 3E1B                     move.w  (A3)+, D7
007338: 6700FC6E                 beq     $6fa8
00733C: 6A12                     bpl     $7350
00733E: 4887                     ext.w   D7
007340: 4879000070E0             pea     $70e0.l
007346: 4EB80B7E                 jsr     $b7e.w
00734A: 584F                     addq.w  #4, A7
00734C: 51ED0150                 sf      ($150,A5)
007350: 4EBA08F2                 jsr     ($8f2,PC) ; ($7c44)
007354: 4EB84580                 jsr     $4580.w
007358: 4EB84730                 jsr     $4730.w
00735C: 7000                     moveq   #$0, D0
00735E: 302DFC48                 move.w  (-$3b8,A5), D0
007362: D040                     add.w   D0, D0
007364: 2205                     move.l  D5, D1
007366: 4841                     swap    D1
007368: D041                     add.w   D1, D0
00736A: 303B0120FE1A             move.w  (-$1e6,PC,D0.w), D0
007370: D053                     add.w   (A3), D0
007372: D045                     add.w   D5, D0
007374: 4EBA0860                 jsr     ($860,PC) ; ($7bd6)
007378: 3F3C0001                 move.w  #$1, -(A7)
00737C: 4EB80974                 jsr     $974.w
007380: 544F                     addq.w  #2, A7
007382: 60AC                     bra     $7330

; Code interval begins at 0x00738a
00738A: 50ED0150                 st      ($150,A5)
00738E: 0C35002001621B8A004A     cmpi.b  #$20, ([$1b8a,A5],$4a)
007398: 6E00012A                 bgt     $74c4
00739C: 082D00003B48             btst    #$0, ($3b48,A5)
0073A2: 66000120                 bne     $74c4
0073A6: 3F3C0080                 move.w  #$80, -(A7)
0073AA: 4EB81886                 jsr     $1886.w
0073AE: 548F                     addq.l  #2, A7
0073B0: 3E2A0026                 move.w  ($26,A2), D7
0073B4: 0C470020                 cmpi.w  #$20, D7
0073B8: 6A02                     bpl     $73bc
0073BA: 7E20                     moveq   #$20, D7
0073BC: DE47                     add.w   D7, D7
0073BE: 426A0038                 clr.w   ($38,A2)
0073C2: 426A0030                 clr.w   ($30,A2)
0073C6: 4CAA000C0006             movem.w ($6,A2), D2-D3
0073CC: 4EB84580                 jsr     $4580.w
0073D0: 4EB84730                 jsr     $4730.w
0073D4: 7000                     moveq   #$0, D0
0073D6: 302DFC48                 move.w  (-$3b8,A5), D0
0073DA: 303B02A8                 move.w  (-$58,PC,D0.w*2), D0
0073DE: 7200                     moveq   #$0, D1
0073E0: 122A0038                 move.b  ($38,A2), D1
0073E4: 02010007                 andi.b  #$7, D1
0073E8: D001                     add.b   D1, D0
0073EA: 4EBA07EA                 jsr     ($7ea,PC) ; ($7bd6)
0073EE: 3F3C0001                 move.w  #$1, -(A7)
0073F2: 4EB80974                 jsr     $974.w
0073F6: 544F                     addq.w  #2, A7
0073F8: DF6A0038                 add.w   D7, ($38,A2)
0073FC: 5347                     subq.w  #1, D7
0073FE: 0C470018                 cmpi.w  #$18, D7
007402: 6CC2                     bge     $73c6
007404: 7A06                     moveq   #$6, D5
007406: 426A000A                 clr.w   ($a,A2)
00740A: 35450030                 move.w  D5, ($30,A2)
00740E: 4845                     swap    D5
007410: 122A0038                 move.b  ($38,A2), D1
007414: 5301                     subq.b  #1, D1
007416: 02410006                 andi.w  #$6, D1
00741A: 3001                     move.w  D1, D0
00741C: C0FC0006                 mulu.w  #$6, D0
007420: E248                     lsr.w   #1, D0
007422: 3A00                     move.w  D0, D5
007424: EB49                     lsl.w   #5, D1
007426: 3541002C                 move.w  D1, ($2c,A2)
00742A: 06010080                 addi.b  #-$80, D1
00742E: 3541002E                 move.w  D1, ($2e,A2)
007432: 7010                     moveq   #$10, D0
007434: 6000FE22                 bra     $7258

; Code interval begins at 0x0074c4
0074C4: 3F3C0094                 move.w  #$94, -(A7)
0074C8: 4EB81886                 jsr     $1886.w
0074CC: 548F                     addq.l  #2, A7
0074CE: 47FAFF6E                 lea     (-$92,PC) ; ($743e), A3
0074D2: 3E1B                     move.w  (A3)+, D7
0074D4: 5347                     subq.w  #1, D7
0074D6: 6E06                     bgt     $74de
0074D8: 544B                     addq.w  #2, A3
0074DA: 3E1B                     move.w  (A3)+, D7
0074DC: 6734                     beq     $7512
0074DE: 4CAA000C0006             movem.w ($6,A2), D2-D3
0074E4: 4EB84580                 jsr     $4580.w
0074E8: 4EB84730                 jsr     $4730.w
0074EC: 7000                     moveq   #$0, D0
0074EE: 302DFC48                 move.w  (-$3b8,A5), D0
0074F2: 303B0320FF44             move.w  (-$bc,PC,D0.w*2), D0
0074F8: D053                     add.w   (A3), D0
0074FA: 4EBA06DA                 jsr     ($6da,PC) ; ($7bd6)
0074FE: 0640000F                 addi.w  #$f, D0
007502: 4EBA06D2                 jsr     ($6d2,PC) ; ($7bd6)
007506: 3F3C0001                 move.w  #$1, -(A7)
00750A: 4EB80974                 jsr     $974.w
00750E: 544F                     addq.w  #2, A7
007510: 60C2                     bra     $74d4
007512: 303C00C0                 move.w  #$c0, D0
007516: 3540002C                 move.w  D0, ($2c,A2)
00751A: 7A12                     moveq   #$12, D5
00751C: 6000FDFA                 bra     $7318

; ROM DATA 0x007192..0x0071aa exclusive: Unsignedphase thresholds8000,d000,ffff withairposes0,1,2; following groundduration/posepairs2/3,2/4,7fff/5
; SHA256 a589ff2ec2e951493d356efaba74441127455b8483500d2de58033b4405dea03
007192: 80000000D0000001FFFF000200020003 dc.w $8000, $0000, $D000, $0001, $FFFF, $0002, $0002, $0003
0071A2: 000200047FFF0005                 dc.w $0002, $0004, $7FFF, $0005

; ROM DATA 0x0071aa..0x0071c4 exclusive: Getupduration/posepairs8/0,6/1,6/2,6/3,6/4,8006/5,0; negative8006 registers70e0 andEXT.W lowbyte6
; SHA256 74fd55d781026a33026e33d2922a9249200a0fddbe039c122909d35dfb054972
0071AA: 00080000000600010006000200060003 dc.w $0008, $0000, $0006, $0001, $0006, $0002, $0006, $0003
0071BA: 00060004800600050000             dc.w $0006, $0004, $8006, $0005, $0000

; ROM DATA 0x0071c4..0x0071cc exclusive: Verticallaunch velocities32,37,42,48 indexedbyowner+4a bits3..4
; SHA256 715a125ba306719bb42cabe8e89027d88b5e59c4dd1a9163324f44b1d94926b1
0071C4: 00200025002A0030                 dc.w $0020, $0025, $002A, $0030

; ROM DATA 0x007384..0x00738a exclusive: SpinLOD bases2495,25d9,25d9; ADD.B phasehighbyte&7 preservesbasehighbyte
; SHA256 18de6e822407438de061b4c62420570bff920bae232215be9df4ef678c55cfec
007384: 249525D925D9                     dc.w $2495, $25D9, $25D9

; ROM DATA 0x007438..0x00743e exclusive: AlternatepairedimageLOD bases25e1,25e1,25e1; secondimage+15
; SHA256 5b73a2641d607365152b9ccbbc06deff5232e059926a916f59f93b1b1e833bcd
007438: 25E125E125E1                     dc.w $25E1, $25E1, $25E1

; ROM DATA 0x00743e..0x0074c4 exclusive: Alternatecount/posepairs: repeated0..11 then12..14; final120/12; zero terminator
; SHA256 88b5f65337aa9d7969f3446985d4e285120af521f4a3328232204562d760baac
00743E: 00040000000400010004000200040000 dc.w $0004, $0000, $0004, $0001, $0004, $0002, $0004, $0000
00744E: 00040001000400020004000300040004 dc.w $0004, $0001, $0004, $0002, $0004, $0003, $0004, $0004
00745E: 00040005000400030004000400040005 dc.w $0004, $0005, $0004, $0003, $0004, $0004, $0004, $0005
00746E: 00040006000400070004000800040006 dc.w $0004, $0006, $0004, $0007, $0004, $0008, $0004, $0006
00747E: 0004000700040008000400090004000A dc.w $0004, $0007, $0004, $0008, $0004, $0009, $0004, $000A
00748E: 0004000B000400090004000A0004000B dc.w $0004, $000B, $0004, $0009, $0004, $000A, $0004, $000B
00749E: 000A000C000A000D000A000E000A000D dc.w $000A, $000C, $000A, $000D, $000A, $000E, $000A, $000D
0074AE: 0010000C0010000D0010000E0010000D dc.w $0010, $000C, $0010, $000D, $0010, $000E, $0010, $000D
0074BE: 0078000C0000                     dc.w $0078, $000C, $0000
