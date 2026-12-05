; Unsigned distance and separately wrapped signed height bounds
; C: logic/recovered_front_ball.c :: contact
; Contract: factored-helper; source SHA256: 98eefbe9729637dcde177d8673632e162d7c64f8e9f550a732ecabbb645ba6d6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031bb0
; Free-ball bit7, unsigned actor+72<=f0, then signed actorheight+40<=ballheight<=actorheight+220 with each word addition wrapping separately. Matchstate0 then original2b22a claim, ball bit3 set, speed and vertical velocity zero. Body/shadow have already been requested.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031bb0
031BB0: 4A2D3B48                 tst.b   ($3b48,A5)
031BB4: 6B3A                     bmi     $31bf0
031BB6: 0C6A00F00072             cmpi.w  #$f0, ($72,A2)
031BBC: 6232                     bhi     $31bf0
031BBE: 302A000A                 move.w  ($a,A2), D0
031BC2: 06400040                 addi.w  #$40, D0
031BC6: B06D3B52                 cmp.w   ($3b52,A5), D0
031BCA: 6E24                     bgt     $31bf0
031BCC: 064001E0                 addi.w  #$1e0, D0
031BD0: B06D3B52                 cmp.w   ($3b52,A5), D0
031BD4: 6D1A                     blt     $31bf0
031BD6: 4A6D0090                 tst.w   ($90,A5)
031BDA: 6614                     bne     $31bf0
031BDC: 4EB90002B22A             jsr     $2b22a.l
031BE2: 08ED00033B48             bset    #$3, ($3b48,A5)
031BE8: 426D3B6A                 clr.w   ($3b6a,A5)
031BEC: 42AD3B74                 clr.l   ($3b74,A5)
031BF0: 4E75                     rts
