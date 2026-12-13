; Vaste loopreeks: fase, countdown en graphic-ID
; C: logic/recovered_animation.c :: powergoal_run_animation_tick
; Contract: reconstructed; source SHA256: a29f668e6de8cc8a3145c7f8662df6905386b3dcc5ce9825bb49ce6c082d7a28
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01660c
; 
; Validation: build/pwrgoal/animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01660c
01660C: 4A2A00AD                 tst.b   ($ad,A2)
016610: 6616                     bne     $16628
016612: 157C000200AD             move.b  #$2, ($ad,A2)
016618: 522A00AC                 addq.b  #1, ($ac,A2)
01661C: 0C2A000A00AC             cmpi.b  #$a, ($ac,A2)
016622: 6D04                     blt     $16628
016624: 422A00AC                 clr.b   ($ac,A2)
016628: 532A00AD                 subq.b  #1, ($ad,A2)
01662C: 303C1BD4                 move.w  #$1bd4, D0
016630: 7200                     moveq   #$0, D1
016632: 322A005E                 move.w  ($5e,A2), D1
016636: 06010010                 addi.b  #$10, D1
01663A: EA41                     asr.w   #5, D1
01663C: C3FC000A                 muls.w  #$a, D1
016640: D041                     add.w   D1, D0
016642: 7200                     moveq   #$0, D1
016644: 122A00AC                 move.b  ($ac,A2), D1
016648: D041                     add.w   D1, D0
