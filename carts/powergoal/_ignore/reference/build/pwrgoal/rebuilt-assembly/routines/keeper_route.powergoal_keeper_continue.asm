; Werkelijke state5-caller vraagt5 aan en keert terug vóór dispatch
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c23a
; Concrete caller for native actor 0x412dc8. The ordinary positioning route applies the original match, area and distance guards to a non-owned ball. At 0x1c28c, e2 becomes 5 and de becomes 0x1c29c; RTS at 0x1c29a returns to 0x1bed0. Old e4 = 1 persists until the next dispatch. The natural MAME caller snapshots independently show that only these two fields change.
; Validation: build/pwrgoal/keeper-route/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c23a
01C23A: 4A6D0090                 tst.w   ($90,A5)
01C23E: 660000A6                 bne     $1c2e6
01C242: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C248: 082D00073B48             btst    #$7, ($3b48,A5)
01C24E: 670A                     beq     $1c25a
01C250: 4EBA698C                 jsr     ($698c,PC) ; ($22bde)
01C254: 6B000090                 bmi     $1c2e6
01C258: 6012                     bra     $1c26c
01C25A: 4A6D3B6A                 tst.w   ($3b6a,A5)
01C25E: 6706                     beq     $1c266
01C260: 4EBA697C                 jsr     ($697c,PC) ; ($22bde)
01C264: 6004                     bra     $1c26a
01C266: 4EBA68CA                 jsr     ($68ca,PC) ; ($22b32)
01C26A: 6B7A                     bmi     $1c2e6
01C26C: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
01C272: 906A0006                 sub.w   ($6,A2), D0
01C276: 926A0008                 sub.w   ($8,A2), D1
01C27A: 4EB84EA8                 jsr     $4ea8.w
01C27E: 0C410600                 cmpi.w  #$600, D1
01C282: 6E62                     bgt     $1c2e6
01C284: 082D00073B48             btst    #$7, ($3b48,A5)
01C28A: 6610                     bne     $1c29c
01C28C: 357C000500E2             move.w  #$5, ($e2,A2)
01C292: 257C0001C29C00DE         move.l  #$1c29c, ($de,A2)
01C29A: 4E75                     rts
