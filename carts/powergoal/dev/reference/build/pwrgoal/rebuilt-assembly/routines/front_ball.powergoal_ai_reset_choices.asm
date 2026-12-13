; Distinct outer selector return and original reset; not nativeM15nestedroute
; C: logic/recovered_ai.c :: powergoal_ai_reset_choices
; Contract: shared-caller; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02f798, 0x02f98a
; Only the original outer2fb9a caller return2f798/2f79a branches to2f778 and calls2f98a. This changes choice/input fields and RNG word40e860. Nested attacking callers31100/3125c do not use it. These differences are verified separately.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02f778
02F778: 4EBA0210                 jsr     ($210,PC) ; ($2f98a)
02F77C: 4E71                     nop

; Code interval begins at 0x02f798
02F798: 4E71                     nop
02F79A: 66DC                     bne     $2f778

; Code interval begins at 0x02f98a
02F98A: 257CFFFFFFFF0028         move.l  #$ffffffff, ($28,A2)
02F992: 426A00BC                 clr.w   ($bc,A2)
02F996: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
02F99C: 356A005C00D8             move.w  ($5c,A2), ($d8,A2)
02F9A2: 102DE860                 move.b  (-$17a0,A5), D0
02F9A6: 4880                     ext.w   D0
02F9A8: D040                     add.w   D0, D0
02F9AA: 122DE861                 move.b  (-$179f,A5), D1
02F9AE: 4881                     ext.w   D1
02F9B0: D241                     add.w   D1, D1
02F9B2: 48AA000300D0             movem.w D0-D1, ($d0,A2)
02F9B8: 066D6543E860             addi.w  #$6543, (-$17a0,A5)
02F9BE: 08AA00010001             bclr    #$1, ($1,A2)
02F9C4: 4E75                     rts
