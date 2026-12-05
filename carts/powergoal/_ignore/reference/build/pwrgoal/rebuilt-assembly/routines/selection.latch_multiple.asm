; latch_multiple
; C: logic/recovered_selection.c :: latch_multiple
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c4f8
; Copies four input bytes, conditionally decrements signed switch timer and returns. Used as both a callable helper and a fall-through shared tail.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c4f8
02C4F8: 27500028                 move.l  (A0), ($28,A3)
02C4FC: 4A68002C                 tst.w   ($2c,A0)
02C500: 6B04                     bmi     $2c506
02C502: 5368002C                 subq.w  #1, ($2c,A0)
02C506: 4E75                     rts
