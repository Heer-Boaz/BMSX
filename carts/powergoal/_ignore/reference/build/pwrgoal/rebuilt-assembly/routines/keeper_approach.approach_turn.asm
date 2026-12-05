; Exacte byte-facing naar teamrichting tijdens balopvang
; C: logic/recovered_keeper.c :: approach_turn
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fa78
; Private synchrone1fa78-helper. D0.b is de gewenste richting (de caller gebruikt0 voor team1 en128 voor team0). Alleen actor+5f wijzigt met1 richting het teken van SUB.B; de highbyte+5e blijft bewaard. Gelijke byte verandert niet; de exacte half-cirkel128 kiest verhogen. Alle256 facingbytes, beide echte targets en vier highbyteklassen worden tegen oorspronkelijke instructies vergeleken. D1-clobbers zijn niet als publieke C-uitvoer gemodelleerd.
; Validation: build/pwrgoal/keeper-approach/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fa78
01FA78: B02A005F                 cmp.b   ($5f,A2), D0
01FA7C: 6718                     beq     $1fa96
01FA7E: 7200                     moveq   #$0, D1
01FA80: 122A005F                 move.b  ($5f,A2), D1
01FA84: 9200                     sub.b   D0, D1
01FA86: 6A08                     bpl     $1fa90
01FA88: 062A0001005F             addi.b  #$1, ($5f,A2)
01FA8E: 6006                     bra     $1fa96
01FA90: 042A0001005F             subi.b  #$1, ($5f,A2)
01FA96: 4E75                     rts
