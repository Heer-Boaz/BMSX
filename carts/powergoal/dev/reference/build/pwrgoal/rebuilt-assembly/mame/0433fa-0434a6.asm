0433FA: 41F9 0061 C52A lea     $61c52a.l, A0
043400: 3C3C 9400      move.w  #$9400, D6
043404: 4EBA E492      jsr     (-$1b6e,PC) ; ($41898)
043408: 302A 0026      move.w  ($26,A2), D0
04340C: 1C3C 003A      move.b  #$3a, D6
043410: 3106           move.w  D6, -(A0)
043412: 4EBA 00AA      jsr     ($aa,PC) ; ($434be)
043416: 41F9 0061 C428 lea     $61c428.l, A0
04341C: 4EBA E5C8      jsr     (-$1a38,PC) ; ($419e6)
043420: 41F9 0061 C32E lea     $61c32e.l, A0
043426: 43D4           lea     (A4), A1
043428: 4EB8 269C      jsr     $269c.w
04342C: 2007           move.l  D7, D0
04342E: 4840           swap    D0
043430: 4EBA 008C      jsr     ($8c,PC) ; ($434be)
043434: 41FA FD48      lea     (-$2b8,PC) ; ($4317e), A0
043438: 303C 0408      move.w  #$408, D0
04343C: 223C 0004 0010 move.l  #$40010, D1
043442: 4EB8 38F8      jsr     $38f8.w
043446: 7008           moveq   #$8, D0
043448: 7202           moveq   #$2, D1
04344A: 4EB8 38EA      jsr     $38ea.w
04344E: 3F3C 0001      move.w  #$1, -(A7)
043452: 4EB8 0974      jsr     $974.w
043456: 544F           addq.w  #2, A7
043458: 4A2D 23C2      tst.b   ($23c2,A5)
04345C: 66F0           bne     $4344e
04345E: 41F9 0061 02B4 lea     $6102b4.l, A0
043464: 4290           clr.l   (A0)
043466: 42A0           clr.l   -(A0)
043468: 42A0           clr.l   -(A0)
04346A: 41F9 0061 C5BA lea     $61c5ba.l, A0
043470: 7012           moveq   #$12, D0
043472: 7206           moveq   #$6, D1
043474: 4EB8 1F98      jsr     $1f98.w
043478: 426D 8124      clr.w   (-$7edc,A5)
04347C: 426D 811C      clr.w   (-$7ee4,A5)
043480: 303C 8005      move.w  #$8005, D0
043484: 7202           moveq   #$2, D1
043486: 4EB8 37B8      jsr     $37b8.w
04348A: 3F3C 0001      move.w  #$1, -(A7)
04348E: 4EB8 0974      jsr     $974.w
043492: 544F           addq.w  #2, A7
043494: 3F3C 002B      move.w  #$2b, -(A7)
043498: 4EB8 0B8A      jsr     $b8a.w
04349C: 544F           addq.w  #2, A7
04349E: 426D 23C2      clr.w   ($23c2,A5)
0434A2: 4EF8 0B18      jmp     $b18.w
