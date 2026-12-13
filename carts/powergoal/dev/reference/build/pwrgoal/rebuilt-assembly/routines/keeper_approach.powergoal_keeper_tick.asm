; State13-dispatch naar benadering of expliciet verpakte held-entry
; C: logic/recovered_keeper.c :: powergoal_keeper_tick
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01be9a
; Beperkte M11-verificatie van de bestaande dispatcher. Gewone statewissel e2=13/e4!=13 laadt tabel1bf24=1e364. Een verpakte0d01e60a schrijft dezelfde state13 en bewaart de directe1e60a-ingang. State13 betekent dus niet op zichzelf balbezit. Eenzelfde13-state met een bewaarde1e5ac of1e60a voert die echte continuation uit. Elke coroutine-RTS keert terug naar1bed0; de buitenste projectie/yield blijft hostwerk.
; Validation: build/pwrgoal/keeper-approach/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01be9a
01BE9A: 102A00DE                 move.b  ($de,A2), D0
01BE9E: 6710                     beq     $1beb0
01BEA0: 4880                     ext.w   D0
01BEA2: 422A00DE                 clr.b   ($de,A2)
01BEA6: 354000E2                 move.w  D0, ($e2,A2)
01BEAA: 354000E4                 move.w  D0, ($e4,A2)
01BEAE: 601A                     bra     $1beca
01BEB0: 302A00E2                 move.w  ($e2,A2), D0
01BEB4: B06A00E4                 cmp.w   ($e4,A2), D0
01BEB8: 6710                     beq     $1beca
01BEBA: 354000E4                 move.w  D0, ($e4,A2)
01BEBE: 41FA0030                 lea     ($30,PC) ; ($1bef0), A0
01BEC2: E540                     asl.w   #2, D0
01BEC4: 2570000000DE             move.l  (A0,D0.w), ($de,A2)
01BECA: 206A00DE                 movea.l ($de,A2), A0
01BECE: 4E90                     jsr     (A0)

; ROM DATA 0x01bf24..0x01bf28 exclusive: State13-tablepointer naar1e364
; SHA256 8c000b873b82c7fc02f6eaa11cd928e2b5770ce31fd9be5392b7a042e631ef41
01BF24: 0001E364                         dc.l $0001E364
