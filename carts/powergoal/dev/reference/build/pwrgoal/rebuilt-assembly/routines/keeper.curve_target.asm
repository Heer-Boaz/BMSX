; Keeper: stapsgewijze voorspelling met curve
; C: logic/recovered_keeper.c :: curve_target
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02313a
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02313a
02313A: 4CAD00303B4E             movem.w ($3b4e,A5), D4-D5
023140: 0C6E003C001E             cmpi.w  #$3c, ($1e,A6)
023146: 6F06                     ble     $2314e
023148: 3D7C003C001E             move.w  #$3c, ($1e,A6)
02314E: 362D3B68                 move.w  ($3b68,A5), D3
023152: 342E001E                 move.w  ($1e,A6), D2
023156: 7C00                     moveq   #$0, D6
023158: 7000                     moveq   #$0, D0
02315A: 1003                     move.b  D3, D0
02315C: 4EB90000201A             jsr     $201a.l
023162: 48C0                     ext.l   D0
023164: 068000000001             addi.l  #$1, D0
02316A: D080                     add.l   D0, D0
02316C: E480                     asr.l   #2, D0
02316E: C1ED3B6A                 muls.w  ($3b6a,A5), D0
023172: D080                     add.l   D0, D0
023174: D080                     add.l   D0, D0
023176: 4840                     swap    D0
023178: D840                     add.w   D0, D4
02317A: 48C1                     ext.l   D1
02317C: 068100000001             addi.l  #$1, D1
023182: D281                     add.l   D1, D1
023184: E481                     asr.l   #2, D1
023186: C3ED3B6A                 muls.w  ($3b6a,A5), D1
02318A: D281                     add.l   D1, D1
02318C: D281                     add.l   D1, D1
02318E: 4841                     swap    D1
023190: DA41                     add.w   D1, D5
023192: 5246                     addq.w  #1, D6
023194: 02460003                 andi.w  #$3, D6
023198: 4A46                     tst.w   D6
02319A: 660C                     bne     $231a8
02319C: 4A2D3BCA                 tst.b   ($3bca,A5)
0231A0: 6A04                     bpl     $231a6
0231A2: 5303                     subq.b  #1, D3
0231A4: 6002                     bra     $231a8
0231A6: 5203                     addq.b  #1, D3
0231A8: 51CAFFAE                 dbra    D2, $23158
0231AC: 48AE00300016             movem.w D4-D5, ($16,A6)
0231B2: 4CAE00030016             movem.w ($16,A6), D0-D1
0231B8: 906A0006                 sub.w   ($6,A2), D0
0231BC: 926A0008                 sub.w   ($8,A2), D1
0231C0: 4EB84EA8                 jsr     $4ea8.w
0231C4: 3540005E                 move.w  D0, ($5e,A2)
0231C8: 3D41001C                 move.w  D1, ($1c,A6)
0231CC: 4E75                     rts
