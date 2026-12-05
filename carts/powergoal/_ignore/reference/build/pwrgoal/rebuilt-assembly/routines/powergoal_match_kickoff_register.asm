; Action14 registreert echte aftrapcallback
; C: logic/recovered_match.c :: powergoal_match_kickoff_register
; Contract: partial; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0106be
; 
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0106be
0106BE: 487900010748             pea     $10748.l
0106C4: 4EB80B7E                 jsr     $b7e.w
0106C8: 584F                     addq.w  #4, A7
0106CA: 426D06EA                 clr.w   ($6ea,A5)
0106CE: 303C0080                 move.w  #$80, D0
0106D2: 3E2A0020                 move.w  ($20,A2), D7
0106D6: 08120000                 btst    #$0, (A2)
0106DA: 6706                     beq     $106e2
0106DC: 7000                     moveq   #$0, D0
0106DE: 08C7000F                 bset    #$f, D7
0106E2: 3540000C                 move.w  D0, ($c,A2)
0106E6: 4847                     swap    D7
0106E8: 3E3C11B8                 move.w  #$11b8, D7
0106EC: 49F900015510             lea     $15510.l, A4
0106F2: 022A00FC005F             andi.b  #$fc, ($5f,A2)
