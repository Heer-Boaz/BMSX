; Werkelijke state6-caller schrijft verzoek en keert terug
; C: logic/recovered_keeper.c :: powergoal_keeper_continue
; Contract: partial; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01c29c
; Limited caller scope of existing keeper module. Opposite-team owner and original human/distance guard produce e2=6,de=1c2e6; RTS1c2e4 returns to1bed0. Natural capture retains full128KiB before/after exactly. This is a state request, not a direct call of1daac in the same interval.
; Validation: build/pwrgoal/keeper-state6/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01c29c
01C29C: 206D1B8A                 movea.l ($1b8a,A5), A0
01C2A0: E9D001C1                 bfextu  (A0) {7:1}, D0; (2+)
01C2A4: E9D211C1                 bfextu  (A2) {7:1}, D1; (2+)
01C2A8: 9240                     sub.w   D0, D1
01C2AA: 673A                     beq     $1c2e6
01C2AC: 0C6D00010122             cmpi.w  #$1, ($122,A5)
01C2B2: 6622                     bne     $1c2d6
01C2B4: 4EBA37E2                 jsr     ($37e2,PC) ; ($1fa98)
01C2B8: 6A1C                     bpl     $1c2d6
01C2BA: 206D1B8A                 movea.l ($1b8a,A5), A0
01C2BE: 4CA800030006             movem.w ($6,A0), D0-D1
01C2C4: 906A0006                 sub.w   ($6,A2), D0
01C2C8: 926A0008                 sub.w   ($8,A2), D1
01C2CC: 4EB84EA8                 jsr     $4ea8.w
01C2D0: 0C410180                 cmpi.w  #$180, D1
01C2D4: 6E10                     bgt     $1c2e6
01C2D6: 357C000600E2             move.w  #$6, ($e2,A2)
01C2DC: 257C0001C2E600DE         move.l  #$1c2e6, ($de,A2)
01C2E4: 4E75                     rts
