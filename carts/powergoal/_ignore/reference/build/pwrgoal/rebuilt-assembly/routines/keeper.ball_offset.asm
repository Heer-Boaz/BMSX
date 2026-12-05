; Keeper: handpositie en asymmetrische X-grens
; C: logic/recovered_keeper.c :: ball_offset
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fcda
; De caller kiest A0; dit C-contract gebruikt de vastgestelde tabel1e72c.
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fcda
01FCDA: 3B6A00063B4E             move.w  ($6,A2), ($3b4e,A5)
01FCE0: 3B6A00083B50             move.w  ($8,A2), ($3b50,A5)
01FCE6: 322A00EC                 move.w  ($ec,A2), D1
01FCEA: 02410007                 andi.w  #$7, D1
01FCEE: 30301400                 move.w  (A0,D1.w*4), D0
01FCF2: 32301402                 move.w  ($2,A0,D1.w*4), D1
01FCF6: D16D3B4E                 add.w   D0, ($3b4e,A5)
01FCFA: D36D3B50                 add.w   D1, ($3b50,A5)
01FCFE: 302D3B4E                 move.w  ($3b4e,A5), D0
01FD02: 3200                     move.w  D0, D1
01FD04: 6A02                     bpl     $1fd08
01FD06: 4441                     neg.w   D1
01FD08: 0C411C00                 cmpi.w  #$1c00, D1
01FD0C: 6304                     bls     $1fd12
01FD0E: 323C1C00                 move.w  #$1c00, D1
01FD12: 4A40                     tst.w   D0
01FD14: 6A06                     bpl     $1fd1c
01FD16: 4441                     neg.w   D1
01FD18: 3B413B4E                 move.w  D1, ($3b4e,A5)
01FD1C: 4E75                     rts

; ROM DATA 0x01e72c..0x01e74c exclusive: Acht originele X/Y-offsetparen
; SHA256 daa95e47adb384c4270b77a7641440d62d3883c11cd46cf6287292f706d69f1b
01E72C: 004000000040004000000040FFC00040 dc.w $0040, $0000, $0040, $0040, $0000, $0040, $FFC0, $0040
01E73C: FFC00000FFC0FFC00000FFC00040FFC0 dc.w $FFC0, $0000, $FFC0, $FFC0, $0000, $FFC0, $0040, $FFC0
