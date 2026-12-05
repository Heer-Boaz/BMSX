; powergoal_ai_ahead_pass_target
; C: logic/recovered_ai.c :: powergoal_ai_ahead_pass_target
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0300f4
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0300f4
0300F4: 102DE860                 move.b  (-$17a0,A5), D0
0300F8: 4880                     ext.w   D0
0300FA: E840                     asr.w   #4, D0
0300FC: 122DE861                 move.b  (-$179f,A5), D1
030100: 4881                     ext.w   D1
030102: E841                     asr.w   #4, D1
030104: 4A2B0017                 tst.b   ($17,A3)
030108: 6606                     bne     $30110
03010A: 04400400                 subi.w  #$400, D0
03010E: 6004                     bra     $30114
030110: 06400400                 addi.w  #$400, D0
030114: D0680006                 add.w   ($6,A0), D0
030118: D2680008                 add.w   ($8,A0), D1
03011C: 906A0006                 sub.w   ($6,A2), D0
030120: 926A0008                 sub.w   ($8,A2), D1
030124: 4EB90002BC1C             jsr     $2bc1c.l
03012A: 06000010                 addi.b  #$10, D0
03012E: 024000E0                 andi.w  #$e0, D0
030132: 0C410E80                 cmpi.w  #$e80, D1
030136: 6306                     bls     $3013e
030138: 323C0E80                 move.w  #$e80, D1
03013C: 600A                     bra     $30148
03013E: 0C410340                 cmpi.w  #$340, D1
030142: 6404                     bcc     $30148
030144: 323C0340                 move.w  #$340, D1
030148: 357C0028008A             move.w  #$28, ($8a,A2)
03014E: 3541008C                 move.w  D1, ($8c,A2)
030152: 4E75                     rts
