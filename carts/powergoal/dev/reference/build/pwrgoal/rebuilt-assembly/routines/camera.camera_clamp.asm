; Vier oorspronkelijke camerabegrenzingen en tile-stripverzoeken
; C: logic/recovered_camera.c :: camera_clamp
; Contract: internal-helper; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004bee, 0x004c2e, 0x004c6e, 0x004cae
; Signed63 step maximum and original axis bounds, fc62 tile threshold. The original4d72 body is an explicit video event, not executed by this camera module.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004bee
004BEE: 0C40003F                 cmpi.w  #$3f, D0
004BF2: 6F04                     ble     $4bf8
004BF4: 303C003F                 move.w  #$3f, D0
004BF8: 322DFC56                 move.w  (-$3aa,A5), D1
004BFC: D240                     add.w   D0, D1
004BFE: B26DFC5A                 cmp.w   (-$3a6,A5), D1
004C02: 6F04                     ble     $4c08
004C04: 322DFC5A                 move.w  (-$3a6,A5), D1
004C08: 3B41FC56                 move.w  D1, (-$3aa,A5)
004C0C: 4A6DFC4A                 tst.w   (-$3b6,A5)
004C10: 671A                     beq     $4c2c
004C12: 3001                     move.w  D1, D0
004C14: 322DFC62                 move.w  (-$39e,A5), D1
004C18: B041                     cmp.w   D1, D0
004C1A: 6D10                     blt     $4c2c
004C1C: 06410040                 addi.w  #$40, D1
004C20: 3B41FC62                 move.w  D1, (-$39e,A5)
004C24: 064000E0                 addi.w  #$e0, D0
004C28: 4EFA0148                 jmp     ($148,PC) ; ($4d72)
004C2C: 4E75                     rts
004C2E: 0C40003F                 cmpi.w  #$3f, D0
004C32: 6F04                     ble     $4c38
004C34: 303C003F                 move.w  #$3f, D0
004C38: 322DFC56                 move.w  (-$3aa,A5), D1
004C3C: 9240                     sub.w   D0, D1
004C3E: B26DFC5C                 cmp.w   (-$3a4,A5), D1
004C42: 6C04                     bge     $4c48
004C44: 322DFC5C                 move.w  (-$3a4,A5), D1
004C48: 3B41FC56                 move.w  D1, (-$3aa,A5)
004C4C: 4A6DFC4A                 tst.w   (-$3b6,A5)
004C50: 671A                     beq     $4c6c
004C52: 3001                     move.w  D1, D0
004C54: 322DFC62                 move.w  (-$39e,A5), D1
004C58: 04410040                 subi.w  #$40, D1
004C5C: B041                     cmp.w   D1, D0
004C5E: 6E0C                     bgt     $4c6c
004C60: 3B41FC62                 move.w  D1, (-$39e,A5)
004C64: 044000A0                 subi.w  #$a0, D0
004C68: 4EFA0108                 jmp     ($108,PC) ; ($4d72)
004C6C: 4E75                     rts
004C6E: 0C40003F                 cmpi.w  #$3f, D0
004C72: 6F04                     ble     $4c78
004C74: 303C003F                 move.w  #$3f, D0
004C78: 322DFC54                 move.w  (-$3ac,A5), D1
004C7C: D240                     add.w   D0, D1
004C7E: B26DFC5E                 cmp.w   (-$3a2,A5), D1
004C82: 6F04                     ble     $4c88
004C84: 322DFC5E                 move.w  (-$3a2,A5), D1
004C88: 3B41FC54                 move.w  D1, (-$3ac,A5)
004C8C: 4A6DFC4A                 tst.w   (-$3b6,A5)
004C90: 661A                     bne     $4cac
004C92: 3001                     move.w  D1, D0
004C94: 322DFC62                 move.w  (-$39e,A5), D1
004C98: B041                     cmp.w   D1, D0
004C9A: 6D10                     blt     $4cac
004C9C: 06410040                 addi.w  #$40, D1
004CA0: 3B41FC62                 move.w  D1, (-$39e,A5)
004CA4: 06400160                 addi.w  #$160, D0
004CA8: 4EFA00C8                 jmp     ($c8,PC) ; ($4d72)
004CAC: 4E75                     rts
004CAE: 0C40003F                 cmpi.w  #$3f, D0
004CB2: 6F04                     ble     $4cb8
004CB4: 303C003F                 move.w  #$3f, D0
004CB8: 322DFC54                 move.w  (-$3ac,A5), D1
004CBC: 9240                     sub.w   D0, D1
004CBE: B26DFC60                 cmp.w   (-$3a0,A5), D1
004CC2: 6C04                     bge     $4cc8
004CC4: 322DFC60                 move.w  (-$3a0,A5), D1
004CC8: 3B41FC54                 move.w  D1, (-$3ac,A5)
004CCC: 4A6DFC4A                 tst.w   (-$3b6,A5)
004CD0: 661A                     bne     $4cec
004CD2: 3001                     move.w  D1, D0
004CD4: 322DFC62                 move.w  (-$39e,A5), D1
004CD8: 04410040                 subi.w  #$40, D1
004CDC: B041                     cmp.w   D1, D0
004CDE: 6E0C                     bgt     $4cec
004CE0: 3B41FC62                 move.w  D1, (-$39e,A5)
004CE4: 04400020                 subi.w  #$20, D0
004CE8: 4EFA0088                 jmp     ($88,PC) ; ($4d72)
004CEC: 4E75                     rts
