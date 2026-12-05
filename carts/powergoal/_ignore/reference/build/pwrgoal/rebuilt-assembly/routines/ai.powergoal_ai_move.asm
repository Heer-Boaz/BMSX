; powergoal_ai_move
; C: logic/recovered_ai.c :: powergoal_ai_move
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02f9c6, 0x02f9f0, 0x02fa30, 0x02fa40, 0x02fa86, 0x02fb0a
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02f9c6
02F9C6: 906A0006                 sub.w   ($6,A2), D0
02F9CA: 926A0008                 sub.w   ($8,A2), D1
02F9CE: 3E02                     move.w  D2, D7
02F9D0: 4EB90002BC1C             jsr     $2bc1c.l
02F9D6: 3407                     move.w  D7, D2
02F9D8: 3540005C                 move.w  D0, ($5c,A2)
02F9DC: 0C410010                 cmpi.w  #$10, D1
02F9E0: 63000128                 bls     $2fb0a
02F9E4: 0C410100                 cmpi.w  #$100, D1
02F9E8: 6206                     bhi     $2f9f0
02F9EA: 342A0044                 move.w  ($44,A2), D2
02F9EE: 6040                     bra     $2fa30
02F9F0: 082A00060001             btst    #$6, ($1,A2)
02F9F6: 6732                     beq     $2fa2a
02F9F8: 4A2A0061                 tst.b   ($61,A2)
02F9FC: 672C                     beq     $2fa2a
02F9FE: 322A0006                 move.w  ($6,A2), D1
02FA02: 06411980                 addi.w  #$1980, D1
02FA06: 0C413300                 cmpi.w  #$3300, D1
02FA0A: 621E                     bhi     $2fa2a
02FA0C: 102A0061                 move.b  ($61,A2), D0
02FA10: 6718                     beq     $2fa2a
02FA12: 426A0060                 clr.w   ($60,A2)
02FA16: 5340                     subq.w  #1, D0
02FA18: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x02fa2a
02FA2A: 4EBA008A                 jsr     ($8a,PC) ; ($2fab6)
02FA2E: 6056                     bra     $2fa86
02FA30: 4EBA00B6                 jsr     ($b6,PC) ; ($2fae8)
02FA34: 4A6A0088                 tst.w   ($88,A2)
02FA38: 664C                     bne     $2fa86
02FA3A: 4EF900014CD4             jmp     $14cd4.l
02FA40: 0C6D01B03B52             cmpi.w  #$1b0, ($3b52,A5)
02FA46: 622C                     bhi     $2fa74
02FA48: 362D3B68                 move.w  ($3b68,A5), D3
02FA4C: 966A0070                 sub.w   ($70,A2), D3
02FA50: 060300A8                 addi.b  #-$58, D3
02FA54: 0C030050                 cmpi.b  #$50, D3
02FA58: 621A                     bhi     $2fa74
02FA5A: 0C6D00203B6A             cmpi.w  #$20, ($3b6a,A5)
02FA60: 6312                     bls     $2fa74
02FA62: 342A0044                 move.w  ($44,A2), D2
02FA66: 302A0070                 move.w  ($70,A2), D0
02FA6A: 3540005C                 move.w  D0, ($5c,A2)
02FA6E: 4EBA0078                 jsr     ($78,PC) ; ($2fae8)
02FA72: 6012                     bra     $2fa86
02FA74: 342A0040                 move.w  ($40,A2), D2
02FA78: 5A42                     addq.w  #5, D2
02FA7A: 302A0074                 move.w  ($74,A2), D0
02FA7E: 3540005C                 move.w  D0, ($5c,A2)
02FA82: 4EBA0032                 jsr     ($32,PC) ; ($2fab6)
02FA86: 302A005C                 move.w  ($5c,A2), D0
02FA8A: 322D8114                 move.w  (-$7eec,A5), D1
02FA8E: 02410003                 andi.w  #$3, D1
02FA92: 6606                     bne     $2fa9a
02FA94: 3540000C                 move.w  D0, ($c,A2)
02FA98: 6004                     bra     $2fa9e
02FA9A: 302A000C                 move.w  ($c,A2), D0
02FA9E: 4EB9000170B0             jsr     $170b0.l
02FAA4: 4EB900016F38             jsr     $16f38.l
02FAAA: 4EB9000050F0             jsr     $50f0.l
02FAB0: 4EF900017AA4             jmp     $17aa4.l

; Code interval begins at 0x02fb0a
02FB0A: 0C6D00030090             cmpi.w  #$3, ($90,A5)
02FB10: 670C                     beq     $2fb1e
02FB12: 356A0070005C             move.w  ($70,A2), ($5c,A2)
02FB18: 4EF900014CD4             jmp     $14cd4.l
02FB1E: 4CAD0003014C             movem.w ($14c,A5), D0-D1
02FB24: 906A0006                 sub.w   ($6,A2), D0
02FB28: 926A0008                 sub.w   ($8,A2), D1
02FB2C: 4EB90002BC3A             jsr     $2bc3a.l
02FB32: 3540005C                 move.w  D0, ($5c,A2)
02FB36: 4EF900014CD4             jmp     $14cd4.l

; ROM DATA 0x02fa1e..0x02fa2a exclusive: Three possession actions
; SHA256 252099d31e4e77a45cc0e39f9b4195d113bdeeb1a19977ce1c02f16e0c192273
02FA1E: 00015CCE00015DC400015F10         dc.b $00, $01, $5C, $CE, $00, $01, $5D, $C4, $00, $01, $5F, $10
