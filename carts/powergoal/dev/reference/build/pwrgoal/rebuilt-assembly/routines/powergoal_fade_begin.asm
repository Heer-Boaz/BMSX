; Originele fadetaak initialiseren
; C: logic/recovered_presentation.c :: powergoal_fade_begin
; Contract: coroutine; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x003ad6
; 
; Validation: build/pwrgoal/presentation/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x003ad6
003AD6: 45F900626200             lea     $626200.l, A2
003ADC: D4ED810C                 adda.w  (-$7ef4,A5), A2
003AE0: 3412                     move.w  (A2), D2
003AE2: 7800                     moveq   #$0, D4
