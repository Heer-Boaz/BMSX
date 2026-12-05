; powergoal_ai_contact_action_images
; C: logic/recovered_ai_animation.c :: powergoal_ai_contact_action_images
; Contract: partial; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032d02
; Read-only original32d02 direct graphic selection and ADD.B16/LSR.W5 facing. Pose0 uses XYZ17960 body plus177fa ground shadow; every nonzero pose uses ground1796e body without shadow. No LOD table. Original clipping is supplied explicitly; projection/cache writes and queue allocators remain external. World height and phase timing belong to the separate contact-action controller.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0177fa
0177FA: 4CAA000C0006             movem.w ($6,A2), D2-D3
017800: 3F05                     move.w  D5, -(A7)
017802: 4EB84580                 jsr     $4580.w
017806: 4EB84716                 jsr     $4716.w
01780A: 3A1F                     move.w  (A7)+, D5
01780C: 203C000003D5             move.l  #$3d5, D0
017812: D045                     add.w   D5, D0
017814: 4EF83220                 jmp     $3220.w

; Code interval begins at 0x017960
017960: 4CAA001C0006             movem.w ($6,A2), D2-D4
017966: 3F00                     move.w  D0, -(A7)
017968: 4EB845FA                 jsr     $45fa.w
01796C: 600C                     bra     $1797a
01796E: 4CAA000C0006             movem.w ($6,A2), D2-D3
017974: 3F00                     move.w  D0, -(A7)
017976: 4EB84580                 jsr     $4580.w
01797A: 3202                     move.w  D2, D1
01797C: 064100E0                 addi.w  #$e0, D1
017980: 0C4101C0                 cmpi.w  #$1c0, D1
017984: 6434                     bcc     $179ba
017986: 3203                     move.w  D3, D1
017988: 06410080                 addi.w  #$80, D1
01798C: 0C410180                 cmpi.w  #$180, D1
017990: 6428                     bcc     $179ba
017992: 25400054                 move.l  D0, ($54,A2)
017996: 4EB84730                 jsr     $4730.w
01799A: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179A0: 35480052                 move.w  A0, ($52,A2)
0179A4: 302A0020                 move.w  ($20,A2), D0
0179A8: 4840                     swap    D0
0179AA: 302A005E                 move.w  ($5e,A2), D0
0179AE: 06000010                 addi.b  #$10, D0
0179B2: EA48                     lsr.w   #5, D0
0179B4: D05F                     add.w   (A7)+, D0
0179B6: 4EF831A0                 jmp     $31a0.w
0179BA: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179C0: 548F                     addq.l  #2, A7
0179C2: 4E75                     rts

; Code interval begins at 0x032d02
032D02: 302A005A                 move.w  ($5a,A2), D0
032D06: 6612                     bne     $32d1a
032D08: 064013D1                 addi.w  #$13d1, D0
032D0C: 4EB900017960             jsr     $17960.l
032D12: 7A00                     moveq   #$0, D5
032D14: 4EF9000177FA             jmp     $177fa.l
032D1A: E748                     lsl.w   #3, D0
032D1C: 06400F7C                 addi.w  #$f7c, D0
032D20: 4EF90001796E             jmp     $1796e.l
