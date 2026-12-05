; Packed16 naar00RRGGBB met ROM-lookup
; C: logic/recovered_presentation.c :: powergoal_palette_expand_word
; Contract: factored-helper; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0034a8
; De C-helper factoriseert één kleur uit de originele transferlus; de ROM-lus heeft extra pointer- en DBRA-effecten.
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0034a8
0034A8: 3013                     move.w  (A3), D0
0034AA: 3200                     move.w  D0, D1
0034AC: E648                     lsr.w   #3, D0
0034AE: E249                     lsr.w   #1, D1
0034B0: 0240001E                 andi.w  #$1e, D0
0034B4: 02410001                 andi.w  #$1, D1
0034B8: 8041                     or.w    D1, D0
0034BA: 123B003C                 move.b  ($3c,PC,D0.w), D1
0034BE: E099                     ror.l   #8, D1
0034C0: 3013                     move.w  (A3), D0
0034C2: 3200                     move.w  D0, D1
0034C4: EE48                     lsr.w   #7, D0
0034C6: E449                     lsr.w   #2, D1
0034C8: 0240001E                 andi.w  #$1e, D0
0034CC: 02410001                 andi.w  #$1, D1
0034D0: 8041                     or.w    D1, D0
0034D2: 123B0024                 move.b  ($24,PC,D0.w), D1
0034D6: E099                     ror.l   #8, D1
0034D8: 301B                     move.w  (A3)+, D0
0034DA: 3200                     move.w  D0, D1
0034DC: EB58                     rol.w   #5, D0
0034DE: E649                     lsr.w   #3, D1
0034E0: 0240001E                 andi.w  #$1e, D0
0034E4: 02410001                 andi.w  #$1, D1
0034E8: 8041                     or.w    D1, D0
0034EA: 123B000C                 move.b  ($c,PC,D0.w), D1
0034EE: 4841                     swap    D1
0034F0: 28C1                     move.l  D1, (A4)+
0034F2: 51CBFFB4                 dbra    D3, $34a8
0034F6: 4E75                     rts

; ROM DATA 0x0034f8..0x003518 exclusive: 32 originele kleurintensiteiten
; SHA256 d56ec020a98f733d18a448f4705ad120f2011ec85b185cadf7fceca548b18677
0034F8: 002E343A4044484E545A60666C72787E dc.b $00, $2E, $34, $3A, $40, $44, $48, $4E, $54, $5A, $60, $66, $6C, $72, $78, $7E
003508: 848A9098A0A8B0B8C0CAD4DEE8F2FCFF dc.b $84, $8A, $90, $98, $A0, $A8, $B0, $B8, $C0, $CA, $D4, $DE, $E8, $F2, $FC, $FF
