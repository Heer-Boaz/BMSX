; Original7-by8 final rectangle clear
; C: logic/recovered_goal_result.c :: clear_tiles
; Contract: factored-helper; source SHA256: fce5cb18a2e72a76c0db46b8cb35307f590df8a54b0d1b4c8abe55f8be0d2c70
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x003744
; 
; Validation: build/pwrgoal/goal-result/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x003744
003744: 43D0                     lea     (A0), A1
003746: 3002                     move.w  D2, D0
003748: 4290                     clr.l   (A0)
00374A: 5948                     subq.w  #4, A0
00374C: 51CAFFFA                 dbra    D2, $3748
003750: 43E9FF80                 lea     (-$80,A1), A1
003754: 2049                     movea.l A1, A0
003756: 3400                     move.w  D0, D2
003758: 51CBFFEE                 dbra    D3, $3748
00375C: 4E75                     rts
