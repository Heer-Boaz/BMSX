; Fadeparameter en busycounter
; C: logic/recovered_presentation.c :: powergoal_fade_request
; Contract: reconstructed; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x003ac0
; 
; Validation: build/pwrgoal/presentation/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x003ac0
003AC0: 0840001A                 bchg    #$1a, D0
003AC4: 526DF546                 addq.w  #1, (-$aba,A5)
003AC8: 2F00                     move.l  D0, -(A7)
003ACA: 3F3C0004                 move.w  #$4, -(A7)
003ACE: 4EB80A80                 jsr     $a80.w
003AD2: 5C4F                     addq.w  #6, A7
003AD4: 4E75                     rts
