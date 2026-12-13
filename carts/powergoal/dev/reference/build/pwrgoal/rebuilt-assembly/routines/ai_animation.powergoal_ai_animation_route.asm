; powergoal_ai_animation_route
; C: logic/recovered_ai_animation.c :: powergoal_ai_animation_route
; Contract: reconstructed; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x017aa4
; 
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x017aa4
017AA4: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x017aba
017ABA: 4A2A00FD                 tst.b   ($fd,A2)
017ABE: 670C                     beq     $17acc
017AC0: 51EA00FD                 sf      ($fd,A2)
017AC4: 6A00DB6E                 bpl     $15634
017AC8: 6000DB72                 bra     $1563c
017ACC: 4A2A0060                 tst.b   ($60,A2)
017AD0: 6700DC1E                 beq     $156f0
017AD4: 532A0060                 subq.b  #1, ($60,A2)
017AD8: 4EF900032D26             jmp     $32d26.l
017ADE: 302A007E                 move.w  ($7e,A2), D0
017AE2: 902A005F                 sub.b   ($5f,A2), D0
017AE6: 06000010                 addi.b  #$10, D0
017AEA: EA08                     lsr.b   #5, D0
017AEC: 4EFB05210004             jmp     ([$4,PC,D0.w*4])

; Code interval begins at 0x017b12
017B12: 4A32016200660019         tst.b   ([$66,A2],$19)
017B1A: 6626                     bne     $17b42
017B1C: 0C6D00183B84             cmpi.w  #$18, ($3b84,A5)
017B22: 6F5A                     ble     $17b7e
017B24: 10280048                 move.b  ($48,A0), D0
017B28: E200                     asr.b   #1, D0
017B2A: D0280046                 add.b   ($46,A0), D0
017B2E: 322D8114                 move.w  (-$7eec,A5), D1
017B32: 0201001F                 andi.b  #$1f, D1
017B36: 06010004                 addi.b  #$4, D1
017B3A: D22A0046                 add.b   ($46,A2), D1
017B3E: B200                     cmp.b   D0, D1
017B40: 633C                     bls     $17b7e
017B42: 4EF900032BD8             jmp     $32bd8.l
017B48: 4A32016200660019         tst.b   ([$66,A2],$19)
017B50: 6626                     bne     $17b78
017B52: 0C6D00183B84             cmpi.w  #$18, ($3b84,A5)
017B58: 6F24                     ble     $17b7e
017B5A: 10280048                 move.b  ($48,A0), D0
017B5E: E200                     asr.b   #1, D0
017B60: D0280046                 add.b   ($46,A0), D0
017B64: 322D8114                 move.w  (-$7eec,A5), D1
017B68: 0201000F                 andi.b  #$f, D1
017B6C: 06010002                 addi.b  #$2, D1
017B70: D22A0046                 add.b   ($46,A2), D1
017B74: B200                     cmp.b   D0, D1
017B76: 6306                     bls     $17b7e
017B78: 4EF900032BD8             jmp     $32bd8.l
017B7E: 302A007E                 move.w  ($7e,A2), D0
017B82: 06000080                 addi.b  #-$80, D0
017B86: 9028005F                 sub.b   ($5f,A0), D0
017B8A: 6B08                     bmi     $17b94
017B8C: 117C000100FD             move.b  #$1, ($fd,A0)
017B92: 6006                     bra     $17b9a
017B94: 117C00FF00FD             move.b  #$ff, ($fd,A0)
017B9A: 302A007E                 move.w  ($7e,A2), D0
017B9E: 902A005F                 sub.b   ($5f,A2), D0
017BA2: 6A00DA90                 bpl     $15634
017BA6: 4EF90001563C             jmp     $1563c.l

; ROM DATA 0x017aaa..0x017aba exclusive: four original draw/contact targets
; SHA256 de4d16a5b62bdd43e9c5f78f4a70423c1494501793d6e0c09060e1aedf99708e
017AAA: 00017ABA00017ADE00017B1200017B48 dc.l $00017ABA, $00017ADE, $00017B12, $00017B48

; ROM DATA 0x017af2..0x017b12 exclusive: eight relative-direction targets
; SHA256 19c5c9447b4579e2ffe1a476503e47ea740c30f9e54a89b816a93ab63535f7aa
017AF2: 00017ABA000156340001563400015634 dc.l $00017ABA, $00015634, $00015634, $00015634
017B02: 00017ABA0001563C0001563C0001563C dc.l $00017ABA, $0001563C, $0001563C, $0001563C
