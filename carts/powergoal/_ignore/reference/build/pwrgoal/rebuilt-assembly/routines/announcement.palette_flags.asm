; Paletgroepen markeren of vrijgeven
; C: logic/recovered_announcement.c :: palette_flags
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0038dc, 0x0038ea
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0038dc
0038DC: 41F50120F548             lea     (-$ab8,A5,D0.w), A0
0038E2: 50D8                     st      (A0)+
0038E4: 51C9FFFC                 dbra    D1, $38e2
0038E8: 4E75                     rts
0038EA: 41F50120F548             lea     (-$ab8,A5,D0.w), A0
0038F0: 51D8                     sf      (A0)+
0038F2: 51C9FFFC                 dbra    D1, $38f0
0038F6: 4E75                     rts
