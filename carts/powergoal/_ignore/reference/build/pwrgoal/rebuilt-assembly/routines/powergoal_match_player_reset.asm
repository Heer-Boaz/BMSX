; Spelerreset en reactiecallbackregistratie
; C: logic/recovered_match.c :: powergoal_match_player_reset
; Contract: partial; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014ba8
; 
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014ba8
014BA8: 2E4E                     movea.l A6, A7
014BAA: 257CFFFFFFFF0028         move.l  #$ffffffff, ($28,A2)
014BB2: 357C020000B0             move.w  #$200, ($b0,A2)
014BB8: 426A0088                 clr.w   ($88,A2)
014BBC: 426A0090                 clr.w   ($90,A2)
014BC0: 426A0094                 clr.w   ($94,A2)
014BC4: 426A0004                 clr.w   ($4,A2)
014BC8: 302A003C                 move.w  ($3c,A2), D0
014BCC: 08000000                 btst    #$0, D0
014BD0: 6608                     bne     $14bda
014BD2: 426A003E                 clr.w   ($3e,A2)
014BD6: 4A40                     tst.w   D0
014BD8: 6704                     beq     $14bde
014BDA: 61001CFA                 bsr     $168d6
014BDE: 487A1CF6                 pea     ($1cf6,PC) ; ($168d6)
014BE2: 4EB80B7E                 jsr     $b7e.w
014BE6: 584F                     addq.w  #4, A7
014BE8: 0212001F                 andi.b  #$1f, (A2)
014BEC: 426A0060                 clr.w   ($60,A2)
014BF0: 426A000A                 clr.w   ($a,A2)
