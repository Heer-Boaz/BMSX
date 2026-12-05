; Original held-ball offsets with byte-rounded signed index
; C: logic/recovered_field_action.c :: hold_position
; Contract: factored-helper; source SHA256: 0a7a171f044874e4594e2aa2da29dbc3fc3c0290e075ed36a32528f8f00aeb55
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0327c2
; MOVE.W facing, ADD.B16 and LSR.B5 retain the facing high byte; signed word*4 indexes MOVEM.W XY offsets. Ball XY receives actorXY+offset with word wrap. Ballheight is actorheight+120, also word-wrapped.
; Validation: build/pwrgoal/field-action/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0327c2
0327C2: 302A005E                 move.w  ($5e,A2), D0
0327C6: 06000010                 addi.b  #$10, D0
0327CA: EA08                     lsr.b   #5, D0
0327CC: 4CBB0003052000C4         movem.w ($c4,PC,D0.w*4), D0-D1
0327D4: D06A0006                 add.w   ($6,A2), D0
0327D8: D26A0008                 add.w   ($8,A2), D1
0327DC: 342A000A                 move.w  ($a,A2), D2
0327E0: 06420120                 addi.w  #$120, D2
0327E4: 48AD00073B4E             movem.w D0-D2, ($3b4e,A5)

; ROM DATA 0x032894..0x0328b4 exclusive: Eight signed XY held-ball offsets (two words per direction)
; SHA256 ec6278095d273461596ea0a88e9b0b6892aa26630bb1e53002249c00c338eb5c
032894: 00C0000000870087000000C0FF790087 dc.w $00C0, $0000, $0087, $0087, $0000, $00C0, $FF79, $0087
0328A4: FF400000FF79FF790000FF400087FF79 dc.w $FF40, $0000, $FF79, $FF79, $0000, $FF40, $0087, $FF79
