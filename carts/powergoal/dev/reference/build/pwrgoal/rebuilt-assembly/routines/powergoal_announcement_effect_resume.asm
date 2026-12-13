; Afzonderlijke GOAL-effecttaken
; C: logic/recovered_announcement.c :: powergoal_announcement_effect_resume
; Contract: coroutine; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x008858, 0x008878, 0x0088da
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x008858
008858: 4FEFFF00                 lea     (-$100,A7), A7
00885C: 41D7                     lea     (A7), A0
00885E: 91CD                     suba.l  A5, A0
008860: 3B480164                 move.w  A0, ($164,A5)
008864: 3F3C0001                 move.w  #$1, -(A7)
008868: 4EB80974                 jsr     $974.w
00886C: 544F                     addq.w  #2, A7
00886E: 4A6D0164                 tst.w   ($164,A5)
008872: 66F0                     bne     $8864
008874: 4EF80B18                 jmp     $b18.w
008878: 4879000088DA             pea     $88da.l
00887E: 4EB80B7E                 jsr     $b7e.w
008882: 584F                     addq.w  #4, A7
008884: 45F900628060             lea     $628060.l, A2
00888A: D4ED810C                 adda.w  (-$7ef4,A5), A2
00888E: 783F                     moveq   #$3f, D4
008890: 3C3C0000                 move.w  #$0, D6
008894: 3E3C00FF                 move.w  #$ff, D7
008898: 4A6D810A                 tst.w   (-$7ef6,A5)
00889C: 6606                     bne     $88a4
00889E: 4446                     neg.w   D6
0088A0: 0646FEC0                 addi.w  #-$140, D6
0088A4: 3A06                     move.w  D6, D5
0088A6: EF45                     asl.w   #7, D5
0088A8: E446                     asr.w   #2, D6
0088AA: 4845                     swap    D5
0088AC: 4846                     swap    D6
0088AE: 3C3CFEC0                 move.w  #$fec0, D6
0088B2: 3E3C00FF                 move.w  #$ff, D7
0088B6: 4A6D810A                 tst.w   (-$7ef6,A5)
0088BA: 6606                     bne     $88c2
0088BC: 4446                     neg.w   D6
0088BE: 0646FEC0                 addi.w  #-$140, D6
0088C2: 3A06                     move.w  D6, D5
0088C4: EF45                     asl.w   #7, D5
0088C6: E446                     asr.w   #2, D6
0088C8: 4845                     swap    D5
0088CA: 4846                     swap    D6
0088CC: 6124                     bsr     $88f2
0088CE: 3F3C0001                 move.w  #$1, -(A7)
0088D2: 4EB80974                 jsr     $974.w
0088D6: 544F                     addq.w  #2, A7
0088D8: 60F4                     bra     $88ce
0088DA: 5907                     subq.b  #4, D7
0088DC: 630E                     bls     $88ec
0088DE: 6112                     bsr     $88f2
0088E0: 3F3C0001                 move.w  #$1, -(A7)
0088E4: 4EB80974                 jsr     $974.w
0088E8: 544F                     addq.w  #2, A7
0088EA: 60EE                     bra     $88da
0088EC: 7E00                     moveq   #$0, D7
0088EE: 48780B18                 pea     $b18.w
0088F2: 1007                     move.b  D7, D0
0088F4: E148                     lsl.w   #8, D0
0088F6: 103C0080                 move.b  #$80, D0
0088FA: 3200                     move.w  D0, D1
0088FC: 4840                     swap    D0
0088FE: 3001                     move.w  D1, D0
008900: 43D2                     lea     (A2), A1
008902: 723F                     moveq   #$3f, D1
008904: 4EB835F0                 jsr     $35f0.w
008908: 303C0200                 move.w  #$200, D0
00890C: 9047                     sub.w   D7, D0
00890E: C1C6                     muls.w  D6, D0
008910: 3207                     move.w  D7, D1
008912: D241                     add.w   D1, D1
008914: D247                     add.w   D7, D1
008916: D241                     add.w   D1, D1
008918: D041                     add.w   D1, D0
00891A: 9045                     sub.w   D5, D0
00891C: B940                     eor.w   D4, D0
00891E: 4840                     swap    D0
008920: 4845                     swap    D5
008922: 4846                     swap    D6
008924: 343C0200                 move.w  #$200, D2
008928: 9447                     sub.w   D7, D2
00892A: C5C6                     muls.w  D6, D2
00892C: D441                     add.w   D1, D2
00892E: 9445                     sub.w   D5, D2
008930: B942                     eor.w   D4, D2
008932: 3002                     move.w  D2, D0
008934: 43EA2000                 lea     ($2000,A2), A1
008938: 723F                     moveq   #$3f, D1
00893A: 4EF835F0                 jmp     $35f0.w
