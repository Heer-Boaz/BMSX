; powergoal_ai_official_tick
; C: logic/recovered_ai_animation.c :: powergoal_ai_official_tick
; Contract: partial; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x007b76, 0x007ba2
; Facinglowbyte+2d only:MOVEQ16/ADD.B/LSR.W5. Walkphase+36 adds speedword+30>>3 withWORD wrapping and unsigned80 reset; idle clears+4. Renderword0. WalkD6=80 on either clip path; idleD6 preserved. The real-state helper executes once with real projectedXY; a full-field presentation candidate must use the pre-call actor copy.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x007b76
007B76: 4EBAFFB8                 jsr     (-$48,PC) ; ($7b30)
007B7A: 4EB84580                 jsr     $4580.w
007B7E: 4EBA0088                 jsr     ($88,PC) ; ($7c08)
007B82: 4EB84730                 jsr     $4730.w
007B86: 302DFC48                 move.w  (-$3b8,A5), D0
007B8A: 303B02DA                 move.w  (-$26,PC,D0.w*2), D0
007B8E: 426A0004                 clr.w   ($4,A2)
007B92: 6058                     bra     $7bec

; Code interval begins at 0x007ba2
007BA2: 7C50                     moveq   #$50, D6
007BA4: 4EB84580                 jsr     $4580.w
007BA8: 4EBA005E                 jsr     ($5e,PC) ; ($7c08)
007BAC: 4EB84730                 jsr     $4730.w
007BB0: 302DFC48                 move.w  (-$3b8,A5), D0
007BB4: 303B02DE                 move.w  (-$22,PC,D0.w*2), D0
007BB8: 322A0030                 move.w  ($30,A2), D1
007BBC: E649                     lsr.w   #3, D1
007BBE: D26A0036                 add.w   ($36,A2), D1
007BC2: B246                     cmp.w   D6, D1
007BC4: 6502                     bcs     $7bc8
007BC6: 4241                     clr.w   D1
007BC8: 35410036                 move.w  D1, ($36,A2)
007BCC: 020100F8                 andi.b  #$f8, D1
007BD0: D041                     add.w   D1, D0
007BD2: 6018                     bra     $7bec

; Code interval begins at 0x007bec
007BEC: 4EBA001A                 jsr     ($1a,PC) ; ($7c08)
007BF0: 7210                     moveq   #$10, D1
007BF2: D22A002D                 add.b   ($2d,A2), D1
007BF6: EA49                     lsr.w   #5, D1
007BF8: D240                     add.w   D0, D1
007BFA: 7000                     moveq   #$0, D0
007BFC: 3001                     move.w  D1, D0
007BFE: 48AA000C0028             movem.w D2-D3, ($28,A2)
007C04: 4EF831A0                 jmp     $31a0.w
007C08: 3202                     move.w  D2, D1
007C0A: 064100E0                 addi.w  #$e0, D1
007C0E: 0C4101C0                 cmpi.w  #$1c0, D1
007C12: 640C                     bcc     $7c20
007C14: 3203                     move.w  D3, D1
007C16: 06410070                 addi.w  #$70, D1
007C1A: 0C410170                 cmpi.w  #$170, D1
007C1E: 6502                     bcs     $7c22
007C20: 584F                     addq.w  #4, A7
007C22: 4E75                     rts

; ROM DATA 0x007b66..0x007b6c exclusive: Three original official idle LOD bases
; SHA256 9fa464c2460f34000fe79f2a80b937251fe7ce014b5bc8e3bbb8741527dcd32d
007B66: 243D24CD25FF                     dc.w $243D, $24CD, $25FF

; ROM DATA 0x007b94..0x007b9a exclusive: Three original official walking LOD bases
; SHA256 a69737048e19479191dff4617884222b7c0325bc3a2dcfc2a4773cca9002e5b3
007B94: 244524D52589                     dc.w $2445, $24D5, $2589
