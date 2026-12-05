; Original1fbe RNG word update
; C: logic/recovered_goal_actor.c :: random_word
; Contract: factored-helper; source SHA256: 80b767153d5d914f4818ac3b118a9ee50a4bbce9466606fe71439bfb5b187c66
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x001fbe
; XOR9630, SUB6553 and ROL.W2 write the same40e860 seed word.
; Validation: build/pwrgoal/goal-actor/validation.json
;

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts
