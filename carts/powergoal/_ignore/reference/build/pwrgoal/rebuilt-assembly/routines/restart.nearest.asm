; Measure ten roster actors, select only the first nine
; C: logic/recovered_restart.c :: nearest
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00503a, 0x005070
; 503a writes high16 of wrapping sum of squared signed WORD deltas to each of ten actor+86 fields; zero actorword receivesffff.5070 considers only nine entries, requires positive signed actorword, compares unsigned distance and keeps the first equal candidate. A1 pool and D7 are preserved, A0 is the selected actor. Its final TST.W drives the caller retry.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00503a
00503A: 48E70140                 movem.l D7/A1, -(A7)
00503E: 7E09                     moveq   #$9, D7
005040: 4A51                     tst.w   (A1)
005042: 6608                     bne     $504c
005044: 337CFFFF0086             move.w  #$ffff, ($86,A1)
00504A: 6016                     bra     $5062
00504C: 4CA900030006             movem.w ($6,A1), D0-D1
005052: 9042                     sub.w   D2, D0
005054: 9243                     sub.w   D3, D1
005056: C1C0                     muls.w  D0, D0
005058: C3C1                     muls.w  D1, D1
00505A: D081                     add.l   D1, D0
00505C: 4840                     swap    D0
00505E: 33400086                 move.w  D0, ($86,A1)
005062: 43E90100                 lea     ($100,A1), A1
005066: 51CFFFD8                 dbra    D7, $5040
00506A: 4CDF0280                 movem.l (A7)+, D7/A1
00506E: 4E75                     rts
005070: 61C8                     bsr     $503a
005072: 2F09                     move.l  A1, -(A7)
005074: 70FF                     moveq   #-$1, D0
005076: 2049                     movea.l A1, A0
005078: 7208                     moveq   #$8, D1
00507A: 4A51                     tst.w   (A1)
00507C: 6F0C                     ble     $508a
00507E: B0690086                 cmp.w   ($86,A1), D0
005082: 6306                     bls     $508a
005084: 2049                     movea.l A1, A0
005086: 30290086                 move.w  ($86,A1), D0
00508A: 43E90100                 lea     ($100,A1), A1
00508E: 51C9FFEA                 dbra    D1, $507a
005092: 4A50                     tst.w   (A0)
005094: 225F                     movea.l (A7)+, A1
005096: 4E75                     rts
