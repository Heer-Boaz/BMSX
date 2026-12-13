00F550: 4879 0001 68D6 pea     $168d6.l
00F556: 4EB8 0B7E      jsr     $b7e.w
00F55A: 584F           addq.w  #4, A7
00F55C: 4EB8 6E68      jsr     $6e68.w
00F560: 2F3C 0000 F4F6 move.l  #$f4f6, -(A7)
00F566: 3F3C 0007      move.w  #$7, -(A7)
00F56A: 4EB8 0A8A      jsr     $a8a.w
00F56E: 5C4F           addq.w  #6, A7
00F570: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
00F576: 4EB8 4580      jsr     $4580.w
00F57A: 3202           move.w  D2, D1
00F57C: 0641 0120      addi.w  #$120, D1
00F580: 0C41 0240      cmpi.w  #$240, D1
00F584: 6446           bcc     $f5cc
00F586: 302D E860      move.w  (-$17a0,A5), D0
00F58A: 0240 0078      andi.w  #$78, D0
00F58E: 47FB 0120 FEE6 lea     (-$11a,PC,D0.w), A3
00F594: 2E1B           move.l  (A3)+, D7
00F596: 7A00           moveq   #$0, D5
00F598: 3A2A 0020      move.w  ($20,A2), D5
00F59C: 0812 0000      btst    #$0, (A2)
00F5A0: 6706           beq     $f5a8
00F5A2: 08C5 000F      bset    #$f, D5
00F5A6: 4447           neg.w   D7
00F5A8: 4845           swap    D5
00F5AA: 302D 39CA      move.w  ($39ca,A5), D0
00F5AE: 322D 3A4A      move.w  ($3a4a,A5), D1
00F5B2: 4A85           tst.l   D5
00F5B4: 6A02           bpl     $f5b8
00F5B6: C141           exg     D0, D1
00F5B8: 9041           sub.w   D1, D0
00F5BA: 265B           movea.l (A3)+, A3
00F5BC: 4EB8 1FBE      jsr     $1fbe.w
00F5C0: C0DB           mulu.w  (A3)+, D0
00F5C2: 4840           swap    D0
00F5C4: 47F3 0200      lea     (A3,D0.w*2), A3
00F5C8: D6D3           adda.w  (A3), A3
00F5CA: 4ED3           jmp     (A3)
00F5CC: 3F3C 0001      move.w  #$1, -(A7)
00F5D0: 4EB8 0974      jsr     $974.w
00F5D4: 544F           addq.w  #2, A7
00F5D6: 6098           bra     $f570
00F5D8: 7E27           moveq   #$27, D7
00F5DA: 4EBA 169E      jsr     ($169e,PC) ; ($10c7a)
00F5DE: 4EBA 179C      jsr     ($179c,PC) ; ($10d7c)
00F5E2: 3F3C 0001      move.w  #$1, -(A7)
00F5E6: 4EB8 0974      jsr     $974.w
00F5EA: 544F           addq.w  #2, A7
00F5EC: 51CF FFEC      dbra    D7, $f5da
