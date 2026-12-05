; bind_actor
; C: logic/recovered_selection.c :: bind_actor
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c1a2, 0x02c1a8, 0x02c4d8, 0x02c4de
; C factoring of shared tails. set_human=false corresponds to jumping directly to2c1a8/2c4de, preserving the original omission of the bit7 write.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c1a2
02C1A2: 08EB00070001             bset    #$7, ($1,A3)
02C1A8: 214B0008                 move.l  A3, ($8,A0)
02C1AC: 316B00240006             move.w  ($24,A3), ($6,A0)
02C1B2: 37680004006E             move.w  ($4,A0), ($6e,A3)
02C1B8: 2748006A                 move.l  A0, ($6a,A3)

; Code interval begins at 0x02c4d8
02C4D8: 08EB00070001             bset    #$7, ($1,A3)
02C4DE: 214B0008                 move.l  A3, ($8,A0)
02C4E2: 316B00240006             move.w  ($24,A3), ($6,A0)
02C4E8: 37680004006E             move.w  ($4,A0), ($6e,A3)
02C4EE: 2748006A                 move.l  A0, ($6a,A3)
