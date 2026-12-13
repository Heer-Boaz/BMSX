; Real selector RTS and distinct nested attack callers
; C: logic/recovered_aerial.c :: powergoal_aerial_attack_return
; Contract: shared-caller; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02fc24, 0x02fc2e, 0x02fc70, 0x02fc7a, 0x031100, 0x03125c
; Four real RTS paths return to2fc2e/2fc24/2fc7a/2fc70. All branch to2fe7e MOVEQ-1,D0/RTS. Native M15 actor4132c8 uses return addresses2fc2e,3125c,2f7b0: nested tail sets+28=FFFFFF00,+c2=FFFF then reaches2f77e; no choice reset. Direct outer selector return2f798(NOP), then2f79a/BNE2f778, is distinct and does reset choices. Original call instructions and stack consumption execute in the proof.
; Validation: build/pwrgoal/front-ball/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02f794
02F794: 4EBA0404                 jsr     ($404,PC) ; ($2fb9a)
02F798: 4E71                     nop
02F79A: 66DC                     bne     $2f778

; Code interval begins at 0x02f7aa
02F7AA: 4EB900030C48             jsr     $30c48.l
02F7B0: 60CC                     bra     $2f77e

; Code interval begins at 0x02fc1e
02FC1E: 4EB900031818             jsr     $31818.l
02FC24: 60000258                 bra     $2fe7e
02FC28: 4EB900031810             jsr     $31810.l
02FC2E: 6000024E                 bra     $2fe7e

; Code interval begins at 0x02fc6a
02FC6A: 4EB9000319D6             jsr     $319d6.l
02FC70: 6000020C                 bra     $2fe7e
02FC74: 4EB9000319CE             jsr     $319ce.l
02FC7A: 60000202                 bra     $2fe7e

; Code interval begins at 0x02fe7e
02FE7E: 70FF                     moveq   #-$1, D0
02FE80: 4E75                     rts

; Code interval begins at 0x0310fa
0310FA: 4EB90002FB6A             jsr     $2fb6a.l
031100: 660C                     bne     $3110e
031102: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
03110A: 60000054                 bra     $31160
03110E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031116: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03111C: 4E75                     rts

; Code interval begins at 0x031256
031256: 4EB90002FB6A             jsr     $2fb6a.l
03125C: 6712                     beq     $31270
03125E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031266: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03126C: 6000000E                 bra     $3127c
031270: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031278: 6000FEE6                 bra     $31160
03127C: 4E75                     rts
