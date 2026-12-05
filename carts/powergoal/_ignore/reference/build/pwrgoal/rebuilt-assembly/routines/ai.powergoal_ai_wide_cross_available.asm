; powergoal_ai_wide_cross_available
; C: logic/recovered_ai.c :: powergoal_ai_wide_cross_available
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02ff98
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02ff98
02FF98: 4CAA00030006             movem.w ($6,A2), D0-D1
02FF9E: 4A2B0017                 tst.b   ($17,A3)
02FFA2: 6602                     bne     $2ffa6
02FFA4: 4440                     neg.w   D0
02FFA6: 0C400E00                 cmpi.w  #$e00, D0
02FFAA: 6D1C                     blt     $2ffc8
02FFAC: 0C401000                 cmpi.w  #$1000, D0
02FFB0: 6F06                     ble     $2ffb8
02FFB2: 0C401400                 cmpi.w  #$1400, D0
02FFB6: 6D10                     blt     $2ffc8
02FFB8: 0C410A00                 cmpi.w  #$a00, D1
02FFBC: 6F06                     ble     $2ffc4
02FFBE: 0C411600                 cmpi.w  #$1600, D1
02FFC2: 6D04                     blt     $2ffc8
02FFC4: 70FF                     moveq   #-$1, D0
02FFC6: 4E75                     rts
02FFC8: 7000                     moveq   #$0, D0
02FFCA: 4E75                     rts
