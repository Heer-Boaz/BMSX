006FA8: 4FD6                     lea     (A6), A7
006FAA: 4879 0000 70E0           pea     $70e0.l
006FB0: 4EB8 0B7E                jsr     $b7e.w
006FB4: 584F                     addq.w  #4, A7
006FB6: 51ED 0151                sf      ($151,A5)
006FBA: 51ED 0150                sf      ($150,A5)
006FBE: 4292                     clr.l   (A2)
006FC0: 422A 003B                clr.b   ($3b,A2)
006FC4: 50EA 003C                st      ($3c,A2)
006FC8: 257C 0041 3B48 0020      move.l  #$413b48, ($20,A2)
006FD0: 4CB2 0003 0162 0020 0006 movem.w ([$20,A2],$6), D0-D1
006FDA: 906A 0006                sub.w   ($6,A2), D0
006FDE: 926A 0008                sub.w   ($8,A2), D1
006FE2: 4EB8 4EA8                jsr     $4ea8.w
006FE6: 3541 000E                move.w  D1, ($e,A2)
006FEA: 1400                     move.b  D0, D2
006FEC: 322A 002E                move.w  ($2e,A2), D1
006FF0: 4EB8 4FB8                jsr     $4fb8.w
006FF4: 671C                     beq     $7012
006FF6: D000                     add.b   D0, D0
006FF8: 9202                     sub.b   D2, D1
006FFA: 6A02                     bpl     $6ffe
006FFC: 4401                     neg.b   D1
006FFE: B200                     cmp.b   D0, D1
007000: 6D10                     blt     $7012
007002: D12A 002F                add.b   D0, ($2f,A2)
007006: 022A 00FE 002F           andi.b  #$fe, ($2f,A2)
00700C: 356A 002E 002C           move.w  ($2e,A2), ($2c,A2)
007012: 302A 002E                move.w  ($2e,A2), D0
007016: 322A 000E                move.w  ($e,A2), D1
00701A: 4A6A 0030                tst.w   ($30,A2)
00701E: 6706                     beq     $7026
007020: 0C41 0400                cmpi.w  #$400, D1
007024: 6004                     bra     $702a
007026: 0C41 0500                cmpi.w  #$500, D1
00702A: 5EEA 003B                sgt     ($3b,A2)
00702E: 4A6D 0090                tst.w   ($90,A5)
007032: 6624                     bne     $7058
007034: 41EA 0030                lea     ($30,A2), A0
007038: 4A2A 003B                tst.b   ($3b,A2)
00703C: 670E                     beq     $704c
00703E: 5250                     addq.w  #1, (A0)
007040: 0C50 0010                cmpi.w  #$10, (A0)
007044: 6F0C                     ble     $7052
007046: 30BC 0010                move.w  #$10, (A0)
00704A: 6006                     bra     $7052
00704C: 5350                     subq.w  #1, (A0)
00704E: 6E02                     bgt     $7052
007050: 4250                     clr.w   (A0)
007052: 3550 0004                move.w  (A0), ($4,A2)
007056: 660C                     bne     $7064
007058: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
00705E: 4EBA 0B16                jsr     ($b16,PC) ; ($7b76)
007062: 6018                     bra     $707c
007064: 3210                     move.w  (A0), D1
007066: 4EB8 2062                jsr     $2062.w
00706A: D16A 0006                add.w   D0, ($6,A2)
00706E: D36A 0008                add.w   D1, ($8,A2)
007072: 4CAA 000C 0006           movem.w ($6,A2), D2-D3
007078: 4EBA 0B28                jsr     ($b28,PC) ; ($7ba2)
00707C: 3F3C 0001                move.w  #$1, -(A7)
007080: 4EB8 0974                jsr     $974.w
007084: 544F                     addq.w  #2, A7
007086: 6000 FF48                bra     $6fd0
