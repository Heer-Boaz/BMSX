; Gecomprimeerd tilemaprecord uitpakken
; C: logic/recovered_announcement.c :: powergoal_announcement_draw_record
; Contract: reconstructed; source SHA256: c250ab24f01790499ed01470f51d858df244c0308d6a759e3260fc7c6ed7d5f1
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x003664
; 
; Validation: build/pwrgoal/announcement/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x003664
003664: 48E73E38                 movem.l D2-D6/A2-A4, -(A7)
003668: 45D0                     lea     (A0), A2
00366A: 3C00                     move.w  D0, D6
00366C: 600E                     bra     $367c

; Code interval begins at 0x00367c
00367C: 4242                     clr.w   D2
00367E: 1419                     move.b  (A1)+, D2
003680: 4243                     clr.w   D3
003682: 1619                     move.b  (A1)+, D3
003684: 7000                     moveq   #$0, D0
003686: 3006                     move.w  D6, D0
003688: 4846                     swap    D6
00368A: E588                     lsl.l   #2, D0
00368C: 4840                     swap    D0
00368E: 4EFB05210004             jmp     ([$4,PC,D0.w*4])
