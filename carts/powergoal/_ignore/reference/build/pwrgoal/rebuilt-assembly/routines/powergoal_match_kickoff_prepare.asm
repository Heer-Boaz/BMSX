; Aftrapontvanger en geometrie voorbereiden
; C: logic/recovered_match.c :: powergoal_match_kickoff_prepare
; Contract: reconstructed; source SHA256: 2aedd8bd433889602df64d29d6e57cdbbd9456d11602c09dee7327cfdf12b3e6
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x010754
; 
; Validation: build/pwrgoal/match/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x010754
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
