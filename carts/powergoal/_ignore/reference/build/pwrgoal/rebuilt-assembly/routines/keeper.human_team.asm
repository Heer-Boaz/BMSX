; Keeper: menselijke teamvlag testen
; C: logic/recovered_keeper.c :: human_team
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fa98
; 
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fa98
01FA98: 206A0066                 movea.l ($66,A2), A0
01FA9C: 4A280016                 tst.b   ($16,A0)
01FAA0: 6606                     bne     $1faa8
01FAA2: 7000                     moveq   #$0, D0
01FAA4: 5340                     subq.w  #1, D0
01FAA6: 4E75                     rts
01FAA8: 7000                     moveq   #$0, D0
01FAAA: 4E75                     rts
