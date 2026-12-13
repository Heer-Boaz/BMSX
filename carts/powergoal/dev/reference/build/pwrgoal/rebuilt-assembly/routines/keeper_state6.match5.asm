; Baltaakstop en voorwaardelijke originele match5-publicatie
; C: logic/recovered_keeper_state6.c :: match5
; Contract: factored-helper; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x005514, 0x01d96e
; Factoring of caller stop1f then5514 with D0=5. Clear4106ea and publish410090=5/wake21 only if original matchstate was zero. Original scheduler/audio service bodies remain separately bounded.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x005514
005514: 4A6D0090                 tst.w   ($90,A5)
005518: 6614                     bne     $552e
00551A: 426D06EA                 clr.w   ($6ea,A5)
00551E: 3B400090                 move.w  D0, ($90,A5)
005522: 3F3C0021                 move.w  #$21, -(A7)
005526: 4EB80AEE                 jsr     $aee.w
00552A: 544F                     addq.w  #2, A7
00552C: 7000                     moveq   #$0, D0
00552E: 4E75                     rts

; Code interval begins at 0x01d96e
01D96E: 3F3C001F                 move.w  #$1f, -(A7)
01D972: 4EB809E4                 jsr     $9e4.w
01D976: 544F                     addq.w  #2, A7
01D978: 303C0005                 move.w  #$5, D0
01D97C: 4EB85514                 jsr     $5514.w
