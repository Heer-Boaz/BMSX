; Baltaak: fysica, relaties, contacten, veld en doelrelaties
; C: preview/team_host.inc :: team_ball_step
; Contract: host-adapter; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02a410
; Oorspronkelijke aanroepvolgorde: fysica;2b924-actorrelaties; bij match0 fieldercontact2aa74 en eventueel object2ac0e; veld2b2aa; doelrelatiestaart2a72c. Effect/sprite-allocatie en de algemene scheduler zijn niet vervangen door geschat spelgedrag. M11 starts the state4 match task in the same update1938 as the genuine out-of-play event. The original corner rule then returns to play on release2234; the actor completes follow-through and resets2270. Other rule branches remain original external continuations. M13 resumes the already scored ca22/cc30 controller in the same post-ball update; it does not repeat c9ca or convert the goal into an external stop.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02a410
02A410: 526A003C                 addq.w  #1, ($3c,A2)
02A414: 0C6A4000003C             cmpi.w  #$4000, ($3c,A2)
02A41A: 6506                     bcs     $2a422
02A41C: 357C4000003C             move.w  #$4000, ($3c,A2)
02A422: 4A6A003E                 tst.w   ($3e,A2)
02A426: 6B04                     bmi     $2a42c
02A428: 536A003E                 subq.w  #1, ($3e,A2)
02A42C: 4A12                     tst.b   (A2)
02A42E: 6B0E                     bmi     $2a43e
02A430: 08120005                 btst    #$5, (A2)
02A434: 6618                     bne     $2a44e
02A436: 08120004                 btst    #$4, (A2)
02A43A: 662A                     bne     $2a466
02A43C: 6034                     bra     $2a472
02A43E: 08120003                 btst    #$3, (A2)
02A442: 660000A8                 bne     $2a4ec
02A446: 4EB90002AE20             jsr     $2ae20.l
02A44C: 6024                     bra     $2a472
02A44E: 4A6D1B88                 tst.w   ($1b88,A5)
02A452: 6B0C                     bmi     $2a460
02A454: 536D1B88                 subq.w  #1, ($1b88,A5)
02A458: 6A18                     bpl     $2a472
02A45A: 426D1B88                 clr.w   ($1b88,A5)
02A45E: 6012                     bra     $2a472
02A460: 08920005                 bclr    #$5, (A2)
02A464: 600C                     bra     $2a472
02A466: 0C6A00200022             cmpi.w  #$20, ($22,A2)
02A46C: 6404                     bcc     $2a472
02A46E: 08920004                 bclr    #$4, (A2)
02A472: 4EB90002ACE4             jsr     $2ace4.l

; Code interval begins at 0x02a4ec
02A4EC: 4EB90002B924             jsr     $2b924.l
02A4F2: 4A6D0090                 tst.w   ($90,A5)
02A4F6: 660E                     bne     $2a506
02A4F8: 4EB90002AA74             jsr     $2aa74.l
02A4FE: 6606                     bne     $2a506
02A500: 4EB90002AC0E             jsr     $2ac0e.l
02A506: 4A6DFC4A                 tst.w   (-$3b6,A5)
02A50A: 6606                     bne     $2a512
02A50C: 4EB90002B2AA             jsr     $2b2aa.l

; Code interval begins at 0x02a72c
02A72C: 302D0090                 move.w  ($90,A5), D0
02A730: 6712                     beq     $2a744
02A732: 0C400003                 cmpi.w  #$3, D0
02A736: 6732                     beq     $2a76a
02A738: 0C400004                 cmpi.w  #$4, D0
02A73C: 6734                     beq     $2a772
02A73E: 0C400005                 cmpi.w  #$5, D0
02A742: 672E                     beq     $2a772
02A744: 4A6D1B88                 tst.w   ($1b88,A5)
02A748: 6A0C                     bpl     $2a756
02A74A: 4A52                     tst.w   (A2)
02A74C: 6B10                     bmi     $2a75e
02A74E: 4CAA00300006             movem.w ($6,A2), D4-D5
02A754: 6022                     bra     $2a778
02A756: 4CAD00301B84             movem.w ($1b84,A5), D4-D5
02A75C: 601A                     bra     $2a778
02A75E: 206D1B8A                 movea.l ($1b8a,A5), A0
02A762: 4CA800300006             movem.w ($6,A0), D4-D5
02A768: 600E                     bra     $2a778
02A76A: 4CAD0030014C             movem.w ($14c,A5), D4-D5
02A770: 6006                     bra     $2a778
02A772: 4CAD003006E6             movem.w ($6e6,A5), D4-D5
02A778: 303CE400                 move.w  #$e400, D0
02A77C: 323C1000                 move.w  #$1000, D1
02A780: 9044                     sub.w   D4, D0
02A782: 9245                     sub.w   D5, D1
02A784: 4EB90002BC1C             jsr     $2bc1c.l
02A78A: 48AA00030084             movem.w D0-D1, ($84,A2)
02A790: 303C1C00                 move.w  #$1c00, D0
02A794: 323C1000                 move.w  #$1000, D1
02A798: 9044                     sub.w   D4, D0
02A79A: 9245                     sub.w   D5, D1
02A79C: 4EB90002BC1C             jsr     $2bc1c.l
02A7A2: 48AA00030088             movem.w D0-D1, ($88,A2)
