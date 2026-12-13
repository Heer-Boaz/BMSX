; Original four-unit byte facing correction while awaiting announcement
; C: logic/recovered_restart.c :: face_start
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x010a8c
; 4fb8 returns sign of lowbyte target-facing difference.10a8c doubles that byte twice and adds only actor+5f; facing highbyte is retained. Nonzero change copies full facingword to actor+5c.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004fb8
004FB8: 9001                     sub.b   D1, D0
004FBA: 6604                     bne     $4fc0
004FBC: 4880                     ext.w   D0
004FBE: 4E75                     rts
004FC0: 5BC0                     smi     D0
004FC2: 00000001                 ori.b   #$1, D0
004FC6: 4880                     ext.w   D0
004FC8: 4E75                     rts

; Code interval begins at 0x010a8c
010A8C: 302A000C                 move.w  ($c,A2), D0
010A90: 322A005E                 move.w  ($5e,A2), D1
010A94: 4EB84FB8                 jsr     $4fb8.w
010A98: 670E                     beq     $10aa8
010A9A: D000                     add.b   D0, D0
010A9C: D000                     add.b   D0, D0
010A9E: D12A005F                 add.b   D0, ($5f,A2)
010AA2: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
010AA8: 4A00                     tst.b   D0
010AAA: 4E75                     rts
