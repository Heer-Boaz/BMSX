; powergoal_ai_accelerate
; C: logic/recovered_ai.c :: powergoal_ai_accelerate
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fab6
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fab6
02FAB6: 302A0088                 move.w  ($88,A2), D0
02FABA: B042                     cmp.w   D2, D0
02FABC: 641C                     bcc     $2fada
02FABE: B06A0044                 cmp.w   ($44,A2), D0
02FAC2: 651C                     bcs     $2fae0
02FAC4: 3202                     move.w  D2, D1
02FAC6: 9240                     sub.w   D0, D1
02FAC8: E849                     lsr.w   #4, D1
02FACA: 6602                     bne     $2face
02FACC: 7201                     moveq   #$1, D1
02FACE: D041                     add.w   D1, D0
02FAD0: B042                     cmp.w   D2, D0
02FAD2: 6406                     bcc     $2fada
02FAD4: 35400088                 move.w  D0, ($88,A2)
02FAD8: 4E75                     rts
02FADA: 35420088                 move.w  D2, ($88,A2)
02FADE: 4E75                     rts
02FAE0: 356A00440088             move.w  ($44,A2), ($88,A2)
02FAE6: 4E75                     rts
