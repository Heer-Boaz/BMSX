; Original aim indicator countdown initialization and allocation
; C: logic/recovered_restart.c :: aim_start
; Contract: factored-helper; source SHA256: 20f2b00dc1cee3262e176377d277bfb941cc17c57a5e7d463bacbb63c4934093
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0108e4
; Unsigned timer/12 initializes79a/796;798=12,79d/79c=ff,radius794=0. Requests actual task7 body1091a. No host readiness transition is substituted.
; Validation: build/pwrgoal/restart/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0108e4
0108E4: 7000                     moveq   #$0, D0
0108E6: 302D0778                 move.w  ($778,A5), D0
0108EA: 80FC000C                 divu.w  #$c, D0
0108EE: 3B40079A                 move.w  D0, ($79a,A5)
0108F2: 3B400796                 move.w  D0, ($796,A5)
0108F6: 3B7C000C0798             move.w  #$c, ($798,A5)
0108FC: 50ED079D                 st      ($79d,A5)
010900: 50ED079C                 st      ($79c,A5)
010904: 426D0794                 clr.w   ($794,A5)
010908: 2F3C0001091A             move.l  #$1091a, -(A7)
01090E: 3F3C0007                 move.w  #$7, -(A7)
010912: 4EB80A8A                 jsr     $a8a.w
010916: 5C4F                     addq.w  #6, A7
010918: 4E75                     rts
