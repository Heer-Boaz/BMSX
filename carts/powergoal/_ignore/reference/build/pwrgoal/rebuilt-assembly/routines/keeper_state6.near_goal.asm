; Oorspronkelijke inclusieve22bde-rechthoek
; C: logic/recovered_keeper_state6.c :: near_goal
; Contract: factored-helper; source SHA256: 9d6a985c7e55633ed21a014835be3b0c46db1fabc4f0dbbd95b869a2d5d49fce
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x022bde
; Unsigned absolute-word X in1864..1c00 and signed Y in0c9c..1364, endpoints inclusive. NEG.W8000 remains8000; no host absolute-value widening.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x022bde
022BDE: 4A40                     tst.w   D0
022BE0: 6A02                     bpl     $22be4
022BE2: 4440                     neg.w   D0
022BE4: 0C401864                 cmpi.w  #$1864, D0
022BE8: 6516                     bcs     $22c00
022BEA: 0C401C00                 cmpi.w  #$1c00, D0
022BEE: 6210                     bhi     $22c00
022BF0: 0C410C9C                 cmpi.w  #$c9c, D1
022BF4: 6D0A                     blt     $22c00
022BF6: 0C411364                 cmpi.w  #$1364, D1
022BFA: 6E04                     bgt     $22c00
022BFC: 7000                     moveq   #$0, D0
022BFE: 4E75                     rts
022C00: 7000                     moveq   #$0, D0
022C02: 5340                     subq.w  #1, D0
022C04: 4E75                     rts
