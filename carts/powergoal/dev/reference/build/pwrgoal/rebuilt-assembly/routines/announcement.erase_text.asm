; Uitgaande tekstkolommen wissen
; C: logic/recovered_announcement.c :: erase_text
; Contract: internal-helper; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0085ec
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0085ec
0085EC: 41D2                     lea     (A2), A0
0085EE: 303C007C                 move.w  #$7c, D0
0085F2: 322E0030                 move.w  ($30,A6), D1
0085F6: 4290                     clr.l   (A0)
0085F8: 42A0                     clr.l   -(A0)
0085FA: 90C0                     suba.w  D0, A0
0085FC: 4290                     clr.l   (A0)
0085FE: 42A0                     clr.l   -(A0)
008600: 90C0                     suba.w  D0, A0
008602: 4290                     clr.l   (A0)
008604: 42A0                     clr.l   -(A0)
008606: 90C0                     suba.w  D0, A0
008608: 51C9FFEC                 dbra    D1, $85f6
00860C: 4A2E0032                 tst.b   ($32,A6)
008610: 6B04                     bmi     $8616
008612: 514A                     subq.w  #8, A2
008614: 6002                     bra     $8618
008616: 504A                     addq.w  #8, A2
008618: 4E75                     rts
