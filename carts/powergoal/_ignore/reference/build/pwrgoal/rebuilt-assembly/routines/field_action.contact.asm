; Directional distance table and signed-height ball claim
; C: logic/recovered_field_action.c :: contact
; Contract: factored-helper; source SHA256: 0a7a171f044874e4594e2aa2da29dbc3fc3c0290e075ed36a32528f8f00aeb55
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0328b4
; Free-ball bit7 and signed height<=180 are checked first. MOVE.W actor+70, SUB.B facinglow, ADD.B8 and LSR.B4 retain the original high byte; signed D0.w indexes the16-word distance table. Unsigned tablevalue>=actor+72 passes. Shared31bd6 requires matchstate0, calls the real claim2b22a, sets ballbit3 and clears ball speed/vertical velocity. No guessed owner shortcut, callback or sound is added.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031bd6
031BD6: 4A6D0090                 tst.w   ($90,A5)
031BDA: 6614                     bne     $31bf0
031BDC: 4EB90002B22A             jsr     $2b22a.l
031BE2: 08ED00033B48             bset    #$3, ($3b48,A5)
031BE8: 426D3B6A                 clr.w   ($3b6a,A5)
031BEC: 42AD3B74                 clr.l   ($3b74,A5)
031BF0: 4E75                     rts

; Code interval begins at 0x0328b4
0328B4: 4A2D3B48                 tst.b   ($3b48,A5)
0328B8: 6B00F336                 bmi     $31bf0
0328BC: 0C6D01803B52             cmpi.w  #$180, ($3b52,A5)
0328C2: 6E00F32C                 bgt     $31bf0
0328C6: 302A0070                 move.w  ($70,A2), D0
0328CA: 902A005F                 sub.b   ($5f,A2), D0
0328CE: 06000008                 addi.b  #$8, D0
0328D2: E808                     lsr.b   #4, D0
0328D4: 303B03200010             move.w  ($10,PC,D0.w*2), D0
0328DA: B06A0072                 cmp.w   ($72,A2), D0
0328DE: 6400F2F6                 bcc     $31bd6
0328E2: 6000F30C                 bra     $31bf0

; ROM DATA 0x0328e6..0x032906 exclusive: Sixteen unsigned directional contact distance limits
; SHA256 3b12bb02276c3804dd08a2b84b06ddca5071b476511a1cd2098f89bf9ec2182a
0328E6: 01D001800140010000C000C000C000C0 dc.w $01D0, $0180, $0140, $0100, $00C0, $00C0, $00C0, $00C0
0328F6: 00C000C000C000C000C0010001400180 dc.w $00C0, $00C0, $00C0, $00C0, $00C0, $0100, $0140, $0180
