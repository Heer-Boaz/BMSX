; Positieve nootcountdowns bijwerken
; C: logic/recovered_sound_commands.c :: powergoal_sound_tick
; Contract: reconstructed; source SHA256: 4fdbda85bf9a8dd56bc2fb2860ee4111e8db314641b87179542386d1d93358e9
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x001818
; Main-CPU commandlogica. Audio-CPU interpreter, synthesizer en uiteindelijke mix zijn afzonderlijke onderdelen.
; Validation: build/pwrgoal/sound-commands/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x001818
001818: 48E7F8E0                 movem.l D0-D4/A0-A2, -(A7)
00181C: 43F900C00000             lea     $c00000.l, A1
001822: 32290480                 move.w  ($480,A1), D1
001826: E249                     lsr.w   #1, D1
001828: 343C0001                 move.w  #$1, D2
00182C: 383C0002                 move.w  #$2, D4
001830: 6044                     bra     $1876
001832: 7601                     moveq   #$1, D3
001834: 3002                     move.w  D2, D0
001836: 04400001                 subi.w  #$1, D0
00183A: E740                     asl.w   #3, D0
00183C: D003                     add.b   D3, D0
00183E: 45F503207C0E             lea     ($7c0e,A5,D0.w*2), A2
001844: 4A52                     tst.w   (A2)
001846: 6724                     beq     $186c
001848: 6B22                     bmi     $186c
00184A: 5352                     subq.w  #1, (A2)
00184C: 661E                     bne     $186c
00184E: 45F501207BFF             lea     ($7bff,A5,D0.w), A2
001854: 1012                     move.b  (A2), D0
001856: 6714                     beq     $186c
001858: 4212                     clr.b   (A2)
00185A: 45EDE850                 lea     (-$17b0,A5), A2
00185E: 34FC058F                 move.w  #$58f, (A2)+
001862: 14C2                     move.b  D2, (A2)+
001864: 14C3                     move.b  D3, (A2)+
001866: 14C0                     move.b  D0, (A2)+
001868: 6100FF6E                 bsr     $17d8
00186C: 5243                     addq.w  #1, D3
00186E: 0C430008                 cmpi.w  #$8, D3
001872: 63C0                     bls     $1834
001874: 5242                     addq.w  #1, D2
001876: 51CCFFBA                 dbra    D4, $1832
00187A: D241                     add.w   D1, D1
00187C: 33410480                 move.w  D1, ($480,A1)
001880: 4CDF071F                 movem.l (A7)+, D0-D4/A0-A2
001884: 4E75                     rts
