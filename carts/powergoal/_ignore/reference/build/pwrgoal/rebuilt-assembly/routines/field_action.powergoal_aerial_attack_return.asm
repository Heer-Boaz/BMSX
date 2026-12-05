; Actual field-action RTS selector and retained attacking callers
; C: logic/recovered_aerial.c :: powergoal_aerial_attack_return
; Contract: shared-caller; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fe32, 0x02fe4c, 0x031100, 0x03125c
; Original RTS32f2e consumes the actual action return.32722 returns2fe32;3271a returns2fe4c. Both branches reach2fe7e MOVEQ-1/RTS. Outer selector2f79a or attacking tails31100/3125c remain distinct. The nested attacking tails write actor+28=ffffff00 and+c2=ffff before their outer2f77e continuation; action never performs14ba8 reset. Original native selectors choose the proper caller at action entry.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02fe2c
02FE2C: 4EB900032722             jsr     $32722.l
02FE32: 6000004A                 bra     $2fe7e

; Code interval begins at 0x02fe46
02FE46: 4EB90003271A             jsr     $3271a.l
02FE4C: 60000030                 bra     $2fe7e

; Code interval begins at 0x02fe7e
02FE7E: 70FF                     moveq   #-$1, D0
02FE80: 4E75                     rts

; Code interval begins at 0x031100
031100: 660C                     bne     $3110e
031102: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
03110A: 60000054                 bra     $31160
03110E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031116: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03111C: 4E75                     rts

; Code interval begins at 0x03125c
03125C: 6712                     beq     $31270
03125E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031266: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03126C: 6000000E                 bra     $3127c
