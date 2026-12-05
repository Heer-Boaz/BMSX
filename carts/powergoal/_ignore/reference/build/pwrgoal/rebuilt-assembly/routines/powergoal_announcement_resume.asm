; Aankondigingstaak: tekst, score en GOAL
; C: logic/recovered_announcement.c :: powergoal_announcement_resume
; Contract: coroutine; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0038f8, 0x005d5e, 0x005daa, 0x00829a, 0x008488, 0x008498, 0x0086b2
; Niet elk adres tussen829a en8858 is een ingang. Alleen bereikbaar code binnen de aangegeven scopes wordt opgenomen; indirecte doelen zijn expliciet geregistreerd waar bekend. Queueacceptatie en taakcompletion blijven callerinputs.
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts

; Code interval begins at 0x0038f8
0038F8: 3F00                     move.w  D0, -(A7)
0038FA: 48E74080                 movem.l D1/A0, -(A7)
0038FE: 3200                     move.w  D0, D1
003900: 024001FF                 andi.w  #$1ff, D0
003904: E9C11542                 bfextu  D1 {21:2}, D1; (2+)
003908: 4EBAFFD2                 jsr     (-$2e,PC) ; ($38dc)
00390C: 4CDF0102                 movem.l (A7)+, D1/A0
003910: 3017                     move.w  (A7), D0
003912: 43EDF73E                 lea     (-$8c2,A5), A1
003916: 7008                     moveq   #$8, D0
003918: 43E9000A                 lea     ($a,A1), A1
00391C: 4A91                     tst.l   (A1)
00391E: 57C8FFF8                 dbeq    D0, $3918
003922: 661E                     bne     $3942
003924: 2281                     move.l  D1, (A1)
003926: 301F                     move.w  (A7)+, D0
003928: 33400004                 move.w  D0, ($4,A1)
00392C: 23480006                 move.l  A0, ($6,A1)
003930: 526DF546                 addq.w  #1, (-$aba,A5)
003934: 2F09                     move.l  A1, -(A7)
003936: 3F3C0003                 move.w  #$3, -(A7)
00393A: 4EB80A8A                 jsr     $a8a.w
00393E: 5C4F                     addq.w  #6, A7
003940: 4E75                     rts
003942: 7000                     moveq   #$0, D0
003944: 5340                     subq.w  #1, D0
003946: 4C9F0001                 movem.w (A7)+, D0
00394A: 4E75                     rts

; Code interval begins at 0x005d5e
005D5E: 4880                     ext.w   D0
005D60: 04000020                 subi.b  #$20, D0
005D64: 103B00B8                 move.b  (-$48,PC,D0.w), D0
005D68: 6B0C                     bmi     $5d76
005D6A: 227B0520FF12             movea.l (-$ee,PC,D0.w*4), A1
005D70: 3001                     move.w  D1, D0
005D72: 4EF83664                 jmp     $3664.w
005D76: 4290                     clr.l   (A0)
005D78: 42A8FF80                 clr.l   (-$80,A0)
005D7C: 42A8FF00                 clr.l   (-$100,A0)
005D80: 4E75                     rts

; Code interval begins at 0x005daa
005DAA: 48C0                     ext.l   D0
005DAC: 6A08                     bpl     $5db6
005DAE: 43F900048948             lea     $48948.l, A1
005DB4: 602A                     bra     $5de0
005DB6: 0C400063                 cmpi.w  #$63, D0
005DBA: 6302                     bls     $5dbe
005DBC: 7063                     moveq   #$63, D0
005DBE: 80FC000A                 divu.w  #$a, D0
005DC2: 6716                     beq     $5dda
005DC4: 227B04BC                 movea.l (-$44,PC,D0.w*4), A1
005DC8: 3001                     move.w  D1, D0
005DCA: 2200                     move.l  D0, D1
005DCC: 2F08                     move.l  A0, -(A7)
005DCE: 4EB83664                 jsr     $3664.w
005DD2: 205F                     movea.l (A7)+, A0
005DD4: 41E8FFF0                 lea     (-$10,A0), A0
005DD8: 2001                     move.l  D1, D0
005DDA: 4840                     swap    D0
005DDC: 227B04A4                 movea.l (-$5c,PC,D0.w*4), A1
005DE0: 3001                     move.w  D1, D0
005DE2: 4EF83664                 jmp     $3664.w

; Code interval begins at 0x008296
008296: 4EF80B18                 jmp     $b18.w
00829A: 4FEFFFCC                 lea     (-$34,A7), A7
00829E: 4DD7                     lea     (A7), A6
0082A0: 3B7C016C0166             move.w  #$16c, ($166,A5)
0082A6: 7401                     moveq   #$1, D2
0082A8: 302D0162                 move.w  ($162,A5), D0
0082AC: 67E8                     beq     $8296
0082AE: 6A04                     bpl     $82b4
0082B0: 4440                     neg.w   D0
0082B2: 4402                     neg.b   D2
0082B4: 3E00                     move.w  D0, D7
0082B6: 1D420032                 move.b  D2, ($32,A6)
0082BA: 323C0200                 move.w  #$200, D1
0082BE: 362D810A                 move.w  (-$7ef6,A5), D3
0082C2: B503                     eor.b   D2, D3
0082C4: 1D430033                 move.b  D3, ($33,A6)
0082C8: 6B02                     bmi     $82cc
0082CA: 4441                     neg.w   D1
0082CC: 3D41002A                 move.w  D1, ($2a,A6)
0082D0: 426D8134                 clr.w   (-$7ecc,A5)
0082D4: 426D812C                 clr.w   (-$7ed4,A5)
0082D8: 43F90061104C             lea     $61104c.l, A1
0082DE: 4A2E0032                 tst.b   ($32,A6)
0082E2: 6A04                     bpl     $82e8
0082E4: 43E9FFB8                 lea     (-$48,A1), A1
0082E8: 41FB0320FF20             lea     (-$e0,PC,D0.w*2), A0
0082EE: D0D0                     adda.w  (A0), A0
0082F0: 3B580164                 move.w  (A0)+, ($164,A5)
0082F4: 3218                     move.w  (A0)+, D1
0082F6: 3D410030                 move.w  D1, ($30,A6)
0082FA: D2FB1282                 adda.w  (-$7e,PC,D1.w*2), A1
0082FE: 2D490020                 move.l  A1, ($20,A6)
008302: 45F90062A200             lea     $62a200.l, A2
008308: D4ED810C                 adda.w  (-$7ef4,A5), A2
00830C: 223B1520FF78             move.l  (-$88,PC,D1.w*4), D1
008312: E249                     lsr.w   #1, D1
008314: 5341                     subq.w  #1, D1
008316: 3D410028                 move.w  D1, ($28,A6)
00831A: 4841                     swap    D1
00831C: D4C1                     adda.w  D1, A2
00831E: 2D4A0024                 move.l  A2, ($24,A6)
008322: 426E002E                 clr.w   ($2e,A6)
008326: 0C47001E                 cmpi.w  #$1e, D7
00832A: 67000370                 beq     $869c
00832E: 0C470022                 cmpi.w  #$22, D7
008332: 6730                     beq     $8364
008334: 47D6                     lea     (A6), A3
008336: 49EE0010                 lea     ($10,A6), A4
00833A: 302E0030                 move.w  ($30,A6), D0
00833E: 26C9                     move.l  A1, (A3)+
008340: 43E9FE80                 lea     (-$180,A1), A1
008344: 45D0                     lea     (A0), A2
008346: D4D8                     adda.w  (A0)+, A2
008348: 5248                     addq.w  #1, A0
00834A: 4A2E0032                 tst.b   ($32,A6)
00834E: 6B04                     bmi     $8354
008350: 28C8                     move.l  A0, (A4)+
008352: 6002                     bra     $8356
008354: 28CA                     move.l  A2, (A4)+
008356: 564A                     addq.w  #3, A2
008358: 220A                     move.l  A2, D1
00835A: 08810000                 bclr    #$0, D1
00835E: 2041                     movea.l D1, A0
008360: 51C8FFDC                 dbra    D0, $833e
008364: 226E0024                 movea.l ($24,A6), A1
008368: 303CB000                 move.w  #$b000, D0
00836C: 4A2E0033                 tst.b   ($33,A6)
008370: 6B02                     bmi     $8374
008372: 4440                     neg.w   D0
008374: 3200                     move.w  D0, D1
008376: 4840                     swap    D0
008378: 3001                     move.w  D1, D0
00837A: 322E0028                 move.w  ($28,A6), D1
00837E: 3D40002C                 move.w  D0, ($2c,A6)
008382: 600A                     bra     $838e
008384: 3F3C0001                 move.w  #$1, -(A7)
008388: 4EB80974                 jsr     $974.w
00838C: 544F                     addq.w  #2, A7
00838E: 4EB835F0                 jsr     $35f0.w
008392: 66F0                     bne     $8384
008394: 3F3C0002                 move.w  #$2, -(A7)
008398: 4EB80974                 jsr     $974.w
00839C: 544F                     addq.w  #2, A7
00839E: 3007                     move.w  D7, D0
0083A0: 4847                     swap    D7
0083A2: 0C400022                 cmpi.w  #$22, D0
0083A6: 670000F0                 beq     $8498
0083AA: 0C400020                 cmpi.w  #$20, D0
0083AE: 6606                     bne     $83b6
0083B0: 3B7CFE620166             move.w  #$fe62, ($166,A5)
0083B6: 0C400021                 cmpi.w  #$21, D0
0083BA: 6606                     bne     $83c2
0083BC: 3B7CFE620166             move.w  #$fe62, ($166,A5)
0083C2: 0C400013                 cmpi.w  #$13, D0
0083C6: 6606                     bne     $83ce
0083C8: 3B7CFE620166             move.w  #$fe62, ($166,A5)
0083CE: 0C400023                 cmpi.w  #$23, D0
0083D2: 6606                     bne     $83da
0083D4: 3B7CFE620166             move.w  #$fe62, ($166,A5)
0083DA: 3E3C0027                 move.w  #$27, D7
0083DE: 046E0200002E             subi.w  #$200, ($2e,A6)
0083E4: 6E0A                     bgt     $83f0
0083E6: 4EBA0190                 jsr     ($190,PC) ; ($8578)
0083EA: 066E0800002E             addi.w  #$800, ($2e,A6)
0083F0: 4EBA0228                 jsr     ($228,PC) ; ($861a)
0083F4: 3F3C0001                 move.w  #$1, -(A7)
0083F8: 4EB80974                 jsr     $974.w
0083FC: 544F                     addq.w  #2, A7
0083FE: 51CFFFDE                 dbra    D7, $83de
008402: 302D0164                 move.w  ($164,A5), D0
008406: 6B08                     bmi     $8410
008408: 3F00                     move.w  D0, -(A7)
00840A: 4EB81886                 jsr     $1886.w
00840E: 548F                     addq.l  #2, A7
008410: 2007                     move.l  D7, D0
008412: 4840                     swap    D0
008414: 0C40001C                 cmpi.w  #$1c, D0
008418: 6766                     beq     $8480
00841A: 0C400023                 cmpi.w  #$23, D0
00841E: 6760                     beq     $8480
008420: 0C400020                 cmpi.w  #$20, D0
008424: 6716                     beq     $843c
008426: 0C400021                 cmpi.w  #$21, D0
00842A: 6710                     beq     $843c
00842C: 0C400013                 cmpi.w  #$13, D0
008430: 670A                     beq     $843c
008432: 3F3C003C                 move.w  #$3c, -(A7)
008436: 4EB80974                 jsr     $974.w
00843A: 544F                     addq.w  #2, A7
00843C: 246E0020                 movea.l ($20,A6), A2
008440: 3E3C0027                 move.w  #$27, D7
008444: 3D7C0800002E             move.w  #$800, ($2e,A6)
00844A: 4EBA01CE                 jsr     ($1ce,PC) ; ($861a)
00844E: 046E0200002E             subi.w  #$200, ($2e,A6)
008454: 6E0A                     bgt     $8460
008456: 4EBA0194                 jsr     ($194,PC) ; ($85ec)
00845A: 066E0800002E             addi.w  #$800, ($2e,A6)
008460: 3F3C0001                 move.w  #$1, -(A7)
008464: 4EB80974                 jsr     $974.w
008468: 544F                     addq.w  #2, A7
00846A: 51CFFFDE                 dbra    D7, $844a
00846E: 226E0024                 movea.l ($24,A6), A1
008472: 7000                     moveq   #$0, D0
008474: 322E0028                 move.w  ($28,A6), D1
008478: 4EB835F0                 jsr     $35f0.w
00847C: 4EBA016E                 jsr     ($16e,PC) ; ($85ec)
008480: 426D0162                 clr.w   ($162,A5)
008484: 426D0164                 clr.w   ($164,A5)
008488: 4EF80B18                 jmp     $b18.w

; Code interval begins at 0x008498
008498: 45F900611000             lea     $611000.l, A2
00849E: 342D39CA                 move.w  ($39ca,A5), D2
0084A2: 362D3A4A                 move.w  ($3a4a,A5), D3
0084A6: 182E0032                 move.b  ($32,A6), D4
0084AA: 7A00                     moveq   #$0, D5
0084AC: 3D7C00010030             move.w  #$1, ($30,A6)
0084B2: 0C42000A                 cmpi.w  #$a, D2
0084B6: 5CC0                     sge     D0
0084B8: 6D02                     blt     $84bc
0084BA: 7A10                     moveq   #$10, D5
0084BC: 4845                     swap    D5
0084BE: 0C43000A                 cmpi.w  #$a, D3
0084C2: 5CC1                     sge     D1
0084C4: 6D04                     blt     $84ca
0084C6: 3A3C0010                 move.w  #$10, D5
0084CA: 4845                     swap    D5
0084CC: B300                     eor.b   D1, D0
0084CE: 6604                     bne     $84d4
0084D0: D201                     add.b   D1, D1
0084D2: D001                     add.b   D1, D0
0084D4: 4400                     neg.b   D0
0084D6: 4880                     ext.w   D0
0084D8: 203B04B2                 move.l  (-$4e,PC,D0.w*4), D0
0084DC: 3C3C0010                 move.w  #$10, D6
0084E0: 4A04                     tst.b   D4
0084E2: 6A0A                     bpl     $84ee
0084E4: 4840                     swap    D0
0084E6: C543                     exg     D2, D3
0084E8: 4845                     swap    D5
0084EA: 4446                     neg.w   D6
0084EC: D045                     add.w   D5, D0
0084EE: D4C0                     adda.w  D0, A2
0084F0: 41D2                     lea     (A2), A0
0084F2: 3002                     move.w  D2, D0
0084F4: 323CC600                 move.w  #$c600, D1
0084F8: D26D0166                 add.w   ($166,A5), D1
0084FC: 4EB85DAA                 jsr     $5daa.w
008500: 94C6                     suba.w  D6, A2
008502: 4A04                     tst.b   D4
008504: 6B02                     bmi     $8508
008506: 94C5                     suba.w  D5, A2
008508: 3E3C000B                 move.w  #$b, D7
00850C: 4EBA010C                 jsr     ($10c,PC) ; ($861a)
008510: 3F3C0001                 move.w  #$1, -(A7)
008514: 4EB80974                 jsr     $974.w
008518: 544F                     addq.w  #2, A7
00851A: 51CFFFF0                 dbra    D7, $850c
00851E: 4845                     swap    D5
008520: 41D2                     lea     (A2), A0
008522: 70FF                     moveq   #-$1, D0
008524: 323CC600                 move.w  #$c600, D1
008528: D26D0166                 add.w   ($166,A5), D1
00852C: 4EB85DAA                 jsr     $5daa.w
008530: 94C6                     suba.w  D6, A2
008532: 4A04                     tst.b   D4
008534: 6A02                     bpl     $8538
008536: D4C5                     adda.w  D5, A2
008538: 3E3C0007                 move.w  #$7, D7
00853C: 4EBA00DC                 jsr     ($dc,PC) ; ($861a)
008540: 3F3C0001                 move.w  #$1, -(A7)
008544: 4EB80974                 jsr     $974.w
008548: 544F                     addq.w  #2, A7
00854A: 51CFFFF0                 dbra    D7, $853c
00854E: 41D2                     lea     (A2), A0
008550: 3003                     move.w  D3, D0
008552: 323CC600                 move.w  #$c600, D1
008556: D26D0166                 add.w   ($166,A5), D1
00855A: 4EB85DAA                 jsr     $5daa.w
00855E: 3E3C0015                 move.w  #$15, D7
008562: 4EBA00B6                 jsr     ($b6,PC) ; ($861a)
008566: 3F3C0001                 move.w  #$1, -(A7)
00856A: 4EB80974                 jsr     $974.w
00856E: 544F                     addq.w  #2, A7
008570: 51CFFFF0                 dbra    D7, $8562
008574: 6000FEC6                 bra     $843c

; Code interval begins at 0x00869c
00869C: 4EB82CDE                 jsr     $2cde.w
0086A0: 42AD8124                 clr.l   (-$7edc,A5)
0086A4: 42AD811C                 clr.l   (-$7ee4,A5)
0086A8: 3F3C0001                 move.w  #$1, -(A7)
0086AC: 4EB80974                 jsr     $974.w
0086B0: 544F                     addq.w  #2, A7
0086B2: 4FEFFFB4                 lea     (-$4c,A7), A7
0086B6: 4DD7                     lea     (A7), A6
0086B8: 2F3C00008878             move.l  #$8878, -(A7)
0086BE: 3F3C0007                 move.w  #$7, -(A7)
0086C2: 4EB80AF8                 jsr     $af8.w
0086C6: 5C4F                     addq.w  #6, A7
0086C8: 3F3C0001                 move.w  #$1, -(A7)
0086CC: 4EB80974                 jsr     $974.w
0086D0: 544F                     addq.w  #2, A7
0086D2: 3F3C0007                 move.w  #$7, -(A7)
0086D6: 4EB80B8A                 jsr     $b8a.w
0086DA: 544F                     addq.w  #2, A7
0086DC: 41F9006105C4             lea     $6105c4.l, A0
0086E2: 43F90004923E             lea     $4923e.l, A1
0086E8: 303CC448                 move.w  #$c448, D0
0086EC: 4EB83664                 jsr     $3664.w
0086F0: 7048                     moveq   #$48, D0
0086F2: 7201                     moveq   #$1, D1
0086F4: 4EB83838                 jsr     $3838.w
0086F8: 41F9000467B2             lea     $467b2.l, A0
0086FE: 303C0248                 move.w  #$248, D0
008702: 223C00040010             move.l  #$40010, D1
008708: 4EB838F8                 jsr     $38f8.w
00870C: 7048                     moveq   #$48, D0
00870E: 7201                     moveq   #$1, D1
008710: 4EB838EA                 jsr     $38ea.w
008714: 4EB83B74                 jsr     $3b74.w
008718: 41F83C40                 lea     $3c40.w, A0
00871C: 303C8048                 move.w  #$8048, D0
008720: 7201                     moveq   #$1, D1
008722: 4EB8381E                 jsr     $381e.w
008726: 41F9000467B2             lea     $467b2.l, A0
00872C: 303C0248                 move.w  #$248, D0
008730: 223C00020010             move.l  #$20010, D1
008736: 4EB838F8                 jsr     $38f8.w
00873A: 7048                     moveq   #$48, D0
00873C: 7201                     moveq   #$1, D1
00873E: 4EB838EA                 jsr     $38ea.w
008742: 426D0164                 clr.w   ($164,A5)
008746: 2F3C00008858             move.l  #$8858, -(A7)
00874C: 3F3C0007                 move.w  #$7, -(A7)
008750: 4EB80AF8                 jsr     $af8.w
008754: 5C4F                     addq.w  #6, A7
008756: 3F3C005A                 move.w  #$5a, -(A7)
00875A: 4EB80974                 jsr     $974.w
00875E: 544F                     addq.w  #2, A7
008760: 41F83BC0                 lea     $3bc0.w, A0
008764: 303C0248                 move.w  #$248, D0
008768: 223C00080010             move.l  #$80010, D1
00876E: 4EB838F8                 jsr     $38f8.w
008772: 7048                     moveq   #$48, D0
008774: 7201                     moveq   #$1, D1
008776: 4EB838EA                 jsr     $38ea.w
00877A: 45F90062A060             lea     $62a060.l, A2
008780: D4ED810C                 adda.w  (-$7ef4,A5), A2
008784: 47F9006105CC             lea     $6105cc.l, A3
00878A: 387C0004                 movea.w #$4, A4
00878E: 7E3F                     moveq   #$3f, D7
008790: 3A3C0400                 move.w  #$400, D5
008794: 4A6D0162                 tst.w   ($162,A5)
008798: 5AC0                     spl     D0
00879A: 6A06                     bpl     $87a2
00879C: 47EBFFB4                 lea     (-$4c,A3), A3
0087A0: 514C                     subq.w  #8, A4
0087A2: 322D810A                 move.w  (-$7ef6,A5), D1
0087A6: B300                     eor.b   D1, D0
0087A8: 6702                     beq     $87ac
0087AA: 4445                     neg.w   D5
0087AC: 41D6                     lea     (A6), A0
0087AE: 302D0164                 move.w  ($164,A5), D0
0087B2: 43F50000                 lea     (A5,D0.w), A1
0087B6: 323C007F                 move.w  #$7f, D1
0087BA: 7403                     moveq   #$3, D2
0087BC: 4EB81FBE                 jsr     $1fbe.w
0087C0: C002                     and.b   D2, D0
0087C2: 10C0                     move.b  D0, (A0)+
0087C4: 4259                     clr.w   (A1)+
0087C6: 51C9FFF4                 dbra    D1, $87bc
0087CA: 781B                     moveq   #$1b, D4
0087CC: 3C3CF000                 move.w  #$f000, D6
0087D0: 41D6                     lea     (A6), A0
0087D2: 302D0164                 move.w  ($164,A5), D0
0087D6: 43F50000                 lea     (A5,D0.w), A1
0087DA: 323C007F                 move.w  #$7f, D1
0087DE: 5310                     subq.b  #1, (A0)
0087E0: 6E04                     bgt     $87e6
0087E2: 4210                     clr.b   (A0)
0087E4: DB51                     add.w   D5, (A1)
0087E6: 5248                     addq.w  #1, A0
0087E8: 5449                     addq.w  #2, A1
0087EA: 51C9FFF2                 dbra    D1, $87de
0087EE: 302D0164                 move.w  ($164,A5), D0
0087F2: 41F50000                 lea     (A5,D0.w), A0
0087F6: 43D2                     lea     (A2), A1
0087F8: 323C007F                 move.w  #$7f, D1
0087FC: 3018                     move.w  (A0)+, D0
0087FE: BF40                     eor.w   D7, D0
008800: 32C0                     move.w  D0, (A1)+
008802: 51C9FFF8                 dbra    D1, $87fc
008806: 3F3C0001                 move.w  #$1, -(A7)
00880A: 4EB80974                 jsr     $974.w
00880E: 544F                     addq.w  #2, A7
008810: 4A45                     tst.w   D5
008812: 6B04                     bmi     $8818
008814: DC45                     add.w   D5, D6
008816: 6002                     bra     $881a
008818: 9C45                     sub.w   D5, D6
00881A: 0C461000                 cmpi.w  #$1000, D6
00881E: 6D26                     blt     $8846
008820: 04461000                 subi.w  #$1000, D6
008824: 43D3                     lea     (A3), A1
008826: 303C0080                 move.w  #$80, D0
00882A: 7407                     moveq   #$7, D2
00882C: 41D1                     lea     (A1), A0
00882E: 7203                     moveq   #$3, D1
008830: 4290                     clr.l   (A0)
008832: 90CC                     suba.w  A4, A0
008834: 51C9FFFA                 dbra    D1, $8830
008838: 92C0                     suba.w  D0, A1
00883A: 51CAFFF0                 dbra    D2, $882c
00883E: 300C                     move.w  A4, D0
008840: D040                     add.w   D0, D0
008842: 96C0                     suba.w  D0, A3
008844: 96C0                     suba.w  D0, A3
008846: 51CCFF88                 dbra    D4, $87d0
00884A: 43D2                     lea     (A2), A1
00884C: 7000                     moveq   #$0, D0
00884E: 726F                     moveq   #$6f, D1
008850: 4EB835F0                 jsr     $35f0.w
008854: 6000FC2A                 bra     $8480
