; powergoal_ai_steer
; C: logic/recovered_ai.c :: powergoal_ai_steer
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0302e0
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0302e0
0302E0: 0C6A03800008             cmpi.w  #$380, ($8,A2)
0302E6: 6D46                     blt     $3032e
0302E8: 0C6A1C800008             cmpi.w  #$1c80, ($8,A2)
0302EE: 6E3E                     bgt     $3032e
0302F0: 0C6AE5400006             cmpi.w  #-$1ac0, ($6,A2)
0302F6: 6D36                     blt     $3032e
0302F8: 0C6A1AC00006             cmpi.w  #$1ac0, ($6,A2)
0302FE: 6E2E                     bgt     $3032e
030300: 302A00D8                 move.w  ($d8,A2), D0
030304: 902A005D                 sub.b   ($5d,A2), D0
030308: 6B12                     bmi     $3031c
03030A: 0C00000E                 cmpi.b  #$e, D0
03030E: 6F1E                     ble     $3032e
030310: 302A005C                 move.w  ($5c,A2), D0
030314: 0600000E                 addi.b  #$e, D0
030318: 7200                     moveq   #$0, D1
03031A: 4E75                     rts
03031C: 0C0000F2                 cmpi.b  #-$e, D0
030320: 6C0C                     bge     $3032e
030322: 302A005C                 move.w  ($5c,A2), D0
030326: 0400000E                 subi.b  #$e, D0
03032A: 7200                     moveq   #$0, D1
03032C: 4E75                     rts
03032E: 302A00D8                 move.w  ($d8,A2), D0
030332: 72FF                     moveq   #-$1, D1
030334: 4E75                     rts
