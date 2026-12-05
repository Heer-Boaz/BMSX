; Native transport van de oorspronkelijke losse grondschaduwrequest
; C: logic/recovered_keeper.c :: ground_shadow
; Contract: transport-adapter; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01cd2a, 0x01cf4e
; Dit is een transportadapter voor de originele callerblokken, geen reconstructie van de volledige renderer. Het origineel projecteert actor-XY op grondhoogte via4580/4716 en vraagt graphic3d5/renderword0 aan bij3220. Native eventkind9 bewaart ID en wereld-X/Y vóór beweging; de host projecteert die grondpositie afzonderlijk. Body/held-ball gebruiken de eerder gecachte actorprojectie. De oorspronkelijke projectie-instructies blijven in de instructieoracle actief. MAME vergelijkt shadow-ID en wereld-XY en bewaart de werkelijke eventvolgorde.
; Validation: build/pwrgoal/keeper-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01cd2a
01CD2A: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CD30: 4EB84580                 jsr     $4580.w
01CD34: 4EB84716                 jsr     $4716.w
01CD38: 203C000003D5             move.l  #$3d5, D0
01CD3E: 4EB900003220             jsr     $3220.l

; Code interval begins at 0x01cf4e
01CF4E: 4CAA000C0006             movem.w ($6,A2), D2-D3
01CF54: 4EB84580                 jsr     $4580.w
01CF58: 4EB84716                 jsr     $4716.w
01CF5C: 203C000003D5             move.l  #$3d5, D0
01CF62: 4EB900003220             jsr     $3220.l
