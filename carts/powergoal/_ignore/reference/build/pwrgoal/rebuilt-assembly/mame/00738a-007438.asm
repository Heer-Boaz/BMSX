00738A: 50ED 0150                st      ($150,A5)
00738E: 0C35 0020 0162 1B8A 004A cmpi.b  #$20, ([$1b8a,A5],$4a)
007398: 6E00 012A                bgt     $74c4
00739C: 082D 0000 3B48           btst    #$0, ($3b48,A5)
0073A2: 6600 0120                bne     $74c4
0073A6: 3F3C 0080                move.w  #$80, -(A7)
0073AA: 4EB8 1886                jsr     $1886.w
0073AE: 548F                     addq.l  #2, A7
0073B0: 3E2A 0026                move.w  ($26,A2), D7
0073B4: 0C47 0020                cmpi.w  #$20, D7
0073B8: 6A02                     bpl     $73bc
0073BA: 7E20                     moveq   #$20, D7
0073BC: DE47                     add.w   D7, D7
0073BE: 426A 0038                clr.w   ($38,A2)
0073C2: 426A 0030                clr.w   ($30,A2)
0073C6: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
0073CC: 4EB8 4580                jsr     $4580.w
0073D0: 4EB8 4730                jsr     $4730.w
0073D4: 7000                     moveq   #$0, D0
0073D6: 302D FC48                move.w  (-$3b8,A5), D0
0073DA: 303B 02A8                move.w  (-$58,PC,D0.w*2), D0
0073DE: 7200                     moveq   #$0, D1
0073E0: 122A 0038                move.b  ($38,A2), D1
0073E4: 0201 0007                andi.b  #$7, D1
0073E8: D001                     add.b   D1, D0
0073EA: 4EBA 07EA                jsr     ($7ea,PC) ; ($7bd6)
0073EE: 3F3C 0001                move.w  #$1, -(A7)
0073F2: 4EB8 0974                jsr     $974.w
0073F6: 544F                     addq.w  #2, A7
0073F8: DF6A 0038                add.w   D7, ($38,A2)
0073FC: 5347                     subq.w  #1, D7
0073FE: 0C47 0018                cmpi.w  #$18, D7
007402: 6CC2                     bge     $73c6
007404: 7A06                     moveq   #$6, D5
007406: 426A 000A                clr.w   ($a,A2)
00740A: 3545 0030                move.w  D5, ($30,A2)
00740E: 4845                     swap    D5
007410: 122A 0038                move.b  ($38,A2), D1
007414: 5301                     subq.b  #1, D1
007416: 0241 0006                andi.w  #$6, D1
00741A: 3001                     move.w  D1, D0
00741C: C0FC 0006                mulu.w  #$6, D0
007420: E248                     lsr.w   #1, D0
007422: 3A00                     move.w  D0, D5
007424: EB49                     lsl.w   #5, D1
007426: 3541 002C                move.w  D1, ($2c,A2)
00742A: 0601 0080                addi.b  #-$80, D1
00742E: 3541 002E                move.w  D1, ($2e,A2)
007432: 7010                     moveq   #$10, D0
007434: 6000 FE22                bra     $7258
