; Original7-by8 rectangle copy then clear
; C: logic/recovered_goal_result.c :: move_tiles
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00375e
; Every source long is read before its copy and clear. Earlier emitted direct writes remain visible to later reads. Actual displacements1000/f000 separate the two rectangles.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00375e
00375E: 43D0                     lea     (A0), A1
003760: 3202                     move.w  D2, D1
003762: 21900000                 move.l  (A0), (A0,D0.w)
003766: 4290                     clr.l   (A0)
003768: 5948                     subq.w  #4, A0
00376A: 51CAFFF6                 dbra    D2, $3762
00376E: 43E9FF80                 lea     (-$80,A1), A1
003772: 2049                     movea.l A1, A0
003774: 3401                     move.w  D1, D2
003776: 51CBFFEA                 dbra    D3, $3762
00377A: 4E75                     rts
