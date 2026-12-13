; Binnenkomende tekst en smalle tekens
; C: logic/recovered_announcement.c :: incoming
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x008578
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x008578
008578: 47D6                     lea     (A6), A3
00857A: 49EE0010                 lea     ($10,A6), A4
00857E: 323CC600                 move.w  #$c600, D1
008582: D26D0166                 add.w   ($166,A5), D1
008586: 3C2E0030                 move.w  ($30,A6), D6
00858A: 48C6                     ext.l   D6
00858C: 1A2E0032                 move.b  ($32,A6), D5
008590: 49C5                     extb.l  D5; (2+)
008592: 2805                     move.l  D5, D4
008594: D844                     add.w   D4, D4
008596: D844                     add.w   D4, D4
008598: 2053                     movea.l (A3), A0
00859A: 2254                     movea.l (A4), A1
00859C: 1011                     move.b  (A1), D0
00859E: 6742                     beq     $85e2
0085A0: 4880                     ext.w   D0
0085A2: DB94                     add.l   D5, (A4)
0085A4: 0C000020                 cmpi.b  #$20, D0
0085A8: 6706                     beq     $85b0
0085AA: 0C000049                 cmpi.b  #$49, D0
0085AE: 662C                     bne     $85dc
0085B0: 4A44                     tst.w   D4
0085B2: 6A02                     bpl     $85b6
0085B4: D0C4                     adda.w  D4, A0
0085B6: 4EB85D5E                 jsr     $5d5e.w
0085BA: 9993                     sub.l   D4, (A3)
0085BC: 2053                     movea.l (A3), A0
0085BE: 2254                     movea.l (A4), A1
0085C0: 1011                     move.b  (A1), D0
0085C2: 671E                     beq     $85e2
0085C4: 4880                     ext.w   D0
0085C6: DB94                     add.l   D5, (A4)
0085C8: 0C000020                 cmpi.b  #$20, D0
0085CC: 6706                     beq     $85d4
0085CE: 0C000049                 cmpi.b  #$49, D0
0085D2: 6608                     bne     $85dc
0085D4: 4A44                     tst.w   D4
0085D6: 6A06                     bpl     $85de
0085D8: D0C4                     adda.w  D4, A0
0085DA: 6002                     bra     $85de
0085DC: 9993                     sub.l   D4, (A3)
0085DE: 4EB85D5E                 jsr     $5d5e.w
0085E2: 999B                     sub.l   D4, (A3)+
0085E4: 584C                     addq.w  #4, A4
0085E6: 51CEFFB0                 dbra    D6, $8598
0085EA: 4E75                     rts
