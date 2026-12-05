; powergoal_ai_approach_speed
; C: logic/recovered_ai.c :: powergoal_ai_approach_speed
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fae8
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fae8
02FAE8: 3002                     move.w  D2, D0
02FAEA: 906A0088                 sub.w   ($88,A2), D0
02FAEE: 6714                     beq     $2fb04
02FAF0: E640                     asr.w   #3, D0
02FAF2: 6602                     bne     $2faf6
02FAF4: 7001                     moveq   #$1, D0
02FAF6: D06A0088                 add.w   ($88,A2), D0
02FAFA: B440                     cmp.w   D0, D2
02FAFC: 6E06                     bgt     $2fb04
02FAFE: 35400088                 move.w  D0, ($88,A2)
02FB02: 4E75                     rts
02FB04: 35420088                 move.w  D2, ($88,A2)
02FB08: 4E75                     rts
