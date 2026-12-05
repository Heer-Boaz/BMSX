; Luchtbalpass met oorspronkelijke curvekeuze en hoogtecorrectie
; C: logic/recovered_aerial.c :: powergoal_aerial_pass
; Contract: reconstructed; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032f42
; De lage inputnibble kiest via32fe2 een richting of negatieve sentinel. Hoekverschil1..127 kiest curve1,129..255 curveff;0/128 en negatieve sentinel blijven recht. Gebogen varianten publiceren tweemaal geluid68 zoals de ROM: wrapper plus launch. De bestaande hoogtegecorrigeerde launch2b0f0 voert het vervolg uit; nuldivisorprefix blijft expliciet.
; Validation: build/pwrgoal/aerial/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02b0d2
02B0D2: 1B7C00FF3BCA             move.b  #$ff, ($3bca,A5)
02B0D8: 600C                     bra     $2b0e6
02B0DA: 1B7C00013BCA             move.b  #$1, ($3bca,A5)
02B0E0: 6004                     bra     $2b0e6
02B0E2: 51ED3BCA                 sf      ($3bca,A5)
02B0E6: 3F3C0068                 move.w  #$68, -(A7)
02B0EA: 4EB81886                 jsr     $1886.w
02B0EE: 548F                     addq.l  #2, A7

; Code interval begins at 0x032f42
032F42: 162A0029                 move.b  ($29,A2), D3
032F46: 0243000F                 andi.w  #$f, D3
032F4A: 363B33200096             move.w  ($96,PC,D3.w*2), D3
032F50: 6B1A                     bmi     $32f6c
032F52: 9600                     sub.b   D0, D3
032F54: 0C030001                 cmpi.b  #$1, D3
032F58: 6512                     bcs     $32f6c
032F5A: 0C03007F                 cmpi.b  #$7f, D3
032F5E: 6312                     bls     $32f72
032F60: 0C030081                 cmpi.b  #-$7f, D3
032F64: 6506                     bcs     $32f6c
032F66: 0C0300FF                 cmpi.b  #-$1, D3
032F6A: 6316                     bls     $32f82
032F6C: 4EF90002B0E2             jmp     $2b0e2.l
032F72: 3F3C0068                 move.w  #$68, -(A7)
032F76: 4EB81886                 jsr     $1886.w
032F7A: 548F                     addq.l  #2, A7
032F7C: 4EF90002B0DA             jmp     $2b0da.l
032F82: 3F3C0068                 move.w  #$68, -(A7)
032F86: 4EB81886                 jsr     $1886.w
032F8A: 548F                     addq.l  #2, A7
032F8C: 4EF90002B0D2             jmp     $2b0d2.l

; ROM DATA 0x032fe2..0x033002 exclusive: Zestien oorspronkelijke inputrichtingswoorden met negatieve ongeldige/no-input-sentinels
; SHA256 02515b18ff1b15e6c7b3740b8b8d225048bacfedef454d97de1a9cfe44699f73
032FE2: FFFFFFFFFFFFFFFFFFFF00A000600080 dc.w $FFFF, $FFFF, $FFFF, $FFFF, $FFFF, $00A0, $0060, $0080
032FF2: FFFF00E000200000FFFF00C00040FFFF dc.w $FFFF, $00E0, $0020, $0000, $FFFF, $00C0, $0040, $FFFF
