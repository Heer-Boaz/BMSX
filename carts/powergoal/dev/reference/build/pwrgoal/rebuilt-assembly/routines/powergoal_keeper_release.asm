; Keeperworp en keepertrap vrijgeven
; C: logic/recovered_keeper.c :: powergoal_keeper_release
; Contract: reconstructed; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00d44c, 0x01f978, 0x01f9cc
; De oorspronkelijke callsites leveren geluid-stop/start, baltaak-resume en afstandsgebonden launch aan.
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00d44c
00D44C: 3F3C00A8                 move.w  #$a8, -(A7)
00D450: 4EB81A4E                 jsr     $1a4e.w
00D454: 548F                     addq.l  #2, A7
00D456: 4E75                     rts

; Code interval begins at 0x01f978
01F978: 13FC00FF0041033B         move.b  #$ff, $41033b.l
01F980: 4EB90000D44C             jsr     $d44c.l
01F986: 3F3C001F                 move.w  #$1f, -(A7)
01F98A: 4EB80A36                 jsr     $a36.w
01F98E: 544F                     addq.w  #2, A7
01F990: 3F3C005B                 move.w  #$5b, -(A7)
01F994: 4EB81886                 jsr     $1886.w
01F998: 548F                     addq.l  #2, A7
01F99A: 4EBA00FC                 jsr     ($fc,PC) ; ($1fa98)
01F99E: 6B18                     bmi     $1f9b8
01F9A0: 422D079C                 clr.b   ($79c,A5)
01F9A4: 302A005E                 move.w  ($5e,A2), D0
01F9A8: 323C1000                 move.w  #$1000, D1
01F9AC: 343C0030                 move.w  #$30, D2
01F9B0: 4EB90002B0F0             jsr     $2b0f0.l
01F9B6: 4E75                     rts
01F9B8: 302A005E                 move.w  ($5e,A2), D0
01F9BC: 322E002C                 move.w  ($2c,A6), D1
01F9C0: 343C0030                 move.w  #$30, D2
01F9C4: 4EB90002B0F0             jsr     $2b0f0.l
01F9CA: 4E75                     rts
01F9CC: 13FC00FF0041033B         move.b  #$ff, $41033b.l
01F9D4: 4EB90000D44C             jsr     $d44c.l
01F9DA: 3F3C001F                 move.w  #$1f, -(A7)
01F9DE: 4EB80A36                 jsr     $a36.w
01F9E2: 544F                     addq.w  #2, A7
01F9E4: 3F3C007C                 move.w  #$7c, -(A7)
01F9E8: 4EB81886                 jsr     $1886.w
01F9EC: 548F                     addq.l  #2, A7
01F9EE: 4EBA00A8                 jsr     ($a8,PC) ; ($1fa98)
01F9F2: 6B18                     bmi     $1fa0c
01F9F4: 422D079C                 clr.b   ($79c,A5)
01F9F8: 302A005E                 move.w  ($5e,A2), D0
01F9FC: 323C1800                 move.w  #$1800, D1
01FA00: 343C0040                 move.w  #$40, D2
01FA04: 4EB90002B01E             jsr     $2b01e.l
01FA0A: 4E75                     rts
01FA0C: 302A005E                 move.w  ($5e,A2), D0
01FA10: 322E002C                 move.w  ($2c,A6), D1
01FA14: 343C0030                 move.w  #$30, D2
01FA18: 4EB90002B01E             jsr     $2b01e.l
01FA1E: 4E75                     rts
