; Perspectief per schermrij en oorspronkelijke horizonpoort
; C: logic/recovered_camera.c :: row_curve
; Contract: internal-helper; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0048f4
; Original unsignedlong divisions, word-row underflow and early horizon break. Writes624400+bank stream and returns final row/word.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0048f4
0048F4: 306DFC40                 movea.w (-$3c0,A5), A0
0048F8: 326DFC46                 movea.w (-$3ba,A5), A1
0048FC: 346D810A                 movea.w (-$7ef6,A5), A2
004900: C8C5                     mulu.w  D5, D4
004902: 48C7                     ext.l   D7
004904: DE47                     add.w   D7, D7
004906: 2647                     movea.l D7, A3
004908: CEC5                     mulu.w  D5, D7
00490A: 2004                     move.l  D4, D0
00490C: 322DFC2C                 move.w  (-$3d4,A5), D1
004910: 48C1                     ext.l   D1
004912: D881                     add.l   D1, D4
004914: 2207                     move.l  D7, D1
004916: DE8B                     add.l   A3, D7
004918: 2406                     move.l  D6, D2
00491A: 9481                     sub.l   D1, D2
00491C: 6728                     beq     $4946
00491E: 4840                     swap    D0
004920: 4240                     clr.w   D0
004922: 4C420000                 divu.l  D2, D0; (2+)
004926: 2200                     move.l  D0, D1
004928: D288                     add.l   A0, D1
00492A: 9289                     sub.l   A1, D1
00492C: 6C18                     bge     $4946
00492E: 9045                     sub.w   D5, D0
004930: 320A                     move.w  A2, D1
004932: B340                     eor.w   D1, D0
004934: 9041                     sub.w   D1, D0
004936: 024001FF                 andi.w  #$1ff, D0
00493A: 38C0                     move.w  D0, (A4)+
00493C: 5245                     addq.w  #1, D5
00493E: 51CBFFCA                 dbra    D3, $490a
004942: 5345                     subq.w  #1, D5
004944: 4E75                     rts
004946: 5345                     subq.w  #1, D5
004948: 9041                     sub.w   D1, D0
00494A: 9045                     sub.w   D5, D0
00494C: 064001F0                 addi.w  #$1f0, D0
004950: 9049                     sub.w   A1, D0
004952: 4E75                     rts
