007A64: 4879 0000 70E0 pea     $70e0.l
007A6A: 4EB8 0B7E      jsr     $b7e.w
007A6E: 584F           addq.w  #4, A7
007A70: 47FA FFCC      lea     (-$34,PC) ; ($7a3e), A3
007A74: 3E1B           move.w  (A3)+, D7
007A76: 5347           subq.w  #1, D7
007A78: 6E18           bgt     $7a92
007A7A: 544B           addq.w  #2, A3
007A7C: 3E1B           move.w  (A3)+, D7
007A7E: 673C           beq     $7abc
007A80: 6A10           bpl     $7a92
007A82: 4887           ext.w   D7
007A84: 3F3C 0071      move.w  #$71, -(A7)
007A88: 4EB8 1886      jsr     $1886.w
007A8C: 548F           addq.l  #2, A7
007A8E: 51ED 07A2      sf      ($7a2,A5)
007A92: 4CAA 000C 0006 movem.w ($6,A2), D2-D3
007A98: 4EB8 4580      jsr     $4580.w
007A9C: 4EB8 4730      jsr     $4730.w
007AA0: 7000           moveq   #$0, D0
007AA2: 302D FC48      move.w  (-$3b8,A5), D0
007AA6: 303B 0290      move.w  (-$70,PC,D0.w*2), D0
007AAA: D053           add.w   (A3), D0
007AAC: 4EBA 0128      jsr     ($128,PC) ; ($7bd6)
007AB0: 3F3C 0001      move.w  #$1, -(A7)
007AB4: 4EB8 0974      jsr     $974.w
007AB8: 544F           addq.w  #2, A7
007ABA: 60BA           bra     $7a76
007ABC: 022A 00FC 0001 andi.b  #$fc, ($1,A2)
007AC2: 50EA 003C      st      ($3c,A2)
007AC6: 6000 F4E0      bra     $6fa8
