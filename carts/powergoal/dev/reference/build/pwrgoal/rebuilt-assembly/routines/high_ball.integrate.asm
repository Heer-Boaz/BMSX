; Live D7 word height integration and arithmetic shift
; C: logic/recovered_high_ball.c :: integrate
; Contract: factored-helper; source SHA256: 569a589854bca3ff059c59c713270952a9b4b805887d10e0abc690be6a500215
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031e70
; ADD.W D7 to actor+9a wraps as16bits; ASR.W1 sign-extends the wrapped accumulator into actor+0a. SUBQ.W3 updates liveD7. This helper never changes worldX/Y. Normal impulse42 yields29 nonnegative draw heights, peak157, followed by a negative landing update.
; Validation: build/pwrgoal/high-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031e70
031E70: DF6A009A                 add.w   D7, ($9a,A2)
031E74: 302A009A                 move.w  ($9a,A2), D0
031E78: E240                     asr.w   #1, D0
031E7A: 3540000A                 move.w  D0, ($a,A2)
031E7E: 5747                     subq.w  #3, D7
031E80: 4E75                     rts
