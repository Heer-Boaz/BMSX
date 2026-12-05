; Original even character-count positioning
; C: logic/recovered_goal_result.c :: centered_text
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x041966
; During nonzero matchstate, counts original null-terminated bytes, clears only the count lowbyte bit0 and applies original signed WORD displacement before text writes.
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x041966
041966: 2009                     move.l  A1, D0
041968: 7200                     moveq   #$0, D1
04196A: 4A19                     tst.b   (A1)+
04196C: 6704                     beq     $41972
04196E: 5241                     addq.w  #1, D1
041970: 60F8                     bra     $4196a
041972: 020100FE                 andi.b  #$fe, D1
041976: D0C1                     adda.w  D1, A0
041978: 2240                     movea.l D0, A1
04197A: 4E75                     rts
