; Volledige roosterplanning uit echte taskvolgorde
; C: preview/team_host.inc :: team_step
; Contract: host; source SHA256: 1c67a079038f52cef76b38199f95aed328cef46a5ea17f27e22d0ad661f71cc8
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 
; Nieuwe hostplanner, niet de oorspronkelijke generieke scheduler. De onafhankelijke capture runtime-order-002 toont team0-selector(task20),10veldspelers,keeper0,team1-selector(task20),10veldspelers,keeper1,baltaak1f. Alle vier publieke state-/roster-/schaduw-/restartsnapshots en volledige RAM blijven identiek bij gebatchte/losse updates. M11 adds the independently captured post-ball order: announcement, actual restart workers, then matchtask21. Announcement and aimworker reuse the same original taskslot and do not coexist in this chain. Goal post-ball order is official24 before announcement25/workers before controller21, independently observed in goal-order003. Original task IDs do not define scheduling order. M14 resumes saved camera8/6 after the first goal, before selection and players. Settle36 precedes goal workers; result2c precedes2b, then controller21. The next actual neutral boundary after automatic second kickoff is1d85e at412dc8 after3775 completed updates.
; Validation: build/pwrgoal/team-host/validation.json
;
