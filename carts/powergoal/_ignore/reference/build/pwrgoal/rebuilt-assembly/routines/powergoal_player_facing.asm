; Kijkrichting in stappen van acht bijstellen
; C: logic/recovered_player.c :: powergoal_player_facing
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0170b0
; 
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0170b0
0170B0: 024000F8                 andi.w  #$f8, D0
0170B4: 322A005E                 move.w  ($5e,A2), D1
0170B8: 9041                     sub.w   D1, D0
0170BA: 671E                     beq     $170da
0170BC: 6508                     bcs     $170c6
0170BE: 0C400080                 cmpi.w  #$80, D0
0170C2: 6508                     bcs     $170cc
0170C4: 600A                     bra     $170d0
0170C6: 0C40FF80                 cmpi.w  #-$80, D0
0170CA: 6C04                     bge     $170d0
0170CC: 5041                     addq.w  #8, D1
0170CE: 6002                     bra     $170d2
0170D0: 5141                     subq.w  #8, D1
0170D2: 024100F8                 andi.w  #$f8, D1
0170D6: 3541005E                 move.w  D1, ($5e,A2)
0170DA: 4E75                     rts
