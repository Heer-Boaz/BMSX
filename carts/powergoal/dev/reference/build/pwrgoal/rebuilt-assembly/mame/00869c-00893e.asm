00869C: 4EB8 2CDE      jsr     $2cde.w
0086A0: 42AD 8124      clr.l   (-$7edc,A5)
0086A4: 42AD 811C      clr.l   (-$7ee4,A5)
0086A8: 3F3C 0001      move.w  #$1, -(A7)
0086AC: 4EB8 0974      jsr     $974.w
0086B0: 544F           addq.w  #2, A7
0086B2: 4FEF FFB4      lea     (-$4c,A7), A7
0086B6: 4DD7           lea     (A7), A6
0086B8: 2F3C 0000 8878 move.l  #$8878, -(A7)
0086BE: 3F3C 0007      move.w  #$7, -(A7)
0086C2: 4EB8 0AF8      jsr     $af8.w
0086C6: 5C4F           addq.w  #6, A7
0086C8: 3F3C 0001      move.w  #$1, -(A7)
0086CC: 4EB8 0974      jsr     $974.w
0086D0: 544F           addq.w  #2, A7
0086D2: 3F3C 0007      move.w  #$7, -(A7)
0086D6: 4EB8 0B8A      jsr     $b8a.w
0086DA: 544F           addq.w  #2, A7
0086DC: 41F9 0061 05C4 lea     $6105c4.l, A0
0086E2: 43F9 0004 923E lea     $4923e.l, A1
0086E8: 303C C448      move.w  #$c448, D0
0086EC: 4EB8 3664      jsr     $3664.w
0086F0: 7048           moveq   #$48, D0
0086F2: 7201           moveq   #$1, D1
0086F4: 4EB8 3838      jsr     $3838.w
0086F8: 41F9 0004 67B2 lea     $467b2.l, A0
0086FE: 303C 0248      move.w  #$248, D0
008702: 223C 0004 0010 move.l  #$40010, D1
008708: 4EB8 38F8      jsr     $38f8.w
00870C: 7048           moveq   #$48, D0
00870E: 7201           moveq   #$1, D1
008710: 4EB8 38EA      jsr     $38ea.w
008714: 4EB8 3B74      jsr     $3b74.w
008718: 41F8 3C40      lea     $3c40.w, A0
00871C: 303C 8048      move.w  #$8048, D0
008720: 7201           moveq   #$1, D1
008722: 4EB8 381E      jsr     $381e.w
008726: 41F9 0004 67B2 lea     $467b2.l, A0
00872C: 303C 0248      move.w  #$248, D0
008730: 223C 0002 0010 move.l  #$20010, D1
008736: 4EB8 38F8      jsr     $38f8.w
00873A: 7048           moveq   #$48, D0
00873C: 7201           moveq   #$1, D1
00873E: 4EB8 38EA      jsr     $38ea.w
008742: 426D 0164      clr.w   ($164,A5)
008746: 2F3C 0000 8858 move.l  #$8858, -(A7)
00874C: 3F3C 0007      move.w  #$7, -(A7)
008750: 4EB8 0AF8      jsr     $af8.w
008754: 5C4F           addq.w  #6, A7
008756: 3F3C 005A      move.w  #$5a, -(A7)
00875A: 4EB8 0974      jsr     $974.w
00875E: 544F           addq.w  #2, A7
008760: 41F8 3BC0      lea     $3bc0.w, A0
008764: 303C 0248      move.w  #$248, D0
008768: 223C 0008 0010 move.l  #$80010, D1
00876E: 4EB8 38F8      jsr     $38f8.w
008772: 7048           moveq   #$48, D0
008774: 7201           moveq   #$1, D1
008776: 4EB8 38EA      jsr     $38ea.w
00877A: 45F9 0062 A060 lea     $62a060.l, A2
008780: D4ED 810C      adda.w  (-$7ef4,A5), A2
008784: 47F9 0061 05CC lea     $6105cc.l, A3
00878A: 387C 0004      movea.w #$4, A4
00878E: 7E3F           moveq   #$3f, D7
008790: 3A3C 0400      move.w  #$400, D5
008794: 4A6D 0162      tst.w   ($162,A5)
008798: 5AC0           spl     D0
00879A: 6A06           bpl     $87a2
00879C: 47EB FFB4      lea     (-$4c,A3), A3
0087A0: 514C           subq.w  #8, A4
0087A2: 322D 810A      move.w  (-$7ef6,A5), D1
0087A6: B300           eor.b   D1, D0
0087A8: 6702           beq     $87ac
0087AA: 4445           neg.w   D5
0087AC: 41D6           lea     (A6), A0
0087AE: 302D 0164      move.w  ($164,A5), D0
0087B2: 43F5 0000      lea     (A5,D0.w), A1
0087B6: 323C 007F      move.w  #$7f, D1
0087BA: 7403           moveq   #$3, D2
0087BC: 4EB8 1FBE      jsr     $1fbe.w
0087C0: C002           and.b   D2, D0
0087C2: 10C0           move.b  D0, (A0)+
0087C4: 4259           clr.w   (A1)+
0087C6: 51C9 FFF4      dbra    D1, $87bc
0087CA: 781B           moveq   #$1b, D4
0087CC: 3C3C F000      move.w  #$f000, D6
0087D0: 41D6           lea     (A6), A0
0087D2: 302D 0164      move.w  ($164,A5), D0
0087D6: 43F5 0000      lea     (A5,D0.w), A1
0087DA: 323C 007F      move.w  #$7f, D1
0087DE: 5310           subq.b  #1, (A0)
0087E0: 6E04           bgt     $87e6
0087E2: 4210           clr.b   (A0)
0087E4: DB51           add.w   D5, (A1)
0087E6: 5248           addq.w  #1, A0
0087E8: 5449           addq.w  #2, A1
0087EA: 51C9 FFF2      dbra    D1, $87de
0087EE: 302D 0164      move.w  ($164,A5), D0
0087F2: 41F5 0000      lea     (A5,D0.w), A0
0087F6: 43D2           lea     (A2), A1
0087F8: 323C 007F      move.w  #$7f, D1
0087FC: 3018           move.w  (A0)+, D0
0087FE: BF40           eor.w   D7, D0
008800: 32C0           move.w  D0, (A1)+
008802: 51C9 FFF8      dbra    D1, $87fc
008806: 3F3C 0001      move.w  #$1, -(A7)
00880A: 4EB8 0974      jsr     $974.w
00880E: 544F           addq.w  #2, A7
008810: 4A45           tst.w   D5
008812: 6B04           bmi     $8818
008814: DC45           add.w   D5, D6
008816: 6002           bra     $881a
008818: 9C45           sub.w   D5, D6
00881A: 0C46 1000      cmpi.w  #$1000, D6
00881E: 6D26           blt     $8846
008820: 0446 1000      subi.w  #$1000, D6
008824: 43D3           lea     (A3), A1
008826: 303C 0080      move.w  #$80, D0
00882A: 7407           moveq   #$7, D2
00882C: 41D1           lea     (A1), A0
00882E: 7203           moveq   #$3, D1
008830: 4290           clr.l   (A0)
008832: 90CC           suba.w  A4, A0
008834: 51C9 FFFA      dbra    D1, $8830
008838: 92C0           suba.w  D0, A1
00883A: 51CA FFF0      dbra    D2, $882c
00883E: 300C           move.w  A4, D0
008840: D040           add.w   D0, D0
008842: 96C0           suba.w  D0, A3
008844: 96C0           suba.w  D0, A3
008846: 51CC FF88      dbra    D4, $87d0
00884A: 43D2           lea     (A2), A1
00884C: 7000           moveq   #$0, D0
00884E: 726F           moveq   #$6f, D1
008850: 4EB8 35F0      jsr     $35f0.w
008854: 6000 FC2A      bra     $8480
008858: 4FEF FF00      lea     (-$100,A7), A7
00885C: 41D7           lea     (A7), A0
00885E: 91CD           suba.l  A5, A0
008860: 3B48 0164      move.w  A0, ($164,A5)
008864: 3F3C 0001      move.w  #$1, -(A7)
008868: 4EB8 0974      jsr     $974.w
00886C: 544F           addq.w  #2, A7
00886E: 4A6D 0164      tst.w   ($164,A5)
008872: 66F0           bne     $8864
008874: 4EF8 0B18      jmp     $b18.w
008878: 4879 0000 88DA pea     $88da.l
00887E: 4EB8 0B7E      jsr     $b7e.w
008882: 584F           addq.w  #4, A7
008884: 45F9 0062 8060 lea     $628060.l, A2
00888A: D4ED 810C      adda.w  (-$7ef4,A5), A2
00888E: 783F           moveq   #$3f, D4
008890: 3C3C 0000      move.w  #$0, D6
008894: 3E3C 00FF      move.w  #$ff, D7
008898: 4A6D 810A      tst.w   (-$7ef6,A5)
00889C: 6606           bne     $88a4
00889E: 4446           neg.w   D6
0088A0: 0646 FEC0      addi.w  #-$140, D6
0088A4: 3A06           move.w  D6, D5
0088A6: EF45           asl.w   #7, D5
0088A8: E446           asr.w   #2, D6
0088AA: 4845           swap    D5
0088AC: 4846           swap    D6
0088AE: 3C3C FEC0      move.w  #$fec0, D6
0088B2: 3E3C 00FF      move.w  #$ff, D7
0088B6: 4A6D 810A      tst.w   (-$7ef6,A5)
0088BA: 6606           bne     $88c2
0088BC: 4446           neg.w   D6
0088BE: 0646 FEC0      addi.w  #-$140, D6
0088C2: 3A06           move.w  D6, D5
0088C4: EF45           asl.w   #7, D5
0088C6: E446           asr.w   #2, D6
0088C8: 4845           swap    D5
0088CA: 4846           swap    D6
0088CC: 6124           bsr     $88f2
0088CE: 3F3C 0001      move.w  #$1, -(A7)
0088D2: 4EB8 0974      jsr     $974.w
0088D6: 544F           addq.w  #2, A7
0088D8: 60F4           bra     $88ce
0088DA: 5907           subq.b  #4, D7
0088DC: 630E           bls     $88ec
0088DE: 6112           bsr     $88f2
0088E0: 3F3C 0001      move.w  #$1, -(A7)
0088E4: 4EB8 0974      jsr     $974.w
0088E8: 544F           addq.w  #2, A7
0088EA: 60EE           bra     $88da
0088EC: 7E00           moveq   #$0, D7
0088EE: 4878 0B18      pea     $b18.w
0088F2: 1007           move.b  D7, D0
0088F4: E148           lsl.w   #8, D0
0088F6: 103C 0080      move.b  #$80, D0
0088FA: 3200           move.w  D0, D1
0088FC: 4840           swap    D0
0088FE: 3001           move.w  D1, D0
008900: 43D2           lea     (A2), A1
008902: 723F           moveq   #$3f, D1
008904: 4EB8 35F0      jsr     $35f0.w
008908: 303C 0200      move.w  #$200, D0
00890C: 9047           sub.w   D7, D0
00890E: C1C6           muls.w  D6, D0
008910: 3207           move.w  D7, D1
008912: D241           add.w   D1, D1
008914: D247           add.w   D7, D1
008916: D241           add.w   D1, D1
008918: D041           add.w   D1, D0
00891A: 9045           sub.w   D5, D0
00891C: B940           eor.w   D4, D0
00891E: 4840           swap    D0
008920: 4845           swap    D5
008922: 4846           swap    D6
008924: 343C 0200      move.w  #$200, D2
008928: 9447           sub.w   D7, D2
00892A: C5C6           muls.w  D6, D2
00892C: D441           add.w   D1, D2
00892E: 9445           sub.w   D5, D2
008930: B942           eor.w   D4, D2
008932: 3002           move.w  D2, D0
008934: 43EA 2000      lea     ($2000,A2), A1
008938: 723F           moveq   #$3f, D1
00893A: 4EF8 35F0      jmp     $35f0.w
