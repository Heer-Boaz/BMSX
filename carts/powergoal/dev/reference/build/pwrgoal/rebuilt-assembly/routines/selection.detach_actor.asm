; detach_actor
; C: logic/recovered_selection.c :: detach_actor
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c0c6, 0x02c0f4, 0x02c142, 0x02c18a, 0x02c1f4, 0x02c360, 0x02c3c6, 0x02c434, 0x02c496
; C factoring of repeated instructions: write actor+6e=ffff and clear byte1 bit7. Some paths separately invalidate controller+6 or reset its timer, and those writes remain in their calling branches.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c0c6
02C0C6: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C0CC: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c0f4
02C0F4: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C0FA: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c142
02C142: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C148: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c18a
02C18A: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C190: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c1f4
02C1F4: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C1FA: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c360
02C360: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C366: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c3c6
02C3C6: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C3CC: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c434
02C434: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C43A: 08AB00070001             bclr    #$7, ($1,A3)

; Code interval begins at 0x02c496
02C496: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C49C: 08AB00070001             bclr    #$7, ($1,A3)
