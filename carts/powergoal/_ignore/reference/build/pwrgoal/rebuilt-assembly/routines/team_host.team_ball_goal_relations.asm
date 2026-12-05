; Doelafstand en doelhoek uit de juiste bal-/hervattingsbron
; C: preview/team_host.inc :: team_ball_goal_relations
; Contract: reconstructed; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02a72c
; Originele baltaakstaart selecteert bal, eigenaar, voorspeld eindpunt of hervattingspunt en schrijft beide doelrelaties op ball+84/+88. Geometrie2bc1c gebruikt recovered_geometry.c. Einde ligt vóór de echte yield0974.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02a72c
02A72C: 302D0090                 move.w  ($90,A5), D0
02A730: 6712                     beq     $2a744
02A732: 0C400003                 cmpi.w  #$3, D0
02A736: 6732                     beq     $2a76a
02A738: 0C400004                 cmpi.w  #$4, D0
02A73C: 6734                     beq     $2a772
02A73E: 0C400005                 cmpi.w  #$5, D0
02A742: 672E                     beq     $2a772
02A744: 4A6D1B88                 tst.w   ($1b88,A5)
02A748: 6A0C                     bpl     $2a756
02A74A: 4A52                     tst.w   (A2)
02A74C: 6B10                     bmi     $2a75e
02A74E: 4CAA00300006             movem.w ($6,A2), D4-D5
02A754: 6022                     bra     $2a778
02A756: 4CAD00301B84             movem.w ($1b84,A5), D4-D5
02A75C: 601A                     bra     $2a778
02A75E: 206D1B8A                 movea.l ($1b8a,A5), A0
02A762: 4CA800300006             movem.w ($6,A0), D4-D5
02A768: 600E                     bra     $2a778
02A76A: 4CAD0030014C             movem.w ($14c,A5), D4-D5
02A770: 6006                     bra     $2a778
02A772: 4CAD003006E6             movem.w ($6e6,A5), D4-D5
02A778: 303CE400                 move.w  #$e400, D0
02A77C: 323C1000                 move.w  #$1000, D1
02A780: 9044                     sub.w   D4, D0
02A782: 9245                     sub.w   D5, D1
02A784: 4EB90002BC1C             jsr     $2bc1c.l
02A78A: 48AA00030084             movem.w D0-D1, ($84,A2)
02A790: 303C1C00                 move.w  #$1c00, D0
02A794: 323C1000                 move.w  #$1000, D1
02A798: 9044                     sub.w   D4, D0
02A79A: 9245                     sub.w   D5, D1
02A79C: 4EB90002BC1C             jsr     $2bc1c.l
02A7A2: 48AA00030088             movem.w D0-D1, ($88,A2)
