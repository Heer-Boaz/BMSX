; Fade met oorspronkelijke queue-retry en timing
; C: logic/recovered_presentation.c :: powergoal_fade_tick
; Contract: coroutine; source SHA256: a7020bf89131c78f05161b153fd6f15f551937bea7bca09aabe24bcf03c83e1e
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x003ae4
; 
; Validation: build/pwrgoal/presentation/original-instruction-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x003ae4
003AE4: 7603                     moveq   #$3, D3
003AE6: E95A                     rol.w   #4, D2
003AE8: 0717                     btst    D3, (A7)
003AEA: 6726                     beq     $3b12
003AEC: 1002                     move.b  D2, D0
003AEE: 0200000F                 andi.b  #$f, D0
003AF2: 4A17                     tst.b   (A7)
003AF4: 6B06                     bmi     $3afc
003AF6: 5300                     subq.b  #1, D0
003AF8: 6518                     bcs     $3b12
003AFA: 6008                     bra     $3b04
003AFC: 5200                     addq.b  #1, D0
003AFE: 0C000010                 cmpi.b  #$10, D0
003B02: 640E                     bcc     $3b12
003B04: 0200000F                 andi.b  #$f, D0
003B08: 020200F0                 andi.b  #$f0, D2
003B0C: 8400                     or.b    D0, D2
003B0E: 08C3001F                 bset    #$1f, D3
003B12: 51CBFFD2                 dbra    D3, $3ae6
003B16: 4A83                     tst.l   D3
003B18: 6752                     beq     $3b6c
003B1A: D86F0002                 add.w   ($2,A7), D4
003B1E: 3002                     move.w  D2, D0
003B20: 323C00DF                 move.w  #$df, D1
003B24: 224A                     movea.l A2, A1
003B26: 4EB835EA                 jsr     $35ea.w
003B2A: 6710                     beq     $3b3c
003B2C: 04440010                 subi.w  #$10, D4
003B30: 3F3C0001                 move.w  #$1, -(A7)
003B34: 4EB80974                 jsr     $974.w
003B38: 544F                     addq.w  #2, A7
003B3A: 60EA                     bra     $3b26
003B3C: 532F0001                 subq.b  #1, ($1,A7)
003B40: 6E0C                     bgt     $3b4e
003B42: 3F3C0001                 move.w  #$1, -(A7)
003B46: 4EB80974                 jsr     $974.w
003B4A: 544F                     addq.w  #2, A7
003B4C: 601E                     bra     $3b6c
003B4E: 4A44                     tst.w   D4
003B50: 6A02                     bpl     $3b54
003B52: 7800                     moveq   #$0, D4
003B54: 3F3C0001                 move.w  #$1, -(A7)
003B58: 4EB80974                 jsr     $974.w
003B5C: 544F                     addq.w  #2, A7
003B5E: 04440010                 subi.w  #$10, D4
003B62: 6EF0                     bgt     $3b54
003B64: 4A2F0001                 tst.b   ($1,A7)
003B68: 6E00FF7A                 bgt     $3ae4
003B6C: 536DF546                 subq.w  #1, (-$aba,A5)
003B70: 4EF80B18                 jmp     $b18.w
