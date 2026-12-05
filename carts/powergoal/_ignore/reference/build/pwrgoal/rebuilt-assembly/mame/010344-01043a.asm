010344: 0892 0007      bclr    #$7, (A2)
010348: 4879 0001 68D6 pea     $168d6.l
01034E: 4EB8 0B7E      jsr     $b7e.w
010352: 584F           addq.w  #4, A7
010354: 47FA FFDC      lea     (-$24,PC) ; ($10332), A3
010358: 7A01           moveq   #$1, D5
01035A: 302D 8114      move.w  (-$7eec,A5), D0
01035E: 322A 0024      move.w  ($24,A2), D1
010362: C045           and.w   D5, D0
010364: C245           and.w   D5, D1
010366: 9001           sub.b   D1, D0
010368: 1A00           move.b  D0, D5
01036A: 6606           bne     $10372
01036C: 49FA 00B4      lea     ($b4,PC) ; ($10422), A4
010370: 6004           bra     $10376
010372: 49FA 0A08      lea     ($a08,PC) ; ($10d7c), A4
010376: 3E1B           move.w  (A3)+, D7
010378: 5347           subq.w  #1, D7
01037A: 6E0A           bgt     $10386
01037C: 544B           addq.w  #2, A3
01037E: 3E1B           move.w  (A3)+, D7
010380: 6A04           bpl     $10386
010382: D6C7           adda.w  D7, A3
010384: 60F0           bra     $10376
010386: 206D 1B8A      movea.l ($1b8a,A5), A0
01038A: 1010           move.b  (A0), D0
01038C: 1212           move.b  (A2), D1
01038E: B300           eor.b   D1, D0
010390: 0200 0001      andi.b  #$1, D0
010394: 6620           bne     $103b6
010396: 0C6A 0005 0024 cmpi.w  #$5, ($24,A2)
01039C: 6C18           bge     $103b6
01039E: 302A 0008      move.w  ($8,A2), D0
0103A2: 0640 FD80      addi.w  #-$280, D0
0103A6: 0440 1B00      subi.w  #$1b00, D0
0103AA: 54C6           scc     D6
0103AC: 6408           bcc     $103b6
0103AE: 4CA8 0003 0006 movem.w ($6,A0), D0-D1
0103B4: 6008           bra     $103be
0103B6: 303C 0000      move.w  #$0, D0
0103BA: 323C 1000      move.w  #$1000, D1
0103BE: 906A 0006      sub.w   ($6,A2), D0
0103C2: 926A 0008      sub.w   ($8,A2), D1
0103C6: 4EB8 4EA8      jsr     $4ea8.w
0103CA: 0C41 0400      cmpi.w  #$400, D1
0103CE: 6E0C           bgt     $103dc
0103D0: 7240           moveq   #$40, D1
0103D2: 4A05           tst.b   D5
0103D4: 6604           bne     $103da
0103D6: D001           add.b   D1, D0
0103D8: 6002           bra     $103dc
0103DA: 9001           sub.b   D1, D0
0103DC: 322A 005C      move.w  ($5c,A2), D1
0103E0: 4EB8 4FB8      jsr     $4fb8.w
0103E4: 4A06           tst.b   D6
0103E6: 6706           beq     $103ee
0103E8: D000           add.b   D0, D0
0103EA: D000           add.b   D0, D0
0103EC: D000           add.b   D0, D0
0103EE: D200           add.b   D0, D1
0103F0: 3541 005C      move.w  D1, ($5c,A2)
0103F4: 3541 005E      move.w  D1, ($5e,A2)
0103F8: 302A 0088      move.w  ($88,A2), D0
0103FC: 322A 0040      move.w  ($40,A2), D1
010400: 5041           addq.w  #8, D1
010402: 5240           addq.w  #1, D0
010404: B041           cmp.w   D1, D0
010406: 6F02           ble     $1040a
010408: 3001           move.w  D1, D0
01040A: 3540 0088      move.w  D0, ($88,A2)
01040E: 4EBA 086A      jsr     ($86a,PC) ; ($10c7a)
010412: 4E94           jsr     (A4)
010414: 3F3C 0001      move.w  #$1, -(A7)
010418: 4EB8 0974      jsr     $974.w
01041C: 544F           addq.w  #2, A7
01041E: 6000 FF58      bra     $10378
010422: 4EBA 092E      jsr     ($92e,PC) ; ($10d52)
010426: 4EBA D6AC      jsr     (-$2954,PC) ; ($dad4)
01042A: 302D FC48      move.w  (-$3b8,A5), D0
01042E: 303B 0320 FEFC move.w  (-$104,PC,D0.w*2), D0
010434: D053           add.w   (A3), D0
010436: 4EFA 099E      jmp     ($99e,PC) ; ($10dd6)
