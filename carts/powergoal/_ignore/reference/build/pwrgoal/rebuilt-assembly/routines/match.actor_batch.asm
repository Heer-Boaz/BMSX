; Reactie aanvragen voor tien of elf spelers
; C: logic/recovered_match.c :: actor_batch
; Contract: internal-helper; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0108a4
; Callbackacceptatie is een expliciet callerinput; geweigerde actor/actionparen worden in de oorspronkelijke retrylijst geschreven.
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0108a4
0108A4: 7C0A                     moveq   #$a, D6
0108A6: 7000                     moveq   #$0, D0
0108A8: 6004                     bra     $108ae

; Code interval begins at 0x0108ae
0108AE: B1CA                     cmpa.l  A2, A0
0108B0: 6726                     beq     $108d8
0108B2: 4A50                     tst.w   (A0)
0108B4: 6F22                     ble     $108d8
0108B6: 4A68000A                 tst.w   ($a,A0)
0108BA: 661C                     bne     $108d8
0108BC: 08E80000003D             bset    #$0, ($3d,A0)
0108C2: 3147003E                 move.w  D7, ($3e,A0)
0108C6: 3F280022                 move.w  ($22,A0), -(A7)
0108CA: 4EB80B8A                 jsr     $b8a.w
0108CE: 544F                     addq.w  #2, A7
0108D0: 6406                     bcc     $108d8
0108D2: 22C8                     move.l  A0, (A1)+
0108D4: 32C7                     move.w  D7, (A1)+
0108D6: 5240                     addq.w  #1, D0
0108D8: 41E80100                 lea     ($100,A0), A0
0108DC: 51CEFFD0                 dbra    D6, $108ae
0108E0: 5340                     subq.w  #1, D0
0108E2: 4E75                     rts
