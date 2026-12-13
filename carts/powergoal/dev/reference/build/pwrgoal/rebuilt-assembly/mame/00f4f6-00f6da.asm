00F4F6: 302D 39CA           move.w  ($39ca,A5), D0
00F4FA: D06D 3A4A           add.w   ($3a4a,A5), D0
00F4FE: 5340                subq.w  #1, D0
00F500: 6606                bne     $f508
00F502: 3B7C 00BE 0786      move.w  #$be, ($786,A5)
00F508: 4A2D 06ED           tst.b   ($6ed,A5)
00F50C: 6706                beq     $f514
00F50E: 3B7C 00BE 0786      move.w  #$be, ($786,A5)
00F514: 4A2D 06EC           tst.b   ($6ec,A5)
00F518: 6706                beq     $f520
00F51A: 3B7C 00BA 0786      move.w  #$ba, ($786,A5)
00F520: 3F3C 000F           move.w  #$f, -(A7)
00F524: 4EB8 0974           jsr     $974.w
00F528: 544F                addq.w  #2, A7
00F52A: 3F2D 0786           move.w  ($786,A5), -(A7)
00F52E: 4EB8 1886           jsr     $1886.w
00F532: 548F                addq.l  #2, A7
00F534: 4EF8 0B18           jmp     $b18.w
00F538: 3F3C 0001           move.w  #$1, -(A7)
00F53C: 4EB8 0974           jsr     $974.w
00F540: 544F                addq.w  #2, A7
00F542: 3F3C 00B1           move.w  #$b1, -(A7)
00F546: 4EB8 1886           jsr     $1886.w
00F54A: 548F                addq.l  #2, A7
00F54C: 4EF8 0B18           jmp     $b18.w
00F550: 4879 0001 68D6      pea     $168d6.l
00F556: 4EB8 0B7E           jsr     $b7e.w
00F55A: 584F                addq.w  #4, A7
00F55C: 4EB8 6E68           jsr     $6e68.w
00F560: 2F3C 0000 F4F6      move.l  #$f4f6, -(A7)
00F566: 3F3C 0007           move.w  #$7, -(A7)
00F56A: 4EB8 0A8A           jsr     $a8a.w
00F56E: 5C4F                addq.w  #6, A7
00F570: 4CAA 000C 0006      movem.w ($6,A2), D2-D3
00F576: 4EB8 4580           jsr     $4580.w
00F57A: 3202                move.w  D2, D1
00F57C: 0641 0120           addi.w  #$120, D1
00F580: 0C41 0240           cmpi.w  #$240, D1
00F584: 6446                bcc     $f5cc
00F586: 302D E860           move.w  (-$17a0,A5), D0
00F58A: 0240 0078           andi.w  #$78, D0
00F58E: 47FB 0120 FEE6      lea     (-$11a,PC,D0.w), A3
00F594: 2E1B                move.l  (A3)+, D7
00F596: 7A00                moveq   #$0, D5
00F598: 3A2A 0020           move.w  ($20,A2), D5
00F59C: 0812 0000           btst    #$0, (A2)
00F5A0: 6706                beq     $f5a8
00F5A2: 08C5 000F           bset    #$f, D5
00F5A6: 4447                neg.w   D7
00F5A8: 4845                swap    D5
00F5AA: 302D 39CA           move.w  ($39ca,A5), D0
00F5AE: 322D 3A4A           move.w  ($3a4a,A5), D1
00F5B2: 4A85                tst.l   D5
00F5B4: 6A02                bpl     $f5b8
00F5B6: C141                exg     D0, D1
00F5B8: 9041                sub.w   D1, D0
00F5BA: 265B                movea.l (A3)+, A3
00F5BC: 4EB8 1FBE           jsr     $1fbe.w
00F5C0: C0DB                mulu.w  (A3)+, D0
00F5C2: 4840                swap    D0
00F5C4: 47F3 0200           lea     (A3,D0.w*2), A3
00F5C8: D6D3                adda.w  (A3), A3
00F5CA: 4ED3                jmp     (A3)
00F5CC: 3F3C 0001           move.w  #$1, -(A7)
00F5D0: 4EB8 0974           jsr     $974.w
00F5D4: 544F                addq.w  #2, A7
00F5D6: 6098                bra     $f570
00F5D8: 7E27                moveq   #$27, D7
00F5DA: 4EBA 169E           jsr     ($169e,PC) ; ($10c7a)
00F5DE: 4EBA 179C           jsr     ($179c,PC) ; ($10d7c)
00F5E2: 3F3C 0001           move.w  #$1, -(A7)
00F5E6: 4EB8 0974           jsr     $974.w
00F5EA: 544F                addq.w  #2, A7
00F5EC: 51CF FFEC           dbra    D7, $f5da
00F5F0: 4EBA DE30           jsr     (-$21d0,PC) ; ($d422)
00F5F4: 3F3C 00B8           move.w  #$b8, -(A7)
00F5F8: 4EB8 1A4E           jsr     $1a4e.w
00F5FC: 548F                addq.l  #2, A7
00F5FE: 3F3C 00BE           move.w  #$be, -(A7)
00F602: 4EB8 1A4E           jsr     $1a4e.w
00F606: 548F                addq.l  #2, A7
00F608: 3F3C 00BA           move.w  #$ba, -(A7)
00F60C: 4EB8 1A4E           jsr     $1a4e.w
00F610: 548F                addq.l  #2, A7
00F612: 2F3C 0000 F538      move.l  #$f538, -(A7)
00F618: 3F3C 0007           move.w  #$7, -(A7)
00F61C: 4EB8 0A8A           jsr     $a8a.w
00F620: 5C4F                addq.w  #6, A7
00F622: 2B7C 0041 3B48 012A move.l  #$413b48, ($12a,A5)
00F62A: 08ED 0007 013E      bset    #$7, ($13e,A5)
00F630: 51ED 06EB           sf      ($6eb,A5)
00F634: 3B7C 0000 3B4E      move.w  #$0, ($3b4e,A5)
00F63A: 3B7C 1000 3B50      move.w  #$1000, ($3b50,A5)
00F640: 426D 3B52           clr.w   ($3b52,A5)
00F644: 426D 3B6A           clr.w   ($3b6a,A5)
00F648: 42AD 3B74           clr.l   ($3b74,A5)
00F64C: 2F3C 0000 F694      move.l  #$f694, -(A7)
00F652: 3F3C 0007           move.w  #$7, -(A7)
00F656: 4EB8 0AF8           jsr     $af8.w
00F65A: 5C4F                addq.w  #6, A7
00F65C: 51ED 23C2           sf      ($23c2,A5)
00F660: 2F3C 0000 F682      move.l  #$f682, -(A7)
00F666: 3F3C 0007           move.w  #$7, -(A7)
00F66A: 4EB8 0AF8           jsr     $af8.w
00F66E: 5C4F                addq.w  #6, A7
00F670: 303C 000D           move.w  #$d, D0
00F674: 4EBA 11F8           jsr     ($11f8,PC) ; ($1086e)
00F678: 357C 000D 003E      move.w  #$d, ($3e,A2)
00F67E: 4EFA 0F88           jmp     ($f88,PC) ; ($10608)
00F682: 3F3C 003C           move.w  #$3c, -(A7)
00F686: 4EB8 0974           jsr     $974.w
00F68A: 544F                addq.w  #2, A7
00F68C: 4EB8 6EA0           jsr     $6ea0.w
00F690: 4EF8 0B18           jmp     $b18.w
00F694: 08ED 0007 3AC8      bset    #$7, ($3ac8,A5)
00F69A: 3F3C 0024           move.w  #$24, -(A7)
00F69E: 4EB8 0B8A           jsr     $b8a.w
00F6A2: 544F                addq.w  #2, A7
00F6A4: 640C                bcc     $f6b2
00F6A6: 3F3C 0001           move.w  #$1, -(A7)
00F6AA: 4EB8 0974           jsr     $974.w
00F6AE: 544F                addq.w  #2, A7
00F6B0: 60E2                bra     $f694
00F6B2: 4EF8 0B18           jmp     $b18.w
00F6B6: 51ED 07A1           sf      ($7a1,A5)
00F6BA: 302D 39CA           move.w  ($39ca,A5), D0
00F6BE: 6718                beq     $f6d8
00F6C0: 322D 3A4A           move.w  ($3a4a,A5), D1
00F6C4: 6712                beq     $f6d8
00F6C6: 0812 0000           btst    #$0, (A2)
00F6CA: 6702                beq     $f6ce
00F6CC: C141                exg     D0, D1
00F6CE: 9041                sub.w   D1, D0
00F6D0: 6304                bls     $f6d6
00F6D2: 5540                subq.w  #2, D0
00F6D4: 6002                bra     $f6d8
00F6D6: 70FF                moveq   #-$1, D0
00F6D8: 4E75                rts
