; Oorspronkelijke sprongafweerselectie volgens balhoek, team en seed
; C: logic/recovered_keeper.c :: jump_select
; Contract: factored-helper; source SHA256: b9b299f47393b81cebb027d62a198fb2f8cb8850df856cbfa2a0b32834f878aa
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x021514
; Private synchrone helper voor21514. A2=actor, A6=context, A5=410000; de helper leest de actuele balhoekbyte413b69, seedbyte408115 en LOD40fc48. Team0 test unsigned (angle+32) modulo256<64; team1 test signed (angle-32) modulo256>=64. Alleen als deze hoekbranch en seed&7==0 gelden, schrijft hij context32=1 en21f8c/21fac; anders context32=0 en21f74/21f80. Alleen actor+e6 en context+32 worden aangepast; de caller reset daarna zijn animatietellers. D-registerclobbers zijn geen behouden callerinvoer. Alle12.288 team/hoek/seedlaag3/LOD-mappings staan expliciet in selector_21514 van het rapport.
; Validation: build/pwrgoal/keeper-jump/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x021514
021514: 422E0032                 clr.b   ($32,A6)
021518: 102D3B69                 move.b  ($3b69,A5), D0
02151C: 08120000                 btst    #$0, (A2)
021520: 666A                     bne     $2158c
021522: 06000020                 addi.b  #$20, D0
021526: 0C000040                 cmpi.b  #$40, D0
02152A: 6434                     bcc     $21560
02152C: 4A6DFC48                 tst.w   (-$3b8,A5)
021530: 660A                     bne     $2153c
021532: 257C00021F8C00E6         move.l  #$21f8c, ($e6,A2)
02153A: 601A                     bra     $21556
02153C: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021542: 660A                     bne     $2154e
021544: 257C00021FAC00E6         move.l  #$21fac, ($e6,A2)
02154C: 6008                     bra     $21556
02154E: 257C00021FAC00E6         move.l  #$21fac, ($e6,A2)
021556: 062E00010032             addi.b  #$1, ($32,A6)
02155C: 60000096                 bra     $215f4
021560: 4A6DFC48                 tst.w   (-$3b8,A5)
021564: 660A                     bne     $21570
021566: 257C00021F7400E6         move.l  #$21f74, ($e6,A2)
02156E: 601A                     bra     $2158a
021570: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021576: 660A                     bne     $21582
021578: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
021580: 6008                     bra     $2158a
021582: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
02158A: 4E75                     rts
02158C: 04000020                 subi.b  #$20, D0
021590: 0C000040                 cmpi.b  #$40, D0
021594: 6D32                     blt     $215c8
021596: 4A6DFC48                 tst.w   (-$3b8,A5)
02159A: 660A                     bne     $215a6
02159C: 257C00021F8C00E6         move.l  #$21f8c, ($e6,A2)
0215A4: 601A                     bra     $215c0
0215A6: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0215AC: 660A                     bne     $215b8
0215AE: 257C00021FAC00E6         move.l  #$21fac, ($e6,A2)
0215B6: 6008                     bra     $215c0
0215B8: 257C00021FAC00E6         move.l  #$21fac, ($e6,A2)
0215C0: 062E00010032             addi.b  #$1, ($32,A6)
0215C6: 602C                     bra     $215f4
0215C8: 4A6DFC48                 tst.w   (-$3b8,A5)
0215CC: 660A                     bne     $215d8
0215CE: 257C00021F7400E6         move.l  #$21f74, ($e6,A2)
0215D6: 601A                     bra     $215f2
0215D8: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
0215DE: 660A                     bne     $215ea
0215E0: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
0215E8: 6008                     bra     $215f2
0215EA: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
0215F2: 4E75                     rts
0215F4: 102D8115                 move.b  (-$7eeb,A5), D0
0215F8: 02000007                 andi.b  #$7, D0
0215FC: 672E                     beq     $2162c
0215FE: 4A6DFC48                 tst.w   (-$3b8,A5)
021602: 660A                     bne     $2160e
021604: 257C00021F7400E6         move.l  #$21f74, ($e6,A2)
02160C: 601A                     bra     $21628
02160E: 0C6D0001FC48             cmpi.w  #$1, (-$3b8,A5)
021614: 660A                     bne     $21620
021616: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
02161E: 6008                     bra     $21628
021620: 257C00021F8000E6         move.l  #$21f80, ($e6,A2)
021628: 422E0032                 clr.b   ($32,A6)
02162C: 4E75                     rts

; ROM DATA 0x021f74..0x021f80 exclusive: Gewone sprongafweer, LOD0: twee frame/duration-paren plus sentinel
; SHA256 e72c7e57d7cb36f6caf3d0774e0b782a360557f93a4b44759bddf43f980314a6
021F74: 001B1CEF00051CE7FFFFFFFF         dc.w $001B, $1CEF, $0005, $1CE7, $FFFF, $FFFF

; ROM DATA 0x021f80..0x021f8c exclusive: Gewone sprongafweer, andere LOD: twee frame/duration-paren plus sentinel
; SHA256 e5fe8f7de3ab6ff1580b0d392134b1f5d8aea82ed09319a1dd3270f61a16c481
021F80: 001B1FFE00051FF6FFFFFFFF         dc.w $001B, $1FFE, $0005, $1FF6, $FFFF, $FFFF

; ROM DATA 0x021f8c..0x021fac exclusive: Gerichte sprongafweer, LOD0: zeven frame/duration-paren plus sentinel
; SHA256 8e04145d48d5f5d4bff15cafe64dc669727f5201d7c46a99a9f28c56f9c005d6
021F8C: 00011CB700011CBF00051CC7000A1CCF dc.w $0001, $1CB7, $0001, $1CBF, $0005, $1CC7, $000A, $1CCF
021F9C: 00031CC700021CBF00021CB7FFFFFFFF dc.w $0003, $1CC7, $0002, $1CBF, $0002, $1CB7, $FFFF, $FFFF

; ROM DATA 0x021fac..0x021fcc exclusive: Gerichte sprongafweer, andere LOD: zeven frame/duration-paren plus sentinel
; SHA256 df50908f1ee0a69f10dace4cdfb8ef43c2b3fb64df4b269576f245ccbb921170
021FAC: 00011FC300011FCB00051FD3000A1FDB dc.w $0001, $1FC3, $0001, $1FCB, $0005, $1FD3, $000A, $1FDB
021FBC: 00031FD300021FCB00021FC3FFFFFFFF dc.w $0003, $1FD3, $0002, $1FCB, $0002, $1FC3, $FFFF, $FFFF
