; Keeper: discrete verlenging tot doellijn
; C: logic/recovered_keeper.c :: extend_goal
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x023406
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x023406
023406: 302D3B6C                 move.w  ($3b6c,A5), D0
02340A: 4A6D3B4E                 tst.w   ($3b4e,A5)
02340E: 6A02                     bpl     $23412
023410: 4440                     neg.w   D0
023412: 4A40                     tst.w   D0
023414: 6A02                     bpl     $23418
023416: 4E75                     rts
023418: 4A6D3B6C                 tst.w   ($3b6c,A5)
02341C: 6606                     bne     $23424
02341E: 7400                     moveq   #$0, D2
023420: 5342                     subq.w  #1, D2
023422: 4E75                     rts
023424: 4CAD00033B4E             movem.w ($3b4e,A5), D0-D1
02342A: 3400                     move.w  D0, D2
02342C: D46D3B6C                 add.w   ($3b6c,A5), D2
023430: 6A02                     bpl     $23434
023432: 4442                     neg.w   D2
023434: 0C421C00                 cmpi.w  #$1c00, D2
023438: 620A                     bhi     $23444
02343A: D06D3B6C                 add.w   ($3b6c,A5), D0
02343E: D26D3B70                 add.w   ($3b70,A5), D1
023442: 60E6                     bra     $2342a
023444: 7400                     moveq   #$0, D2
023446: 4E75                     rts
