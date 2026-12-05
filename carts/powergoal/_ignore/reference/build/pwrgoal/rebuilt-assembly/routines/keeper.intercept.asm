; Keeper: loodrecht snijpunt met balbaan
; C: logic/recovered_keeper.c :: intercept
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x004ef4
; 
; Validation: build/pwrgoal/keeper/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x004ef4
004EF4: 342D3B68                 move.w  ($3b68,A5), D2
004EF8: 3002                     move.w  D2, D0
004EFA: 4EB8200A                 jsr     $200a.w
004EFE: 6750                     beq     $4f50
004F00: C142                     exg     D0, D2
004F02: 4EB8200E                 jsr     $200e.w
004F06: 6772                     beq     $4f7a
004F08: 48C2                     ext.l   D2
004F0A: E18A                     lsl.l   #8, D2
004F0C: 85C0                     divs.w  D0, D2
004F0E: 6940                     bvs     $4f50
004F10: 6768                     beq     $4f7a
004F12: 48C2                     ext.l   D2
004F14: 4CAD00093B4E             movem.w ($3b4e,A5), D0/D3
004F1A: C1C2                     muls.w  D2, D0
004F1C: E18B                     lsl.l   #8, D3
004F1E: 9680                     sub.l   D0, D3
004F20: 4CAA00030006             movem.w ($6,A2), D0-D1
004F26: 4840                     swap    D0
004F28: 4240                     clr.w   D0
004F2A: 4C420800                 divs.l  D2, D0; (2+)
004F2E: E189                     lsl.l   #8, D1
004F30: D081                     add.l   D1, D0
004F32: 223CFFFF0000             move.l  #$ffff0000, D1
004F38: 83C2                     divs.w  D2, D1
004F3A: 9083                     sub.l   D3, D0
004F3C: 4441                     neg.w   D1
004F3E: D242                     add.w   D2, D1
004F40: 48C1                     ext.l   D1
004F42: 4C410800                 divs.l  D1, D0; (2+)
004F46: 3200                     move.w  D0, D1
004F48: C3C2                     muls.w  D2, D1
004F4A: D283                     add.l   D3, D1
004F4C: E081                     asr.l   #8, D1
004F4E: 6008                     bra     $4f58
004F50: 302A0006                 move.w  ($6,A2), D0
004F54: 322D3B50                 move.w  ($3b50,A5), D1
004F58: 48A7C000                 movem.w D0-D1, -(A7)
004F5C: 906D3B4E                 sub.w   ($3b4e,A5), D0
004F60: 926D3B50                 sub.w   ($3b50,A5), D1
004F64: 4EBAFE68                 jsr     (-$198,PC) ; ($4dce)
004F68: 902D3B69                 sub.b   ($3b69,A5), D0
004F6C: 06000010                 addi.b  #$10, D0
004F70: 04000021                 subi.b  #$21, D0
004F74: 4C9F0003                 movem.w (A7)+, D0-D1
004F78: 4E75                     rts
004F7A: 302D3B4E                 move.w  ($3b4e,A5), D0
004F7E: 322A0008                 move.w  ($8,A2), D1
004F82: 60D4                     bra     $4f58
