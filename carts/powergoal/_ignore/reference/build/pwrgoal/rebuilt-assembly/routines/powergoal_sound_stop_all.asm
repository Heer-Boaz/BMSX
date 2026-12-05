; Gevolgde sequences en noten stoppen
; C: logic/recovered_sound_commands.c :: powergoal_sound_stop_all
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x001b18
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001b18
001B18: 48E7F8F0                 movem.l D0-D4/A0-A3, -(A7)
001B1C: 43F900C00000             lea     $c00000.l, A1
001B22: 32290480                 move.w  ($480,A1), D1
001B26: E249                     lsr.w   #1, D1
001B28: 7600                     moveq   #$0, D3
001B2A: 7000                     moveq   #$0, D0
001B2C: 747F                     moveq   #$7f, D2
001B2E: 45EDE7D0                 lea     (-$1830,A5), A2
001B32: 18323000                 move.b  (A2,D3.w), D4
001B36: 6724                     beq     $1b5c
001B38: 42323000                 clr.b   (A2,D3.w)
001B3C: 45EDE850                 lea     (-$17b0,A5), A2
001B40: 34FC0486                 move.w  #$486, (A2)+
001B44: 14C4                     move.b  D4, (A2)+
001B46: 14FC0000                 move.b  #$0, (A2)+
001B4A: 6100FC8C                 bsr     $17d8
001B4E: 45EDE850                 lea     (-$17b0,A5), A2
001B52: 34FC0382                 move.w  #$382, (A2)+
001B56: 14C4                     move.b  D4, (A2)+
001B58: 6100FC7E                 bsr     $17d8
001B5C: 5243                     addq.w  #1, D3
001B5E: 51CAFFCE                 dbra    D2, $1b2e
001B62: 343C0001                 move.w  #$1, D2
001B66: 383C0002                 move.w  #$2, D4
001B6A: 6040                     bra     $1bac
001B6C: 7601                     moveq   #$1, D3
001B6E: 3002                     move.w  D2, D0
001B70: 04400001                 subi.w  #$1, D0
001B74: E740                     asl.w   #3, D0
001B76: D003                     add.b   D3, D0
001B78: 47F503207C0E             lea     ($7c0e,A5,D0.w*2), A3
001B7E: 4A53                     tst.w   (A3)
001B80: 6720                     beq     $1ba2
001B82: 45F501207BFF             lea     ($7bff,A5,D0.w), A2
001B88: 1012                     move.b  (A2), D0
001B8A: 6716                     beq     $1ba2
001B8C: 4253                     clr.w   (A3)
001B8E: 4212                     clr.b   (A2)
001B90: 45EDE850                 lea     (-$17b0,A5), A2
001B94: 34FC058F                 move.w  #$58f, (A2)+
001B98: 14C2                     move.b  D2, (A2)+
001B9A: 14C3                     move.b  D3, (A2)+
001B9C: 14C0                     move.b  D0, (A2)+
001B9E: 6100FC38                 bsr     $17d8
001BA2: 5243                     addq.w  #1, D3
001BA4: 0C430008                 cmpi.w  #$8, D3
001BA8: 63C4                     bls     $1b6e
001BAA: 5242                     addq.w  #1, D2
001BAC: 51CCFFBE                 dbra    D4, $1b6c
001BB0: D241                     add.w   D1, D1
001BB2: 33410480                 move.w  D1, ($480,A1)
001BB6: 4CDF0F1F                 movem.l (A7)+, D0-D4/A0-A3
001BBA: 4E75                     rts
