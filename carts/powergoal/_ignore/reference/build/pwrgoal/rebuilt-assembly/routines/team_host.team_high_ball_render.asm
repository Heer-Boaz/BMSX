; Hoge-balbody, grondschaduw en oorspronkelijke projectiecache
; C: preview/team_host.inc :: team_high_ball_render
; Contract: host-adapter; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0177fa, 0x01796e, 0x031e82, 0x0321d0
; Native event-to-atlas adapter, not an additional original ROM routine. Original31e82/321d0 body selectors live in recovered_ai_animation.c. Complete45fa scale including height drives the real six-base threshold; body/shadow share draw-timeXY and independent heights. 81 actual native draw intervals compare4c/4e with original45fa, preserve50/52 and clipped54, write54 only inside original clip. Display alone opens the clip and uses fixedLOD2. Shared1796e keeps the high facing byte while ADD.B16 rounds the low byte. Original4730 coordinate conversion and the full F3 queue are not integrated. Ordered sounds are published once; the player summary duplicates no events.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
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

; Code interval begins at 0x01796e
01796E: 4CAA000C0006             movem.w ($6,A2), D2-D3
017974: 3F00                     move.w  D0, -(A7)
017976: 4EB84580                 jsr     $4580.w
01797A: 3202                     move.w  D2, D1
01797C: 064100E0                 addi.w  #$e0, D1
017980: 0C4101C0                 cmpi.w  #$1c0, D1
017984: 6434                     bcc     $179ba
017986: 3203                     move.w  D3, D1
017988: 06410080                 addi.w  #$80, D1
01798C: 0C410180                 cmpi.w  #$180, D1
017990: 6428                     bcc     $179ba
017992: 25400054                 move.l  D0, ($54,A2)
017996: 4EB84730                 jsr     $4730.w
01799A: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179A0: 35480052                 move.w  A0, ($52,A2)
0179A4: 302A0020                 move.w  ($20,A2), D0
0179A8: 4840                     swap    D0
0179AA: 302A005E                 move.w  ($5e,A2), D0
0179AE: 06000010                 addi.b  #$10, D0
0179B2: EA48                     lsr.w   #5, D0
0179B4: D05F                     add.w   (A7)+, D0
0179B6: 4EF831A0                 jmp     $31a0.w
0179BA: 48AA001C004C             movem.w D2-D4, ($4c,A2)
0179C0: 548F                     addq.l  #2, A7
0179C2: 4E75                     rts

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
