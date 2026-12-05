; Invoer naar geselecteerde actor kopiëren
; C: logic/recovered_player.c :: powergoal_latch_player_inputs
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c1bc
; De getoonde MOVE.L kopieert vier inputbytes. C verkrijgt de al geselecteerde A3-pointer via controller+8; selectie zelf staat in recovered_selection.c.
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c1bc
02C1BC: 27500028                 move.l  (A0), ($28,A3)
