; Actieve lage richtingsbits naar hoek
; C: logic/recovered_player.c :: powergoal_decode_player_direction
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x014d14
; MOVE.W ($28,A2),D0 leest vorige/huidige bytes als big-endian woord; ANDI.W #$f selecteert de huidige richtingsbits. Index D0.w*2 is essentieel.
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x014d14
014D14: 302A0028                 move.w  ($28,A2), D0
014D18: 0240000F                 andi.w  #$f, D0
014D1C: 3200                     move.w  D0, D1
014D1E: 0C40000F                 cmpi.w  #$f, D0
014D22: 6708                     beq     $14d2c
014D24: 303B02CE                 move.w  (-$32,PC,D0.w*2), D0
014D28: 3540005C                 move.w  D0, ($5c,A2)
014D2C: 4E75                     rts

; ROM DATA 0x014cf4..0x014d14 exclusive: 16 oorspronkelijke richtingswoorden
; SHA256 efe200207db137ea25895fc4f517018dedce6122a3ac44eb29713a6e89699c01
014CF4: 0000000000000000000000A000600080 dc.w $0000, $0000, $0000, $0000, $0000, $00A0, $0060, $0080
014D04: 000000E000200000000000C000400000 dc.w $0000, $00E0, $0020, $0000, $0000, $00C0, $0040, $0000
