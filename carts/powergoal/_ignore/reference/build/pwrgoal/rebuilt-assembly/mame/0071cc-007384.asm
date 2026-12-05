0071CC: 4EBA 0A3A           jsr     ($a3a,PC) ; ($7c08)
0071D0: 7000                moveq   #$0, D0
0071D2: 302D FC48           move.w  (-$3b8,A5), D0
0071D6: D040                add.w   D0, D0
0071D8: 2205                move.l  D5, D1
0071DA: 4841                swap    D1
0071DC: D041                add.w   D1, D0
0071DE: 303B 009A           move.w  (-$66,PC,D0.w), D0
0071E2: D053                add.w   (A3), D0
0071E4: D045                add.w   D5, D0
0071E6: 4EFA 09EE           jmp     ($9ee,PC) ; ($7bd6)
0071EA: 50ED 0150           st      ($150,A5)
0071EE: 426A 000A           clr.w   ($a,A2)
0071F2: 426A 0032           clr.w   ($32,A2)
0071F6: 302A 0026           move.w  ($26,A2), D0
0071FA: E448                lsr.w   #2, D0
0071FC: 0C40 0008           cmpi.w  #$8, D0
007200: 6C02                bge     $7204
007202: 7008                moveq   #$8, D0
007204: 3540 0030           move.w  D0, ($30,A2)
007208: 302A 0024           move.w  ($24,A2), D0
00720C: 3200                move.w  D0, D1
00720E: 902A 002F           sub.b   ($2f,A2), D0
007212: 6A06                bpl     $721a
007214: 4400                neg.b   D0
007216: 6802                bvc     $721a
007218: 4200                clr.b   D0
00721A: 7A00                moveq   #$0, D5
00721C: 0C00 0040           cmpi.b  #$40, D0
007220: 6D08                blt     $722a
007222: 103C 0080           move.b  #$80, D0
007226: 7A06                moveq   #$6, D5
007228: 6002                bra     $722c
00722A: 7000                moveq   #$0, D0
00722C: 4845                swap    D5
00722E: 3541 002E           move.w  D1, ($2e,A2)
007232: 9200                sub.b   D0, D1
007234: 3541 002C           move.w  D1, ($2c,A2)
007238: 0601 0020           addi.b  #$20, D1
00723C: EC09                lsr.b   #6, D1
00723E: C2FC 0006           mulu.w  #$6, D1
007242: 3A01                move.w  D1, D5
007244: 1035 0162 1B8A 004A move.b  ([$1b8a,A5],$4a), D0
00724C: E408                lsr.b   #2, D0
00724E: 0240 0006           andi.w  #$6, D0
007252: 303B 0120 FF70      move.w  (-$90,PC,D0.w), D0
007258: 3540 0032           move.w  D0, ($32,A2)
00725C: 7201                moveq   #$1, D1
00725E: 4841                swap    D1
007260: 82C0                divu.w  D0, D1
007262: 3E01                move.w  D1, D7
007264: 47FA FF2C           lea     (-$d4,PC) ; ($7192), A3
007268: 4847                swap    D7
00726A: 3E1B                move.w  (A3)+, D7
00726C: 426A 0038           clr.w   ($38,A2)
007270: BE6A 0038           cmp.w   ($38,A2), D7
007274: 6404                bcc     $727a
007276: 544B                addq.w  #2, A3
007278: 3E1B                move.w  (A3)+, D7
00727A: 4847                swap    D7
00727C: DF6A 0038           add.w   D7, ($38,A2)
007280: 4847                swap    D7
007282: 4EBA 09C0           jsr     ($9c0,PC) ; ($7c44)
007286: 302A 0032           move.w  ($32,A2), D0
00728A: D16A 000A           add.w   D0, ($a,A2)
00728E: 6F38                ble     $72c8
007290: 556A 0032           subq.w  #2, ($32,A2)
007294: 382A 000A           move.w  ($a,A2), D4
007298: 4EB8 45FA           jsr     $45fa.w
00729C: 4EB8 4730           jsr     $4730.w
0072A0: 4EBA FF2A           jsr     (-$d6,PC) ; ($71cc)
0072A4: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
0072AA: 4EB8 4580           jsr     $4580.w
0072AE: 4EB8 4730           jsr     $4730.w
0072B2: 7000                moveq   #$0, D0
0072B4: 303C 03D5           move.w  #$3d5, D0
0072B8: 4EB8 3220           jsr     $3220.w
0072BC: 3F3C 0001           move.w  #$1, -(A7)
0072C0: 4EB8 0974           jsr     $974.w
0072C4: 544F                addq.w  #2, A7
0072C6: 60A8                bra     $7270
0072C8: 3F3C 008E           move.w  #$8e, -(A7)
0072CC: 4EB8 1886           jsr     $1886.w
0072D0: 548F                addq.l  #2, A7
0072D2: 544B                addq.w  #2, A3
0072D4: 357C 00B4 0038      move.w  #$b4, ($38,A2)
0072DA: 426A 000A           clr.w   ($a,A2)
0072DE: 426A 0032           clr.w   ($32,A2)
0072E2: 3E1B                move.w  (A3)+, D7
0072E4: 5347                subq.w  #1, D7
0072E6: 6E04                bgt     $72ec
0072E8: 544B                addq.w  #2, A3
0072EA: 3E1B                move.w  (A3)+, D7
0072EC: 4EBA 0956           jsr     ($956,PC) ; ($7c44)
0072F0: 4EB8 4580           jsr     $4580.w
0072F4: 4EB8 4730           jsr     $4730.w
0072F8: 4EBA FED2           jsr     (-$12e,PC) ; ($71cc)
0072FC: 3F3C 0001           move.w  #$1, -(A7)
007300: 4EB8 0974           jsr     $974.w
007304: 544F                addq.w  #2, A7
007306: 302A 0030           move.w  ($30,A2), D0
00730A: 5340                subq.w  #1, D0
00730C: 6D04                blt     $7312
00730E: 3540 0030           move.w  D0, ($30,A2)
007312: 536A 0038           subq.w  #1, ($38,A2)
007316: 6ECC                bgt     $72e4
007318: 426A 0030           clr.w   ($30,A2)
00731C: 356A 002C 002E      move.w  ($2c,A2), ($2e,A2)
007322: 0212 009F           andi.b  #$9f, (A2)
007326: 50EA 003C           st      ($3c,A2)
00732A: 47FA FE7E           lea     (-$182,PC) ; ($71aa), A3
00732E: 3E1B                move.w  (A3)+, D7
007330: 5347                subq.w  #1, D7
007332: 6E1C                bgt     $7350
007334: 544B                addq.w  #2, A3
007336: 3E1B                move.w  (A3)+, D7
007338: 6700 FC6E           beq     $6fa8
00733C: 6A12                bpl     $7350
00733E: 4887                ext.w   D7
007340: 4879 0000 70E0      pea     $70e0.l
007346: 4EB8 0B7E           jsr     $b7e.w
00734A: 584F                addq.w  #4, A7
00734C: 51ED 0150           sf      ($150,A5)
007350: 4EBA 08F2           jsr     ($8f2,PC) ; ($7c44)
007354: 4EB8 4580           jsr     $4580.w
007358: 4EB8 4730           jsr     $4730.w
00735C: 7000                moveq   #$0, D0
00735E: 302D FC48           move.w  (-$3b8,A5), D0
007362: D040                add.w   D0, D0
007364: 2205                move.l  D5, D1
007366: 4841                swap    D1
007368: D041                add.w   D1, D0
00736A: 303B 0120 FE1A      move.w  (-$1e6,PC,D0.w), D0
007370: D053                add.w   (A3), D0
007372: D045                add.w   D5, D0
007374: 4EBA 0860           jsr     ($860,PC) ; ($7bd6)
007378: 3F3C 0001           move.w  #$1, -(A7)
00737C: 4EB8 0974           jsr     $974.w
007380: 544F                addq.w  #2, A7
007382: 60AC                bra     $7330
