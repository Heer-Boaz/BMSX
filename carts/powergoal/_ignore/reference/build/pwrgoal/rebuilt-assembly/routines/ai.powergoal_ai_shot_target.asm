; powergoal_ai_shot_target
; C: logic/recovered_ai.c :: powergoal_ai_shot_target
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fece
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fece
02FECE: 0C6A0D000008             cmpi.w  #$d00, ($8,A2)
02FED4: 6D74                     blt     $2ff4a
02FED6: 0C6A13000008             cmpi.w  #$1300, ($8,A2)
02FEDC: 6E6C                     bgt     $2ff4a
02FEDE: 4A2B0017                 tst.b   ($17,A3)
02FEE2: 670E                     beq     $2fef2
02FEE4: 303C0000                 move.w  #$0, D0
02FEE8: 322D2E38                 move.w  ($2e38,A5), D1
02FEEC: 343C1C00                 move.w  #$1c00, D2
02FEF0: 600C                     bra     $2fefe
02FEF2: 303C0080                 move.w  #$80, D0
02FEF6: 322D3938                 move.w  ($3938,A5), D1
02FEFA: 343CE400                 move.w  #$e400, D2
02FEFE: 06010080                 addi.b  #-$80, D1
02FF02: 9200                     sub.b   D0, D1
02FF04: 0C01000C                 cmpi.b  #$c, D1
02FF08: 6320                     bls     $2ff2a
02FF0A: 0C0100F4                 cmpi.b  #-$c, D1
02FF0E: 641A                     bcc     $2ff2a
02FF10: 946A0006                 sub.w   ($6,A2), D2
02FF14: 06420300                 addi.w  #$300, D2
02FF18: 0C420600                 cmpi.w  #$600, D2
02FF1C: 6376                     bls     $2ff94
02FF1E: 06420300                 addi.w  #$300, D2
02FF22: 0C420C00                 cmpi.w  #$c00, D2
02FF26: 6368                     bls     $2ff90
02FF28: 6062                     bra     $2ff8c
02FF2A: 4A01                     tst.b   D1
02FF2C: 6B06                     bmi     $2ff34
02FF2E: 323C0D08                 move.w  #$d08, D1
02FF32: 6004                     bra     $2ff38
02FF34: 323C12F8                 move.w  #$12f8, D1
02FF38: 3002                     move.w  D2, D0
02FF3A: 906A0006                 sub.w   ($6,A2), D0
02FF3E: 926A0008                 sub.w   ($8,A2), D1
02FF42: 4EB90002BC3A             jsr     $2bc3a.l
02FF48: 6042                     bra     $2ff8c
02FF4A: 303C1C00                 move.w  #$1c00, D0
02FF4E: 322D2DD0                 move.w  ($2dd0,A5), D1
02FF52: 4A2B0017                 tst.b   ($17,A3)
02FF56: 6608                     bne     $2ff60
02FF58: 303CE400                 move.w  #$e400, D0
02FF5C: 322D38D0                 move.w  ($38d0,A5), D1
02FF60: B26A0008                 cmp.w   ($8,A2), D1
02FF64: 6D06                     blt     $2ff6c
02FF66: 323C0E20                 move.w  #$e20, D1
02FF6A: 6004                     bra     $2ff70
02FF6C: 323C11E0                 move.w  #$11e0, D1
02FF70: 906A0006                 sub.w   ($6,A2), D0
02FF74: 926A0008                 sub.w   ($8,A2), D1
02FF78: 4EB90002BC1C             jsr     $2bc1c.l
02FF7E: 142DE861                 move.b  (-$179f,A5), D2
02FF82: EA02                     asr.b   #5, D2
02FF84: D002                     add.b   D2, D0
02FF86: 0C410600                 cmpi.w  #$600, D1
02FF8A: 6304                     bls     $2ff90
02FF8C: 7202                     moveq   #$2, D1
02FF8E: 4E75                     rts
02FF90: 7201                     moveq   #$1, D1
02FF92: 4E75                     rts
02FF94: 7200                     moveq   #$0, D1
02FF96: 4E75                     rts
