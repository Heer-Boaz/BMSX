; Aftrapposes, geluid52 en balrelease
; C: logic/recovered_match.c :: powergoal_match_kickoff_tick
; Contract: coroutine; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x010748
; 39 draw-updates en een veertigste resetgrens. Camera/spritequeue worden als oorspronkelijke render-events doorgegeven.
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x010748
010748: 4879000168D6             pea     $168d6.l
01074E: 4EB80B7E                 jsr     $b7e.w
010752: 584F                     addq.w  #4, A7
010754: 227201620066004C         movea.l ([$66,A2],$4c), A1
01075C: 4CAA000C0006             movem.w ($6,A2), D2-D3
010762: 4EB85070                 jsr     $5070.w
010766: 4CA800030006             movem.w ($6,A0), D0-D1
01076C: 906A0006                 sub.w   ($6,A2), D0
010770: 926A0008                 sub.w   ($8,A2), D1
010774: 4EB84EA8                 jsr     $4ea8.w
010778: 48AD00030788             movem.w D0-D1, ($788,A5)
01077E: 3B7C0020078C             move.w  #$20, ($78c,A5)
010784: 41FAFFA4                 lea     (-$5c,PC) ; ($1072a), A0
010788: 72FF                     moveq   #-$1, D1
01078A: 4A00                     tst.b   D0
01078C: 6A04                     bpl     $10792
01078E: 5C48                     addq.w  #6, A0
010790: 4441                     neg.w   D1
010792: 2B480782                 move.l  A0, ($782,A5)
010796: D26D3B50                 add.w   ($3b50,A5), D1
01079A: 35410008                 move.w  D1, ($8,A2)
01079E: 47FAFF96                 lea     (-$6a,PC) ; ($10736), A3
0107A2: 3E1B                     move.w  (A3)+, D7
0107A4: 5347                     subq.w  #1, D7
0107A6: 6E3E                     bgt     $107e6
0107A8: 544B                     addq.w  #2, A3
0107AA: 3E1B                     move.w  (A3)+, D7
0107AC: 6770                     beq     $1081e
0107AE: 6A36                     bpl     $107e6
0107B0: 4887                     ext.w   D7
0107B2: 08920007                 bclr    #$7, (A2)
0107B6: 426A003E                 clr.w   ($3e,A2)
0107BA: 426D015D                 clr.w   ($15d,A5)
0107BE: 426D0090                 clr.w   ($90,A5)
0107C2: 42AD012A                 clr.l   ($12a,A5)
0107C6: 08ED0007013E             bset    #$7, ($13e,A5)
0107CC: 08D20005                 bset    #$5, (A2)
0107D0: 4CAD00070788             movem.w ($788,A5), D0-D2
0107D6: 3F3C0052                 move.w  #$52, -(A7)
0107DA: 4EB81886                 jsr     $1886.w
0107DE: 548F                     addq.l  #2, A7
0107E0: 4EB90002B01E             jsr     $2b01e.l
0107E6: 4CAA000C0006             movem.w ($6,A2), D2-D3
0107EC: 4EB84580                 jsr     $4580.w
0107F0: 48AA000C004C             movem.w D2-D3, ($4c,A2)
0107F6: 25400054                 move.l  D0, ($54,A2)
0107FA: 4EB84730                 jsr     $4730.w
0107FE: 2007                     move.l  D7, D0
010800: 302DFC48                 move.w  (-$3b8,A5), D0
010804: 303503250782             move.w  ([$782,A5],D0.w*2), D0
01080A: 4E71                     nop
01080C: D053                     add.w   (A3), D0
01080E: 4EB831A0                 jsr     $31a0.w
010812: 3F3C0001                 move.w  #$1, -(A7)
010816: 4EB80974                 jsr     $974.w
01081A: 544F                     addq.w  #2, A7
01081C: 6086                     bra     $107a4
01081E: 4EF900014BA8             jmp     $14ba8.l
