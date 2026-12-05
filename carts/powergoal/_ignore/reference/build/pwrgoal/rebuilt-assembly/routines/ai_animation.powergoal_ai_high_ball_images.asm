; powergoal_ai_high_ball_images
; C: logic/recovered_ai_animation.c :: powergoal_ai_high_ball_images
; Contract: partial; source SHA256: a1554152a410b26ce19c1346db51c90b2e4ab84536d5c8012fd18c1098560ef3
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x031e82, 0x0321d0
; 31e82 selects((facing>>4)&12)+literal poseword.321d0 selects the original direction-table word plus literal poseword. The full body renderword is preserved. Scale<0x20000 selects lod+3 even forLOD0 and doubles scale before4730. Domain entry31e82/321d0 and originalLOD0..2; raw pose/facing/renderword boundaries are independently tested. World height is never a pixel offset.
; Validation: build/pwrgoal/ai-animations/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0177fa
0177FA: 4CAA000C0006             movem.w ($6,A2), D2-D3
017800: 3F05                     move.w  D5, -(A7)
017802: 4EB84580                 jsr     $4580.w
017806: 4EB84716                 jsr     $4716.w
01780A: 3A1F                     move.w  (A7)+, D5
01780C: 203C000003D5             move.l  #$3d5, D0
017812: D045                     add.w   D5, D0
017814: 4EF83220                 jmp     $3220.w

; Code interval begins at 0x031e82
031E82: 4CAA001C0006             movem.w ($6,A2), D2-D4
031E88: 4EB845FA                 jsr     $45fa.w
031E8C: 3202                     move.w  D2, D1
031E8E: 064100E0                 addi.w  #$e0, D1
031E92: 0C4101C0                 cmpi.w  #$1c0, D1
031E96: 6452                     bcc     $31eea
031E98: 3203                     move.w  D3, D1
031E9A: 06410080                 addi.w  #$80, D1
031E9E: 0C410180                 cmpi.w  #$180, D1
031EA2: 6446                     bcc     $31eea
031EA4: 25400054                 move.l  D0, ($54,A2)
031EA8: 7A00                     moveq   #$0, D5
031EAA: 0C8000020000             cmpi.l  #$20000, D0
031EB0: 6404                     bcc     $31eb6
031EB2: D080                     add.l   D0, D0
031EB4: 7A03                     moveq   #$3, D5
031EB6: 4EB84730                 jsr     $4730.w
031EBA: 48AA000C004C             movem.w D2-D3, ($4c,A2)
031EC0: 302A0020                 move.w  ($20,A2), D0
031EC4: 4840                     swap    D0
031EC6: 302A005E                 move.w  ($5e,A2), D0
031ECA: E848                     lsr.w   #4, D0
031ECC: 0240000C                 andi.w  #$c, D0
031ED0: D06A005A                 add.w   ($5a,A2), D0
031ED4: DA6DFC48                 add.w   (-$3b8,A5), D5
031ED8: D07B53200018             add.w   ($18,PC,D5.w*2), D0
031EDE: 4EB831A0                 jsr     $31a0.w
031EE2: 7A00                     moveq   #$0, D5
031EE4: 4EF9000177FA             jmp     $177fa.l
031EEA: 48AA000C004C             movem.w D2-D3, ($4c,A2)
031EF0: 4E75                     rts

; Code interval begins at 0x0321d0
0321D0: 4CAA001C0006             movem.w ($6,A2), D2-D4
0321D6: 4EB845FA                 jsr     $45fa.w
0321DA: 3202                     move.w  D2, D1
0321DC: 064100E0                 addi.w  #$e0, D1
0321E0: 0C4101C0                 cmpi.w  #$1c0, D1
0321E4: 6454                     bcc     $3223a
0321E6: 3203                     move.w  D3, D1
0321E8: 06410080                 addi.w  #$80, D1
0321EC: 0C410180                 cmpi.w  #$180, D1
0321F0: 6448                     bcc     $3223a
0321F2: 25400054                 move.l  D0, ($54,A2)
0321F6: 7A00                     moveq   #$0, D5
0321F8: 0C8000020000             cmpi.l  #$20000, D0
0321FE: 6404                     bcc     $32204
032200: D080                     add.l   D0, D0
032202: 7A03                     moveq   #$3, D5
032204: 4EB84730                 jsr     $4730.w
032208: 48AA000C004C             movem.w D2-D3, ($4c,A2)
03220E: 302A0020                 move.w  ($20,A2), D0
032212: 4840                     swap    D0
032214: 302A005E                 move.w  ($5e,A2), D0
032218: EA48                     lsr.w   #5, D0
03221A: 303B03200026             move.w  ($26,PC,D0.w*2), D0
032220: D06A005A                 add.w   ($5a,A2), D0
032224: DA6DFC48                 add.w   (-$3b8,A5), D5
032228: D07B53200028             add.w   ($28,PC,D5.w*2), D0
03222E: 4EB831A0                 jsr     $31a0.w
032232: 7A00                     moveq   #$0, D5
032234: 4EF9000177FA             jmp     $177fa.l
03223A: 48AA000C004C             movem.w D2-D3, ($4c,A2)
032240: 4E75                     rts

; ROM DATA 0x031ef2..0x031efe exclusive: Six original body bases: normal LOD0/1/2, then enlarged LOD0/1/2; aliases retained.
; SHA256 918e5a97a51df355ef012ef2120646cd113a99daa8882a7f30a3b632dd8c5fb5
031EF2: 09C61261126118DA18DA18DA         dc.w $09C6, $1261, $1261, $18DA, $18DA, $18DA

; ROM DATA 0x032242..0x032252 exclusive: Eight original direction offsets indexed by the full unsigned facingword shifted right5. Ordinary byte values map to0,6,6,12,18,24,30,30.
; SHA256 cf2f4079bd754ebd601946bce93d64b3915d52d179b82bf66baa8551ab953da0
032242: 000000060006000C00120018001E001E dc.w $0000, $0006, $0006, $000C, $0012, $0018, $001E, $001E

; ROM DATA 0x032252..0x03225e exclusive: Six original body bases: normal LOD0/1/2, then enlarged LOD0/1/2; aliases retained.
; SHA256 387efd5ab0f54f3979cfbce0c25ca07234b43429c99f9e870806640cd5c0f2c1
032252: 08EE1136113617E817E817E8         dc.w $08EE, $1136, $1136, $17E8, $17E8, $17E8
