; Palettaakslot kiezen en aanvragen
; C: logic/recovered_announcement.c :: palette_start
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0038f8
; De native helper bundelt de callerparameters met de originele slotselectie. Taakuitvoering blijft afzonderlijk.
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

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
