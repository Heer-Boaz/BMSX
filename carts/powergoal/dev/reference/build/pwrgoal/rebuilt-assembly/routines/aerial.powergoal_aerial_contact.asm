; Oorspronkelijk venster voor staande balopvang
; C: logic/recovered_aerial.c :: powergoal_aerial_contact
; Contract: reconstructed; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x032416
; Vrije bal, unsigned actorafstand<=f0, signed balhoogte<=220 en matchstate nul. De bestaande2b22a-claim bewaart bezit en geschiedenis; daarna balbit3, snelheid0 en verticale snelheid0. Return1 benoemt dat het claimpad is uitgevoerd, niet de oorspronkelijke scratch-D0.
; Validation: build/pwrgoal/aerial/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x031bd6
031BD6: 4A6D0090                 tst.w   ($90,A5)
031BDA: 6614                     bne     $31bf0
031BDC: 4EB90002B22A             jsr     $2b22a.l
031BE2: 08ED00033B48             bset    #$3, ($3b48,A5)
031BE8: 426D3B6A                 clr.w   ($3b6a,A5)
031BEC: 42AD3B74                 clr.l   ($3b74,A5)
031BF0: 4E75                     rts

; Code interval begins at 0x032416
032416: 4A2D3B48                 tst.b   ($3b48,A5)
03241A: 6B00F7D4                 bmi     $31bf0
03241E: 0C6A00F00072             cmpi.w  #$f0, ($72,A2)
032424: 6200F7CA                 bhi     $31bf0
032428: 0C6D02203B52             cmpi.w  #$220, ($3b52,A5)
03242E: 6E00F7C0                 bgt     $31bf0
032432: 6000F7A2                 bra     $31bd6
