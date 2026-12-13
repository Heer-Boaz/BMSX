; Original two queued line-RAM fills
; C: logic/recovered_goal_result.c :: lines
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x009fc0
; Each word position is XOR003f and duplicated into a long;35f0 requests64 longs atA2 andA2-200. Enqueue failure is ignored by this original caller.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x009fc0
009FC0: 43D2                     lea     (A2), A1
009FC2: 3002                     move.w  D2, D0
009FC4: 0A40003F                 eori.w  #$3f, D0
009FC8: 3200                     move.w  D0, D1
009FCA: 4840                     swap    D0
009FCC: 3001                     move.w  D1, D0
009FCE: 723F                     moveq   #$3f, D1
009FD0: 4EB835F0                 jsr     $35f0.w
009FD4: 43EAFE00                 lea     (-$200,A2), A1
009FD8: 3003                     move.w  D3, D0
009FDA: 0A40003F                 eori.w  #$3f, D0
009FDE: 3200                     move.w  D0, D1
009FE0: 4840                     swap    D0
009FE2: 3001                     move.w  D1, D0
009FE4: 723F                     moveq   #$3f, D1
009FE6: 4EF835F0                 jmp     $35f0.w
