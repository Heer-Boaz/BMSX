; Result pose/style/offset selector and original compressed tilemap draw
; C: logic/recovered_goal_result.c :: panel
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00a4ae
; Signed-byte appearance slot enters a WORD<<5. Word pose and offset arithmetic is preserved. Team+17 selects c420 versus8422. Existing announcement3664 supplies the actual decoder and direct32-bit tile writes.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00a4ae
00A4AE: EB49                     lsl.w   #5, D1
00A4B0: D040                     add.w   D0, D0
00A4B2: 4841                     swap    D1
00A4B4: 3200                     move.w  D0, D1
00A4B6: 4841                     swap    D1
00A4B8: D041                     add.w   D1, D0
00A4BA: D0FB0092                 adda.w  (-$6e,PC,D0.w), A0
00A4BE: D241                     add.w   D1, D1
00A4C0: 2001                     move.l  D1, D0
00A4C2: 4840                     swap    D0
00A4C4: D040                     add.w   D0, D0
00A4C6: D240                     add.w   D0, D1
00A4C8: 4A290017                 tst.b   ($17,A1)
00A4CC: 6606                     bne     $a4d4
00A4CE: 303CC420                 move.w  #$c420, D0
00A4D2: 6004                     bra     $a4d8
00A4D4: 303C8422                 move.w  #$8422, D0
00A4D8: 227B1120FEB4             movea.l (-$14c,PC,D1.w), A1
00A4DE: 4EF83664                 jmp     $3664.w

; ROM DATA 0x00a38e..0x00a44e exclusive: 48 original compressed tilemap pointers: three appearance slots times16 poses
; SHA256 78b97cedc7552c586979b6b18a5c9dce93abec3b12ae19000b7fffefe4ef17c6
00A38E: 0004A0540004A05A0004A0680004A07C dc.l $0004A054, $0004A05A, $0004A068, $0004A07C
00A39E: 0004A0900004A0AE0004A0C20004A0D6 dc.l $0004A090, $0004A0AE, $0004A0C2, $0004A0D6
00A3AE: 0004A0EA0004A0FC0004A1160004A128 dc.l $0004A0EA, $0004A0FC, $0004A116, $0004A128
00A3BE: 0004A1380004A1480004A15E0004A176 dc.l $0004A138, $0004A148, $0004A15E, $0004A176
00A3CE: 0004A1A00004A1AE0004A1BE0004A1CE dc.l $0004A1A0, $0004A1AE, $0004A1BE, $0004A1CE
00A3DE: 0004A1DC0004A1EA0004A1F80004A20E dc.l $0004A1DC, $0004A1EA, $0004A1F8, $0004A20E
00A3EE: 0004A2240004A2320004A24E0004A25E dc.l $0004A224, $0004A232, $0004A24E, $0004A25E
00A3FE: 0004A2720004A2860004A2960004A2A4 dc.l $0004A272, $0004A286, $0004A296, $0004A2A4
00A40E: 0004A2BC0004A2D20004A2EE0004A30A dc.l $0004A2BC, $0004A2D2, $0004A2EE, $0004A30A
00A41E: 0004A31E0004A3260004A32E0004A334 dc.l $0004A31E, $0004A326, $0004A32E, $0004A334
00A42E: 0004A3460004A35A0004A37C0004A392 dc.l $0004A346, $0004A35A, $0004A37C, $0004A392
00A43E: 0004A3A80004A3BA0004A3CA0004A3DA dc.l $0004A3A8, $0004A3BA, $0004A3CA, $0004A3DA

; ROM DATA 0x00a44e..0x00a4ae exclusive: 48 signed destination offsets
; SHA256 90cc79d8563a35d3a5305260fcd5bd8f9316ea5ad80ed6ef247ae3606014ef04
00A44E: 00000000000000000000000000000100 dc.w $0000, $0000, $0000, $0000, $0000, $0000, $0000, $0100
00A45E: 01000100000000000000000000000000 dc.w $0100, $0100, $0000, $0000, $0000, $0000, $0000, $0000
00A46E: 00000000000000000000000000000004 dc.w $0000, $0000, $0000, $0000, $0000, $0000, $0000, $0004
00A47E: 00040004000000000000000000000000 dc.w $0004, $0004, $0000, $0000, $0000, $0000, $0000, $0000
00A48E: 00000000000000000000000000000180 dc.w $0000, $0000, $0000, $0000, $0000, $0000, $0000, $0180
00A49E: 01800180000000000000000000000000 dc.w $0180, $0180, $0000, $0000, $0000, $0000, $0000, $0000
