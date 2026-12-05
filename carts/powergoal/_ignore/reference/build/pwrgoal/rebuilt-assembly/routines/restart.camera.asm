; Original corner and normal camera target parameters
; C: logic/recovered_restart.c :: camera
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006e5a, 0x006ea0
; 6e5a sets target parameters0/100 and flagbit6.6ea0 requests task36 restart and sets68/58 before the shared flag tail. This is camera state, not controller binding.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006e5a
006E5A: 3B7C00000138             move.w  #$0, ($138,A5)
006E60: 3B7C0100013A             move.w  #$100, ($13a,A5)
006E66: 6058                     bra     $6ec0

; Code interval begins at 0x006ea0
006EA0: 3F3C0036                 move.w  #$36, -(A7)
006EA4: 4EB80A80                 jsr     $a80.w
006EA8: 544F                     addq.w  #2, A7
006EAA: 3B7C00680138             move.w  #$68, ($138,A5)
006EB0: 3B7C0058013A             move.w  #$58, ($13a,A5)
006EB6: 6008                     bra     $6ec0

; Code interval begins at 0x006ec0
006EC0: 08ED0006013E             bset    #$6, ($13e,A5)
006EC6: 4E75                     rts
