04324C: 4879 0004 326C           pea     $4326c.l
043252: 4EB8 0B7E                jsr     $b7e.w
043256: 584F                     addq.w  #4, A7
043258: 245F                     movea.l (A7)+, A2
04325A: 3B7C FFFF 23C2           move.w  #$ffff, ($23c2,A5)
043260: 3F3C 0001                move.w  #$1, -(A7)
043264: 4EB8 0974                jsr     $974.w
043268: 544F                     addq.w  #2, A7
04326A: 60F4                     bra     $43260
04326C: 4FEF FFEE                lea     (-$12,A7), A7
043270: 4DD7                     lea     (A7), A6
043272: 0C6A 0009 003E           cmpi.w  #$9, ($3e,A2)
043278: 6652                     bne     $432cc
04327A: 2CBC 0061 04AC           move.l  #$6104ac, (A6)
043280: 3B7C 0008 8124           move.w  #$8, (-$7edc,A5)
043286: 41ED 811C                lea     (-$7ee4,A5), A0
04328A: 2D48 0004                move.l  A0, ($4,A6)
04328E: 3C3C 0012                move.w  #$12, D6
043292: 3D46 0008                move.w  D6, ($8,A6)
043296: 3D46 000A                move.w  D6, ($a,A6)
04329A: 3D7C 0001 000C           move.w  #$1, ($c,A6)
0432A0: 3D46 000E                move.w  D6, ($e,A6)
0432A4: 3D7C 00AB 0010           move.w  #$ab, ($10,A6)
0432AA: 49FA FF94                lea     (-$6c,PC) ; ($43240), A4
0432AE: 41ED 06C4                lea     ($6c4,A5), A0
0432B2: 0812 0000                btst    #$0, (A2)
0432B6: 6702                     beq     $432ba
0432B8: 5248                     addq.w  #1, A0
0432BA: 1010                     move.b  (A0), D0
0432BC: 4880                     ext.w   D0
0432BE: E208                     lsr.b   #1, D0
0432C0: 267B 0520 FF6A           movea.l (-$96,PC,D0.w*4), A3
0432C6: 3E2A 002C                move.w  ($2c,A2), D7
0432CA: 6072                     bra     $4333e
0432CC: 0C6A 0001 003E           cmpi.w  #$1, ($3e,A2)
0432D2: 6654                     bne     $43328
0432D4: 41F9 0061 04BC           lea     $6104bc.l, A0
0432DA: 43ED 8124                lea     (-$7edc,A5), A1
0432DE: 32BC 0008                move.w  #$8, (A1)
0432E2: 426D 811C                clr.w   (-$7ee4,A5)
0432E6: 2D49 0004                move.l  A1, ($4,A6)
0432EA: 303C 000F                move.w  #$f, D0
0432EE: 3D40 0008                move.w  D0, ($8,A6)
0432F2: 3D40 000A                move.w  D0, ($a,A6)
0432F6: 72FF                     moveq   #-$1, D1
0432F8: 343C FFF1                move.w  #$fff1, D2
0432FC: 363C FF88                move.w  #$ff88, D3
043300: 0812 0000                btst    #$0, (A2)
043304: 670A                     beq     $43310
043306: 41E8 FFE0                lea     (-$20,A0), A0
04330A: 4441                     neg.w   D1
04330C: 4442                     neg.w   D2
04330E: 4443                     neg.w   D3
043310: 2C88                     move.l  A0, (A6)
043312: 5043                     addq.w  #8, D3
043314: 48AE 000E 000C           movem.w D1-D3, ($c,A6)
04331A: 49FA FF2A                lea     (-$d6,PC) ; ($43246), A4
04331E: 267A FF18                movea.l (-$e8,PC) ; ($43238), A3
043322: 3E2A 0030                move.w  ($30,A2), D7
043326: 6016                     bra     $4333e
043328: 3F3C 002B                move.w  #$2b, -(A7)
04332C: 4EB8 0B8A                jsr     $b8a.w
043330: 544F                     addq.w  #2, A7
043332: 426D 8124                clr.w   (-$7edc,A5)
043336: 426D 811C                clr.w   (-$7ee4,A5)
04333A: 4EF8 0B18                jmp     $b18.w
04333E: 4847                     swap    D7
043340: 4247                     clr.w   D7
043342: 43F9 0062 A000           lea     $62a000.l, A1
043348: D2ED 810C                adda.w  (-$7ef4,A5), A1
04334C: 7000                     moveq   #$0, D0
04334E: 726F                     moveq   #$6f, D1
043350: 4EB8 35F0                jsr     $35f0.w
043354: 41F8 3C40                lea     $3c40.w, A0
043358: 303C 8008                move.w  #$8008, D0
04335C: 7202                     moveq   #$2, D1
04335E: 4EB8 381E                jsr     $381e.w
043362: 7008                     moveq   #$8, D0
043364: 7202                     moveq   #$2, D1
043366: 4EB8 38EA                jsr     $38ea.w
04336A: 41F9 0061 02B0           lea     $6102b0.l, A0
043370: 3032 0161 0066           move.w  ([$66,A2]), D0
043376: 3400                     move.w  D0, D2
043378: 0C40 0019                cmpi.w  #$19, D0
04337C: 660A                     bne     $43388
04337E: 0CAD 4D41 5800 21C7      cmpi.l  #$4d415800, ($21c7,A5)
043386: 660E                     bne     $43396
043388: 0C32 0001 0162 0066 005E cmpi.b  #$1, ([$66,A2],$5e)
043392: 6D04                     blt     $43398
043394: 702B                     moveq   #$2b, D0
043396: 5848                     addq.w  #4, A0
043398: 323C C408                move.w  #$c408, D1
04339C: 4EBA FDCA                jsr     (-$236,PC) ; ($43168)
0433A0: 3002                     move.w  D2, D0
0433A2: 0C40 0019                cmpi.w  #$19, D0
0433A6: 6610                     bne     $433b8
0433A8: 0CAD 4D41 5800 21C7      cmpi.l  #$4d415800, ($21c7,A5)
0433B0: 6706                     beq     $433b8
0433B2: 43ED 21C7                lea     ($21c7,A5), A1
0433B6: 6016                     bra     $433ce
0433B8: 0C32 0001 0162 0066 005E cmpi.b  #$1, ([$66,A2],$5e)
0433C2: 6D36                     blt     $433fa
0433C4: 43ED 21BC                lea     ($21bc,A5), A1
0433C8: 6604                     bne     $433ce
0433CA: 43FA 0024                lea     ($24,PC) ; ($433f0), A1
0433CE: 41F9 0061 C5AE           lea     $61c5ae.l, A0
0433D4: 3C3C 9400                move.w  #$9400, D6
0433D8: 4EB8 269C                jsr     $269c.w
0433DC: 41F9 0061 C52E           lea     $61c52e.l, A0
0433E2: 1C3C 004E                move.b  #$4e, D6
0433E6: 3106                     move.w  D6, -(A0)
0433E8: 1C3C 004F                move.b  #$4f, D6
0433EC: 3106                     move.w  D6, -(A0)
0433EE: 6018                     bra     $43408
