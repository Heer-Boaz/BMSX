; Keeper: richten, begrenzen en releaseknoppen
; C: logic/recovered_keeper.c :: held_control
; Contract: internal-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x01fa78, 0x01fc26, 0x01fc80, 0x01fd1e
; C combineert vier originele helpers en de bijbehorende callerwrite naar41077a.
; Validation: build/pwrgoal/keeper/release-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x01fa78
01FA78: B02A005F                 cmp.b   ($5f,A2), D0
01FA7C: 6718                     beq     $1fa96
01FA7E: 7200                     moveq   #$0, D1
01FA80: 122A005F                 move.b  ($5f,A2), D1
01FA84: 9200                     sub.b   D0, D1
01FA86: 6A08                     bpl     $1fa90
01FA88: 062A0001005F             addi.b  #$1, ($5f,A2)
01FA8E: 6006                     bra     $1fa96
01FA90: 042A0001005F             subi.b  #$1, ($5f,A2)
01FA96: 4E75                     rts

; Code interval begins at 0x01fc26
01FC26: 08120000                 btst    #$0, (A2)
01FC2A: 672A                     beq     $1fc56
01FC2C: 4A2A005F                 tst.b   ($5f,A2)
01FC30: 6B12                     bmi     $1fc44
01FC32: 0C2A0040005F             cmpi.b  #$40, ($5f,A2)
01FC38: 6F08                     ble     $1fc42
01FC3A: 157C0040005F             move.b  #$40, ($5f,A2)
01FC40: 4E75                     rts
01FC42: 4E75                     rts
01FC44: 0C2A00C0005F             cmpi.b  #-$40, ($5f,A2)
01FC4A: 6C08                     bge     $1fc54
01FC4C: 157C00C0005F             move.b  #$c0, ($5f,A2)
01FC52: 4E75                     rts
01FC54: 4E75                     rts
01FC56: 4A2A005F                 tst.b   ($5f,A2)
01FC5A: 6B12                     bmi     $1fc6e
01FC5C: 0C2A0040005F             cmpi.b  #$40, ($5f,A2)
01FC62: 6C08                     bge     $1fc6c
01FC64: 157C0040005F             move.b  #$40, ($5f,A2)
01FC6A: 4E75                     rts
01FC6C: 4E75                     rts
01FC6E: 0C2A00C0005F             cmpi.b  #-$40, ($5f,A2)
01FC74: 6F08                     ble     $1fc7e
01FC76: 157C00C0005F             move.b  #$c0, ($5f,A2)
01FC7C: 4E75                     rts
01FC7E: 4E75                     rts
01FC80: 082A00000028             btst    #$0, ($28,A2)
01FC86: 6612                     bne     $1fc9a
01FC88: 08120000                 btst    #$0, (A2)
01FC8C: 6706                     beq     $1fc94
01FC8E: 303C0010                 move.w  #$10, D0
01FC92: 6004                     bra     $1fc98
01FC94: 303C0070                 move.w  #$70, D0
01FC98: 603A                     bra     $1fcd4
01FC9A: 082A00010028             btst    #$1, ($28,A2)
01FCA0: 6612                     bne     $1fcb4
01FCA2: 08120000                 btst    #$0, (A2)
01FCA6: 6706                     beq     $1fcae
01FCA8: 303C00F0                 move.w  #$f0, D0
01FCAC: 6004                     bra     $1fcb2
01FCAE: 303C0090                 move.w  #$90, D0
01FCB2: 6020                     bra     $1fcd4
01FCB4: 082A00020028             btst    #$2, ($28,A2)
01FCBA: 6606                     bne     $1fcc2
01FCBC: 303C0000                 move.w  #$0, D0
01FCC0: 6012                     bra     $1fcd4
01FCC2: 082A00030028             btst    #$3, ($28,A2)
01FCC8: 6606                     bne     $1fcd0
01FCCA: 303C0080                 move.w  #$80, D0
01FCCE: 6004                     bra     $1fcd4
01FCD0: 302A005E                 move.w  ($5e,A2), D0
01FCD4: 4EBAFDA2                 jsr     (-$25e,PC) ; ($1fa78)
01FCD8: 4E75                     rts

; Code interval begins at 0x01fd1e
01FD1E: 082A00040028             btst    #$4, ($28,A2)
01FD24: 670C                     beq     $1fd32
01FD26: 082A00050028             btst    #$5, ($28,A2)
01FD2C: 6700000C                 beq     $1fd3a
01FD30: 4E75                     rts
01FD32: 1D7C00010034             move.b  #$1, ($34,A6)
01FD38: 4E75                     rts
01FD3A: 1D7C00020034             move.b  #$2, ($34,A6)
01FD40: 4E75                     rts
