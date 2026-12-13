; Volgende state5/7 dispatch na werkelijk stateverzoek
; C: logic/recovered_keeper.c :: powergoal_keeper_tick
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01be9a
; The existing dispatcher processes a packed entry or an e2/e4 change through table 0x1bef0. New-route fallback resumes the actual exposed entry without executing dispatch twice. Table 0x1bf04 contains 0x1d85e; table 0x1bf0c contains 0x1dd96. The inner RTS returns to 0x1bed0 before the outer 0x974 scheduler wait.
; Validation: build/pwrgoal/keeper-route/validation.json [historical attestation only; original execution not repeated]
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

; ROM DATA 0x01bf04..0x01bf08 exclusive: Originalstate5 entry1d85e.
; SHA256 d2f98b86c7423af7701ed6693c4ea7cbef11487d2c990cd36eeffd63fc18046c
01BF04: 0001D85E                         dc.l $0001D85E

; ROM DATA 0x01bf0c..0x01bf10 exclusive: Originalstate7 entry1dd96.
; SHA256 85c99bce4d060316fbf86860fe5396a38dad5a6f54b056c84907969f039d0da9
01BF0C: 0001DD96                         dc.l $0001DD96
