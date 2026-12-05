00367C: 4242           clr.w   D2
00367E: 1419           move.b  (A1)+, D2
003680: 4243           clr.w   D3
003682: 1619           move.b  (A1)+, D3
003684: 7000           moveq   #$0, D0
003686: 3006           move.w  D6, D0
003688: 4846           swap    D6
00368A: E588           lsl.l   #2, D0
00368C: 4840           swap    D0
00368E: 4EFB 0521 0004 jmp     ([$4,PC,D0.w*4])
