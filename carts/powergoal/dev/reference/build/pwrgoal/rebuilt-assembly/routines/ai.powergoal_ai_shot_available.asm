; powergoal_ai_shot_available
; C: logic/recovered_ai.c :: powergoal_ai_shot_available
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fe82
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fe82
02FE82: 4A2B0017                 tst.b   ($17,A3)
02FE86: 6608                     bne     $2fe90
02FE88: 4CAD00033BCC             movem.w ($3bcc,A5), D0-D1
02FE8E: 6006                     bra     $2fe96
02FE90: 4CAD00033BD0             movem.w ($3bd0,A5), D0-D1
02FE96: 06000008                 addi.b  #$8, D0
02FE9A: E848                     lsr.w   #4, D0
02FE9C: B27B03200010             cmp.w   ($10,PC,D0.w*2), D1
02FEA2: 62000006                 bhi     $2feaa
02FEA6: 70FF                     moveq   #-$1, D0
02FEA8: 4E75                     rts
02FEAA: 7000                     moveq   #$0, D0
02FEAC: 4E75                     rts

; ROM DATA 0x02feae..0x02fece exclusive: Sixteen angle-bucket shot distances
; SHA256 73a8ac55d129dde9ca8342a413b33a5c79e063569c86570adf8a69b4f2a65d5e
02FEAE: 0A800980088007800680078008800980 dc.b $0A, $80, $09, $80, $08, $80, $07, $80, $06, $80, $07, $80, $08, $80, $09, $80
02FEBE: 0A800980088007800680078008800980 dc.b $0A, $80, $09, $80, $08, $80, $07, $80, $06, $80, $07, $80, $08, $80, $09, $80
