; Actual keeper state2 entry and stored/packed continuation caller
; C: logic/recovered_keeper.c :: powergoal_keeper_tick
; Contract: dispatcher; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01be9a
; A2/A5/A6 are native caller addresses, not measured physical keeper registers. Unknown GPRs are varied fixtures. Historical goal register context is never substituted.
; Validation: build/pwrgoal/keeper-ready-jump/validation.json [historical attestation only; original execution not repeated]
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

; ROM DATA 0x01bef0..0x01bf44 exclusive: Original21-entry keeper state table
; SHA256 8490dc027cb86c1d897252f42f83a71b482cd04e4509a29cc1489ce0f329c5b5
01BEF0: 0001BF5C0001BF860001C3700001D062 dc.l $0001BF5C, $0001BF86, $0001C370, $0001D062
01BF00: 0001D4CE0001D85E0001DAAC0001DD96 dc.l $0001D4CE, $0001D85E, $0001DAAC, $0001DD96
01BF10: 0001BF860001DE340001E0060001E180 dc.l $0001BF86, $0001DE34, $0001E006, $0001E180
01BF20: 0001E18E0001E3640001EFE60001BF86 dc.l $0001E18E, $0001E364, $0001EFE6, $0001BF86
01BF30: 0001BF860001BF860001BF860001BF86 dc.l $0001BF86, $0001BF86, $0001BF86, $0001BF86
01BF40: 0001F118                         dc.l $0001F118
