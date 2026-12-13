; Gewone state6/10 en packed recovery: volgende originele dispatch
; C: logic/recovered_keeper.c :: powergoal_keeper_tick
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01be9a
; Limited existing dispatcher scope. e2/e4 mismatch uses table1bef0; state6 selects1daac, state10 selects1e006. Nonzero packed highbyte writes state and preserves low24-bit entry. New modules resume the exact exposed inner entry without running dispatcher twice. Inner RTS1bed0 precedes one original974 yield at1bed4.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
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

; ROM DATA 0x01bf08..0x01bf0c exclusive: State6 pointer1daac.
; SHA256 d4bdc1638e9c554c2dbc245d503ccd4c0a7075542058a50a7c168c7e4588e6e5
01BF08: 0001DAAC                         dc.l $0001DAAC

; ROM DATA 0x01bf18..0x01bf1c exclusive: State10 pointer1e006.
; SHA256 f38677bcb429f01266a165798aef1d733f01be52e366759fc9863357a618c66f
01BF18: 0001E006                         dc.l $0001E006
