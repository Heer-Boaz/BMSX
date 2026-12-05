; Original backwards16-bit character writes
; C: logic/recovered_goal_result.c :: text
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00269c
; MOVE.B replaces only D6.low; the style highbyte is retained. Null terminates without a write and A0 decreases by2 per actual character.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00269c
00269C: 1C19                     move.b  (A1)+, D6
00269E: 6704                     beq     $26a4
0026A0: 3106                     move.w  D6, -(A0)
0026A2: 60F8                     bra     $269c
0026A4: 4E75                     rts
