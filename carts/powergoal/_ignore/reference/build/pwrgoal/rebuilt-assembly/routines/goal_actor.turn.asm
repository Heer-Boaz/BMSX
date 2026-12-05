; Original low-byte shortest-direction result
; C: logic/recovered_goal_actor.c :: turn
; Contract: factored-helper; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004fb8
; SUB.B target-facing yields zero or SMI/ORI1/EXT.W => signed -1/+1. Other high bytes do not enter this comparison.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004fb8
004FB8: 9001                     sub.b   D1, D0
004FBA: 6604                     bne     $4fc0
004FBC: 4880                     ext.w   D0
004FBE: 4E75                     rts
004FC0: 5BC0                     smi     D0
004FC2: 00000001                 ori.b   #$1, D0
004FC6: 4880                     ext.w   D0
004FC8: 4E75                     rts
