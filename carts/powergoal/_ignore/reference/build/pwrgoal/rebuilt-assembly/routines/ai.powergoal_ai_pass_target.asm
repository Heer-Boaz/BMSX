; powergoal_ai_pass_target
; C: logic/recovered_ai.c :: powergoal_ai_pass_target
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0300b6
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0300b6
0300B6: 206A00C8                 movea.l ($c8,A2), A0
0300BA: 30280072                 move.w  ($72,A0), D0
0300BE: 06400100                 addi.w  #$100, D0
0300C2: 0240FF00                 andi.w  #$ff00, D0
0300C6: 0C400F00                 cmpi.w  #$f00, D0
0300CA: 6306                     bls     $300d2
0300CC: 303C0F00                 move.w  #$f00, D0
0300D0: 600A                     bra     $300dc
0300D2: 0C400400                 cmpi.w  #$400, D0
0300D6: 6204                     bhi     $300dc
0300D8: 303C0400                 move.w  #$400, D0
0300DC: 357C0028008A             move.w  #$28, ($8a,A2)
0300E2: 3540008C                 move.w  D0, ($8c,A2)
0300E6: 30280070                 move.w  ($70,A0), D0
0300EA: 06000090                 addi.b  #-$70, D0
0300EE: 024000E0                 andi.w  #$e0, D0
0300F2: 4E75                     rts
