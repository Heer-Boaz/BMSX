; Official first-set flag priority and actual70e0 registration
; C: logic/recovered_goal_actor.c :: powergoal_goal_official_dispatch
; Contract: reconstructed; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0070e0
; BFFFO examines the 16-bit official flags. Equal saved priority or no flags re-registers70e0 and returns to the interrupted continuation. A newly selected priority clears410150, writes actor+3c and returns the exact70a0 handler. No blanket7108 dispatch.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0070e0
0070E0: EDD20010                 bfffo   D0, (A2) {0:16}; (2+)
0070E4: 6714                     beq     $70fa
0070E6: B02A003C                 cmp.b   ($3c,A2), D0
0070EA: 670E                     beq     $70fa
0070EC: 51ED0150                 sf      ($150,A5)
0070F0: 1540003C                 move.b  D0, ($3c,A2)
0070F4: 4EFB0521FFAA             jmp     ([-$56,PC,D0.w*4])
0070FA: 4879000070E0             pea     $70e0.l
007100: 4EB80B7E                 jsr     $b7e.w
007104: 584F                     addq.w  #4, A7
007106: 4E75                     rts

; ROM DATA 0x0070a0..0x0070e0 exclusive: Sixteen official callback-priority targets
; SHA256 cf4497771e5bfe45dbcc5f572e7388737f25d6fe0f9182397192fc88f944cc02
0070A0: 00007108000071EA0000738A00007550 dc.l $00007108, $000071EA, $0000738A, $00007550
0070B0: 000079BC0000771C0000782200007936 dc.l $000079BC, $0000771C, $00007822, $00007936
0070C0: 000076840000708A0000708A0000708A dc.l $00007684, $0000708A, $0000708A, $0000708A
0070D0: 0000708A0000708A00007A6400006FA8 dc.l $0000708A, $0000708A, $00007A64, $00006FA8
