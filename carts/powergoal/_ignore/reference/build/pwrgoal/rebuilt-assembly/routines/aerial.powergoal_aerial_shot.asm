; Luchtbalschot met oorspronkelijke curve en dubbele geluidsaanroep
; C: logic/recovered_aerial.c :: powergoal_aerial_shot
; Contract: reconstructed; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032f92
; Curvekeuze gebruikt dezelfde32fe2-tabel; rechte variant vraagt geluid69 eenmaal, gebogen tweemaal. De bestaande2af96/2af9e/2afa6-implementatie bewaart oorspronkelijke snelheid, ruwe verticale fixed-pointbits en bezitswijziging.
; Validation: build/pwrgoal/aerial/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x032f92
032F92: 162A0029                 move.b  ($29,A2), D3
032F96: 0243000F                 andi.w  #$f, D3
032F9A: 363B33200046             move.w  ($46,PC,D3.w*2), D3
032FA0: 6B1A                     bmi     $32fbc
032FA2: 9600                     sub.b   D0, D3
032FA4: 0C030001                 cmpi.b  #$1, D3
032FA8: 6512                     bcs     $32fbc
032FAA: 0C03007F                 cmpi.b  #$7f, D3
032FAE: 6312                     bls     $32fc2
032FB0: 0C030081                 cmpi.b  #-$7f, D3
032FB4: 6506                     bcs     $32fbc
032FB6: 0C0300FF                 cmpi.b  #-$1, D3
032FBA: 6316                     bls     $32fd2
032FBC: 4EF90002AFA6             jmp     $2afa6.l
032FC2: 3F3C0069                 move.w  #$69, -(A7)
032FC6: 4EB81886                 jsr     $1886.w
032FCA: 548F                     addq.l  #2, A7
032FCC: 4EF90002AF9E             jmp     $2af9e.l
032FD2: 3F3C0069                 move.w  #$69, -(A7)
032FD6: 4EB81886                 jsr     $1886.w
032FDA: 548F                     addq.l  #2, A7
032FDC: 4EF90002AF96             jmp     $2af96.l

; ROM DATA 0x032fe2..0x033002 exclusive: Zestien oorspronkelijke inputrichtingswoorden
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
032FE2: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $00A0, $0060, $0080
032FF2: FFFF00E000200000FFFF00C00040FFFF dc.w $FFFF, $00E0, $0020, $0000, $FFFF, $00C0, $0040, $FFFF
