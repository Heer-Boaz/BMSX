; Werkelijke resultaattaak, callback en voltooid videowerk
; C: preview/team_goal_host.inc :: team_goal_result_step
; Contract: host-adapter; source SHA256: 316237fb9d0a323e8caaafd41fe833672a76dac4502cc1f44ad0f789ecc247cd
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 
; Native adapter for result2c/2b. A callback only consumes a live registered recipient; earlier/later slots retain their real same/next-update behavior. Queue completion follows an accepted actually executed host video job and does not remove the original blocking yield.
; Validation: build/pwrgoal/native-preview/validation.json
;
