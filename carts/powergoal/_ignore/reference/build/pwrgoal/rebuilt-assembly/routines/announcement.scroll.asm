; Scrollwoord en queueacceptatie
; C: logic/recovered_announcement.c :: scroll
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00861a
; 8640 is de expliciete foutgrens. De fouttekst en debugloop worden niet als gereconstrueerde gameflow opgenomen.
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00861a
00861A: 226E0024                 movea.l ($24,A6), A1
00861E: 302E002C                 move.w  ($2c,A6), D0
008622: D06E002A                 add.w   ($2a,A6), D0
008626: 3D40002C                 move.w  D0, ($2c,A6)
00862A: 0A40003F                 eori.w  #$3f, D0
00862E: 3200                     move.w  D0, D1
008630: 4840                     swap    D0
008632: 3001                     move.w  D1, D0
008634: 322E0028                 move.w  ($28,A6), D1
008638: 4EB835F0                 jsr     $35f0.w
00863C: 6602                     bne     $8640
00863E: 4E75                     rts
