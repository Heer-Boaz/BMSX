; force_keeper
; C: logic/recovered_selection.c :: force_keeper
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c112, 0x02c3e4
; C factoring of duplicated original condition prefixes; these ranges are not callable ROM subroutines.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c112
02C112: 0C6D00030090             cmpi.w  #$3, ($90,A5)
02C118: 6606                     bne     $2c120
02C11A: 4A6D06D6                 tst.w   ($6d6,A5)
02C11E: 6618                     bne     $2c138
02C120: 082D0006F7B5             btst    #$6, (-$84b,A5)
02C126: 6730                     beq     $2c158
02C128: 266A004C                 movea.l ($4c,A2), A3
02C12C: D6FC0A00                 adda.w  #$a00, A3
02C130: 0C6B05800072             cmpi.w  #$580, ($72,A3)
02C136: 6220                     bhi     $2c158

; Code interval begins at 0x02c3e4
02C3E4: 0C6D00030090             cmpi.w  #$3, ($90,A5)
02C3EA: 6606                     bne     $2c3f2
02C3EC: 4A6D06D6                 tst.w   ($6d6,A5)
02C3F0: 6618                     bne     $2c40a
02C3F2: 082D0006F7B5             btst    #$6, (-$84b,A5)
02C3F8: 6760                     beq     $2c45a
02C3FA: 266A004C                 movea.l ($4c,A2), A3
02C3FE: D6FC0A00                 adda.w  #$a00, A3
02C402: 0C6B05800072             cmpi.w  #$580, ($72,A3)
02C408: 6250                     bhi     $2c45a
