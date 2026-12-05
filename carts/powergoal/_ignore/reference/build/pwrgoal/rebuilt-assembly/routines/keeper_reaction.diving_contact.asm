; Duikcontactprefix met eigen rechthoek en relatieve hoogtegrens
; C: logic/recovered_keeper.c :: diving_contact
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0213ce
; De oorspronkelijke prefix laadt bal-XYZ, kiest A1=2150c en schrijft actor+f2=0200. De private C-helper voert dit contract uit via contact_window en zet het resultaat om naar de bestaande native keeper-eventstructuur. De oorspronkelijke shared body213de is afzonderlijk gekoppeld. De testbridge stelt uitsluitend voor de oraclevergelijking dit private contract bloot; er is geen nieuwe publieke spel-API.
; Validation: build/pwrgoal/keeper-reaction/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0213ce
0213CE: 4CAD001C3B4E             movem.w ($3b4e,A5), D2-D4
0213D4: 43FA0136                 lea     ($136,PC) ; ($2150c), A1
0213D8: 357C020000F2             move.w  #$200, ($f2,A2)

; ROM DATA 0x02150c..0x021514 exclusive: Duikrechthoek: X-bias96, unsigned extent193; Y-bias272, unsigned extent545
; SHA256 bb01d83a62489578d151d48d92567988c10850dd94987dc559ab40d4e9fd790c
02150C: 006000C101100221                 dc.w $0060, $00C1, $0110, $0221
