008296: 4EF8 0B18      jmp     $b18.w
00829A: 4FEF FFCC      lea     (-$34,A7), A7
00829E: 4DD7           lea     (A7), A6
0082A0: 3B7C 016C 0166 move.w  #$16c, ($166,A5)
0082A6: 7401           moveq   #$1, D2
0082A8: 302D 0162      move.w  ($162,A5), D0
0082AC: 67E8           beq     $8296
0082AE: 6A04           bpl     $82b4
0082B0: 4440           neg.w   D0
0082B2: 4402           neg.b   D2
0082B4: 3E00           move.w  D0, D7
0082B6: 1D42 0032      move.b  D2, ($32,A6)
0082BA: 323C 0200      move.w  #$200, D1
0082BE: 362D 810A      move.w  (-$7ef6,A5), D3
0082C2: B503           eor.b   D2, D3
0082C4: 1D43 0033      move.b  D3, ($33,A6)
0082C8: 6B02           bmi     $82cc
0082CA: 4441           neg.w   D1
0082CC: 3D41 002A      move.w  D1, ($2a,A6)
0082D0: 426D 8134      clr.w   (-$7ecc,A5)
0082D4: 426D 812C      clr.w   (-$7ed4,A5)
0082D8: 43F9 0061 104C lea     $61104c.l, A1
0082DE: 4A2E 0032      tst.b   ($32,A6)
0082E2: 6A04           bpl     $82e8
0082E4: 43E9 FFB8      lea     (-$48,A1), A1
0082E8: 41FB 0320 FF20 lea     (-$e0,PC,D0.w*2), A0
0082EE: D0D0           adda.w  (A0), A0
0082F0: 3B58 0164      move.w  (A0)+, ($164,A5)
0082F4: 3218           move.w  (A0)+, D1
0082F6: 3D41 0030      move.w  D1, ($30,A6)
0082FA: D2FB 1282      adda.w  (-$7e,PC,D1.w*2), A1
0082FE: 2D49 0020      move.l  A1, ($20,A6)
008302: 45F9 0062 A200 lea     $62a200.l, A2
008308: D4ED 810C      adda.w  (-$7ef4,A5), A2
00830C: 223B 1520 FF78 move.l  (-$88,PC,D1.w*4), D1
008312: E249           lsr.w   #1, D1
008314: 5341           subq.w  #1, D1
008316: 3D41 0028      move.w  D1, ($28,A6)
00831A: 4841           swap    D1
00831C: D4C1           adda.w  D1, A2
00831E: 2D4A 0024      move.l  A2, ($24,A6)
008322: 426E 002E      clr.w   ($2e,A6)
008326: 0C47 001E      cmpi.w  #$1e, D7
00832A: 6700 0370      beq     $869c
00832E: 0C47 0022      cmpi.w  #$22, D7
008332: 6730           beq     $8364
008334: 47D6           lea     (A6), A3
008336: 49EE 0010      lea     ($10,A6), A4
00833A: 302E 0030      move.w  ($30,A6), D0
00833E: 26C9           move.l  A1, (A3)+
008340: 43E9 FE80      lea     (-$180,A1), A1
008344: 45D0           lea     (A0), A2
008346: D4D8           adda.w  (A0)+, A2
008348: 5248           addq.w  #1, A0
00834A: 4A2E 0032      tst.b   ($32,A6)
00834E: 6B04           bmi     $8354
008350: 28C8           move.l  A0, (A4)+
008352: 6002           bra     $8356
008354: 28CA           move.l  A2, (A4)+
008356: 564A           addq.w  #3, A2
008358: 220A           move.l  A2, D1
00835A: 0881 0000      bclr    #$0, D1
00835E: 2041           movea.l D1, A0
008360: 51C8 FFDC      dbra    D0, $833e
008364: 226E 0024      movea.l ($24,A6), A1
008368: 303C B000      move.w  #$b000, D0
00836C: 4A2E 0033      tst.b   ($33,A6)
008370: 6B02           bmi     $8374
008372: 4440           neg.w   D0
008374: 3200           move.w  D0, D1
008376: 4840           swap    D0
008378: 3001           move.w  D1, D0
00837A: 322E 0028      move.w  ($28,A6), D1
00837E: 3D40 002C      move.w  D0, ($2c,A6)
008382: 600A           bra     $838e
008384: 3F3C 0001      move.w  #$1, -(A7)
008388: 4EB8 0974      jsr     $974.w
00838C: 544F           addq.w  #2, A7
00838E: 4EB8 35F0      jsr     $35f0.w
008392: 66F0           bne     $8384
008394: 3F3C 0002      move.w  #$2, -(A7)
008398: 4EB8 0974      jsr     $974.w
00839C: 544F           addq.w  #2, A7
00839E: 3007           move.w  D7, D0
0083A0: 4847           swap    D7
0083A2: 0C40 0022      cmpi.w  #$22, D0
0083A6: 6700 00F0      beq     $8498
0083AA: 0C40 0020      cmpi.w  #$20, D0
0083AE: 6606           bne     $83b6
0083B0: 3B7C FE62 0166 move.w  #$fe62, ($166,A5)
0083B6: 0C40 0021      cmpi.w  #$21, D0
0083BA: 6606           bne     $83c2
0083BC: 3B7C FE62 0166 move.w  #$fe62, ($166,A5)
0083C2: 0C40 0013      cmpi.w  #$13, D0
0083C6: 6606           bne     $83ce
0083C8: 3B7C FE62 0166 move.w  #$fe62, ($166,A5)
0083CE: 0C40 0023      cmpi.w  #$23, D0
0083D2: 6606           bne     $83da
0083D4: 3B7C FE62 0166 move.w  #$fe62, ($166,A5)
0083DA: 3E3C 0027      move.w  #$27, D7
0083DE: 046E 0200 002E subi.w  #$200, ($2e,A6)
0083E4: 6E0A           bgt     $83f0
0083E6: 4EBA 0190      jsr     ($190,PC) ; ($8578)
0083EA: 066E 0800 002E addi.w  #$800, ($2e,A6)
0083F0: 4EBA 0228      jsr     ($228,PC) ; ($861a)
0083F4: 3F3C 0001      move.w  #$1, -(A7)
0083F8: 4EB8 0974      jsr     $974.w
0083FC: 544F           addq.w  #2, A7
0083FE: 51CF FFDE      dbra    D7, $83de
008402: 302D 0164      move.w  ($164,A5), D0
008406: 6B08           bmi     $8410
008408: 3F00           move.w  D0, -(A7)
00840A: 4EB8 1886      jsr     $1886.w
00840E: 548F           addq.l  #2, A7
008410: 2007           move.l  D7, D0
008412: 4840           swap    D0
008414: 0C40 001C      cmpi.w  #$1c, D0
008418: 6766           beq     $8480
00841A: 0C40 0023      cmpi.w  #$23, D0
00841E: 6760           beq     $8480
008420: 0C40 0020      cmpi.w  #$20, D0
008424: 6716           beq     $843c
008426: 0C40 0021      cmpi.w  #$21, D0
00842A: 6710           beq     $843c
00842C: 0C40 0013      cmpi.w  #$13, D0
008430: 670A           beq     $843c
008432: 3F3C 003C      move.w  #$3c, -(A7)
008436: 4EB8 0974      jsr     $974.w
00843A: 544F           addq.w  #2, A7
00843C: 246E 0020      movea.l ($20,A6), A2
008440: 3E3C 0027      move.w  #$27, D7
008444: 3D7C 0800 002E move.w  #$800, ($2e,A6)
00844A: 4EBA 01CE      jsr     ($1ce,PC) ; ($861a)
00844E: 046E 0200 002E subi.w  #$200, ($2e,A6)
008454: 6E0A           bgt     $8460
008456: 4EBA 0194      jsr     ($194,PC) ; ($85ec)
00845A: 066E 0800 002E addi.w  #$800, ($2e,A6)
008460: 3F3C 0001      move.w  #$1, -(A7)
008464: 4EB8 0974      jsr     $974.w
008468: 544F           addq.w  #2, A7
00846A: 51CF FFDE      dbra    D7, $844a
00846E: 226E 0024      movea.l ($24,A6), A1
008472: 7000           moveq   #$0, D0
008474: 322E 0028      move.w  ($28,A6), D1
008478: 4EB8 35F0      jsr     $35f0.w
00847C: 4EBA 016E      jsr     ($16e,PC) ; ($85ec)
008480: 426D 0162      clr.w   ($162,A5)
008484: 426D 0164      clr.w   ($164,A5)
008488: 4EF8 0B18      jmp     $b18.w
