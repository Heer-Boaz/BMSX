; Keeper: oorspronkelijke hoogtevoorspelling
; C: logic/recovered_keeper.c :: predict_height
; Contract: internal-helper; source SHA256: 5f453d5749ffecda61580e23a0ee2cdca3deea686589ab6f4990d65ec8899612
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004f84
; 
; Validation: build/pwrgoal/keeper/validation.json
;

; Code interval begins at 0x004f84
004F84: 4840                     swap    D0
004F86: 4240                     clr.w   D0
004F88: 4840                     swap    D0
004F8A: 222D3B74                 move.l  ($3b74,A5), D1
004F8E: 4C001801                 muls.l  D0, D1; (2+)
004F92: C0C0                     mulu.w  D0, D0
004F94: 2F00                     move.l  D0, -(A7)
004F96: 203CFFFF2000             move.l  #$ffff2000, D0
004F9C: 082D00053B48             btst    #$5, ($3b48,A5)
004FA2: 6606                     bne     $4faa
004FA4: 203CFFFF2000             move.l  #$ffff2000, D0
004FAA: 4C1F0800                 muls.l  (A7)+, D0; (2+)
004FAE: D081                     add.l   D1, D0
004FB0: 4840                     swap    D0
004FB2: D06D3B52                 add.w   ($3b52,A5), D0
004FB6: 4E75                     rts
