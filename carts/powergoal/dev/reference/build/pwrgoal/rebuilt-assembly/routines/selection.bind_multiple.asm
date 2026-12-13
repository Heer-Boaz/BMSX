; bind_multiple
; C: logic/recovered_selection.c :: bind_multiple
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c4d8, 0x02c4de
; The timer is set to36 at2c4f2, then the code falls through the original input/timer helper, leaving35. This overlaps the preceding binding and latching mappings intentionally.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c4d8
02C4D8: 08EB00070001             bset    #$7, ($1,A3)
02C4DE: 214B0008                 move.l  A3, ($8,A0)
02C4E2: 316B00240006             move.w  ($24,A3), ($6,A0)
02C4E8: 37680004006E             move.w  ($4,A0), ($6e,A3)
02C4EE: 2748006A                 move.l  A0, ($6a,A3)
02C4F2: 317C0024002C             move.w  #$24, ($2c,A0)
02C4F8: 27500028                 move.l  (A0), ($28,A3)
02C4FC: 4A68002C                 tst.w   ($2c,A0)
02C500: 6B04                     bmi     $2c506
02C502: 5368002C                 subq.w  #1, ($2c,A0)
02C506: 4E75                     rts
