; Score en persoonlijke doelpunten bijwerken
; C: logic/recovered_field.c :: powergoal_begin_goal_award
; Contract: partial; source SHA256: 0c2264d6eb69f28b345f1f25a6ab423324a9de81a3883c196dca63d38fcf9b41
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x00c9ca, 0x00cc14
; 
; Validation: build/pwrgoal/field/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x00c9ca
00C9CA: 50ED015D                 st      ($15d,A5)
00C9CE: 426D06DE                 clr.w   ($6de,A5)
00C9D2: 426D06D4                 clr.w   ($6d4,A5)
00C9D6: 2B6D06E006E2             move.l  ($6e0,A5), ($6e2,A5)
00C9DC: 246D1B8A                 movea.l ($1b8a,A5), A2
00C9E0: 4EB90002B288             jsr     $2b288.l
00C9E6: 47ED2EC8                 lea     ($2ec8,A5), A3
00C9EA: 49ED23C8                 lea     ($23c8,A5), A4
00C9EE: 08120000                 btst    #$0, (A2)
00C9F2: 57ED1B9E                 seq     ($1b9e,A5)
00C9F6: 6702                     beq     $c9fa
00C9F8: C74C                     exg     A3, A4
00C9FA: 08120000                 btst    #$0, (A2)
00C9FE: 56C0                     sne     D0
00CA00: 122D3B4E                 move.b  ($3b4e,A5), D1
00CA04: B300                     eor.b   D1, D0
00CA06: 6A00020C                 bpl     $cc14
00CA0A: 206A0066                 movea.l ($66,A2), A0
00CA0E: 526A002C                 addq.w  #1, ($2c,A2)
00CA12: 52680002                 addq.w  #1, ($2,A0)
00CA16: 226A006A                 movea.l ($6a,A2), A1
00CA1A: 2009                     move.l  A1, D0
00CA1C: 6704                     beq     $ca22
00CA1E: 52690012                 addq.w  #1, ($12,A1)

; Code interval begins at 0x00cc14
00CC14: 08120000                 btst    #$0, (A2)
00CC18: 56ED1B9E                 sne     ($1b9e,A5)
00CC1C: 41ED39C8                 lea     ($39c8,A5), A0
00CC20: 43ED3A48                 lea     ($3a48,A5), A1
00CC24: 08120000                 btst    #$0, (A2)
00CC28: 6602                     bne     $cc2c
00CC2A: C149                     exg     A0, A1
00CC2C: 52680002                 addq.w  #1, ($2,A0)
