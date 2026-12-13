; Herstelteller versnellen wanneer een andere actor de bal bezit
; C: logic/recovered_keeper.c :: deflect_takeover
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x021872
; Balbit7 plus een andere eigenaar verlaagt context+26 alleen vanaf signed4 en telt drie op bij context+12. De caller telt daarna zijn eigen ene update op; word-wrap en signedgrens blijven behouden.
; Validation: build/pwrgoal/keeper-deflect/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x021872
021872: 082D00073B48             btst    #$7, ($3b48,A5)
021878: 6718                     beq     $21892
02187A: B5ED1B8A                 cmpa.l  ($1b8a,A5), A2
02187E: 6712                     beq     $21892
021880: 0C6E00040026             cmpi.w  #$4, ($26,A6)
021886: 6D06                     blt     $2188e
021888: 046E00040026             subi.w  #$4, ($26,A6)
02188E: 566E0012                 addq.w  #3, ($12,A6)
021892: 4E75                     rts
