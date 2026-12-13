0303BA: 48E7 3F00           movem.l D2-D7, -(A7)
0303BE: 3C00                move.w  D0, D6
0303C0: 3A2A 0006           move.w  ($6,A2), D5
0303C4: 4A32 0162 0066 0017 tst.b   ([$66,A2],$17)
0303CC: 6708                beq     $303d6
0303CE: 4400                neg.b   D0
0303D0: 0600 0080           addi.b  #-$80, D0
0303D4: 6002                bra     $303d8
0303D6: 4445                neg.w   D5
0303D8: 0C00 0050           cmpi.b  #$50, D0
0303DC: 657A                bcs     $30458
0303DE: 0C00 00B0           cmpi.b  #-$50, D0
0303E2: 6274                bhi     $30458
0303E4: 0645 E400           addi.w  #-$1c00, D5
0303E8: 6A6E                bpl     $30458
0303EA: 0C45 F600           cmpi.w  #-$a00, D5
0303EE: 6D68                blt     $30458
0303F0: 3800                move.w  D0, D4
0303F2: 3E05                move.w  D5, D7
0303F4: E047                asr.w   #8, D7
0303F6: 3005                move.w  D5, D0
0303F8: 323C 0D0A           move.w  #$d0a, D1
0303FC: 926A 0008           sub.w   ($8,A2), D1
030400: 4EB9 0002 BC3A      jsr     $2bc3a.l
030406: 3204                move.w  D4, D1
030408: 9200                sub.b   D0, D1
03040A: 3407                move.w  D7, D2
03040C: 0602 001B           addi.b  #$1b, D2
030410: B202                cmp.b   D2, D1
030412: 620C                bhi     $30420
030414: 122D E860           move.b  (-$17a0,A5), D1
030418: 0201 0003           andi.b  #$3, D1
03041C: 4401                neg.b   D1
03041E: 6024                bra     $30444
030420: 3005                move.w  D5, D0
030422: 323C 12F6           move.w  #$12f6, D1
030426: 926A 0008           sub.w   ($8,A2), D1
03042A: 4EB9 0002 BC3A      jsr     $2bc3a.l
030430: 9800                sub.b   D0, D4
030432: 4407                neg.b   D7
030434: 0407 001B           subi.b  #$1b, D7
030438: B807                cmp.b   D7, D4
03043A: 651C                bcs     $30458
03043C: 122D E860           move.b  (-$17a0,A5), D1
030440: 0201 0003           andi.b  #$3, D1
030444: D001                add.b   D1, D0
030446: 4A32 0162 0066 0017 tst.b   ([$66,A2],$17)
03044E: 670A                beq     $3045a
030450: 4400                neg.b   D0
030452: 0600 0080           addi.b  #-$80, D0
030456: 6002                bra     $3045a
030458: 3006                move.w  D6, D0
03045A: 4CDF 00FC           movem.l (A7)+, D2-D7
03045E: 4E75                rts
030460: 0C6D 0003 0090      cmpi.w  #$3, ($90,A5)
030466: 6716                beq     $3047e
030468: 0C6D 0004 0090      cmpi.w  #$4, ($90,A5)
03046E: 6740                beq     $304b0
030470: 0C6D 0005 0090      cmpi.w  #$5, ($90,A5)
030476: 6700 0086           beq     $304fe
03047A: 6000 00AC           bra     $30528
03047E: 0812 0000           btst    #$0, (A2)
030482: 6608                bne     $3048c
030484: 4CAD 0003 3BCC      movem.w ($3bcc,A5), D0-D1
03048A: 6006                bra     $30492
03048C: 4CAD 0003 3BD0      movem.w ($3bd0,A5), D0-D1
030492: 142D E860           move.b  (-$17a0,A5), D2
030496: E802                asr.b   #4, D2
030498: D002                add.b   D2, D0
03049A: 0C41 1200           cmpi.w  #$1200, D1
03049E: 6304                bls     $304a4
0304A0: 323C 1200           move.w  #$1200, D1
0304A4: 142D E861           move.b  (-$179f,A5), D2
0304A8: 4882                ext.w   D2
0304AA: D442                add.w   D2, D2
0304AC: D242                add.w   D2, D1
0304AE: 4E75                rts
0304B0: 0C6D 0002 06D6      cmpi.w  #$2, ($6d6,A5)
0304B6: 6746                beq     $304fe
0304B8: 0C6D 0001 06D6      cmpi.w  #$1, ($6d6,A5)
0304BE: 6668                bne     $30528
0304C0: 302D 8114           move.w  (-$7eec,A5), D0
0304C4: 0240 0003           andi.w  #$3, D0
0304C8: 675E                beq     $30528
0304CA: 7000                moveq   #$0, D0
0304CC: 4A6D 3B4E           tst.w   ($3b4e,A5)
0304D0: 6A02                bpl     $304d4
0304D2: 5240                addq.w  #1, D0
0304D4: 0C6D 1000 3B50      cmpi.w  #$1000, ($3b50,A5)
0304DA: 6E02                bgt     $304de
0304DC: 5440                addq.w  #2, D0
0304DE: 103B 0120 001A      move.b  ($1a,PC,D0.w), D0
0304E4: 142D E860           move.b  (-$17a0,A5), D2
0304E8: E802                asr.b   #4, D2
0304EA: D002                add.b   D2, D0
0304EC: 122D E861           move.b  (-$179f,A5), D1
0304F0: 4881                ext.w   D1
0304F2: E741                asl.w   #3, D1
0304F4: 0641 0F00           addi.w  #$f00, D1
0304F8: 4E75                rts
