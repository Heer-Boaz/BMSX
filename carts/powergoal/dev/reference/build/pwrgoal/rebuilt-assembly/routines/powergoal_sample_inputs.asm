; Inputpoorten en flankdetectie
; C: logic/recovered_input.c :: powergoal_sample_inputs
; Contract: reconstructed; source SHA256: 97e94f5652e0f5aed1378b107e6925a9aed050a7fd07d7fffc82d4665fa1a454
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0007ae
; De C-argumenten bevatten de vijf stabiele hardwarebytes. De lus die een stabiele hardwarelezing verkrijgt ligt buiten dit contract.
; Validation: build/pwrgoal/logic/recovered-input-validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0007a4
0007A4: 70FF                     moveq   #-$1, D0
0007A6: 2280                     move.l  D0, (A1)
0007A8: 2480                     move.l  D0, (A2)
0007AA: 2680                     move.l  D0, (A3)
0007AC: 4E75                     rts
0007AE: 41ED3C48                 lea     ($3c48,A5), A0
0007B2: 43ED3CC8                 lea     ($3cc8,A5), A1
0007B6: 45ED3D48                 lea     ($3d48,A5), A2
0007BA: 47ED3DC8                 lea     ($3dc8,A5), A3
0007BE: 10A80001                 move.b  ($1,A0), (A0)
0007C2: 1039004A0002             move.b  $4a0002.l, D0
0007C8: 02000010                 andi.b  #$10, D0
0007CC: 1239004A0003             move.b  $4a0003.l, D1
0007D2: 02010007                 andi.b  #$7, D1
0007D6: D201                     add.b   D1, D1
0007D8: 8001                     or.b    D1, D0
0007DA: E700                     asl.b   #3, D0
0007DC: 1239004A0007             move.b  $4a0007.l, D1
0007E2: 0201000F                 andi.b  #$f, D1
0007E6: 8001                     or.b    D1, D0
0007E8: 11400001                 move.b  D0, ($1,A0)
0007EC: 1210                     move.b  (A0), D1
0007EE: 4601                     not.b   D1
0007F0: 8001                     or.b    D1, D0
0007F2: 11400002                 move.b  D0, ($2,A0)
0007F6: 10280001                 move.b  ($1,A0), D0
0007FA: C001                     and.b   D1, D0
0007FC: 11400003                 move.b  D0, ($3,A0)
000800: 4A2D810F                 tst.b   (-$7ef1,A5)
000804: 6600FF9E                 bne     $7a4
000808: 12A90001                 move.b  ($1,A1), (A1)
00080C: 1039004A0002             move.b  $4a0002.l, D0
000812: 02000020                 andi.b  #$20, D0
000816: E500                     asl.b   #2, D0
000818: 1239004A0003             move.b  $4a0003.l, D1
00081E: 02010070                 andi.b  #$70, D1
000822: 8001                     or.b    D1, D0
000824: 1239004A0007             move.b  $4a0007.l, D1
00082A: 020100F0                 andi.b  #$f0, D1
00082E: E809                     lsr.b   #4, D1
000830: 8001                     or.b    D1, D0
000832: 13400001                 move.b  D0, ($1,A1)
000836: 1211                     move.b  (A1), D1
000838: 4601                     not.b   D1
00083A: 8001                     or.b    D1, D0
00083C: 13400002                 move.b  D0, ($2,A1)
000840: 10290001                 move.b  ($1,A1), D0
000844: C001                     and.b   D1, D0
000846: 13400003                 move.b  D0, ($3,A1)
00084A: 14AA0001                 move.b  ($1,A2), (A2)
00084E: 1039004A0002             move.b  $4a0002.l, D0
000854: 02000040                 andi.b  #$40, D0
000858: D000                     add.b   D0, D0
00085A: 1239004A0012             move.b  $4a0012.l, D1
000860: 02010007                 andi.b  #$7, D1
000864: E901                     asl.b   #4, D1
000866: 8001                     or.b    D1, D0
000868: 1239004A0017             move.b  $4a0017.l, D1
00086E: 0201000F                 andi.b  #$f, D1
000872: 8001                     or.b    D1, D0
000874: 15400001                 move.b  D0, ($1,A2)
000878: 1212                     move.b  (A2), D1
00087A: 4601                     not.b   D1
00087C: 8001                     or.b    D1, D0
00087E: 15400002                 move.b  D0, ($2,A2)
000882: 102A0001                 move.b  ($1,A2), D0
000886: C001                     and.b   D1, D0
000888: 15400003                 move.b  D0, ($3,A2)
00088C: 16AB0001                 move.b  ($1,A3), (A3)
000890: 1039004A0002             move.b  $4a0002.l, D0
000896: 02000080                 andi.b  #$80, D0
00089A: 1239004A0012             move.b  $4a0012.l, D1
0008A0: 02010070                 andi.b  #$70, D1
0008A4: 8001                     or.b    D1, D0
0008A6: 1239004A0017             move.b  $4a0017.l, D1
0008AC: 020100F0                 andi.b  #$f0, D1
0008B0: E809                     lsr.b   #4, D1
0008B2: 8001                     or.b    D1, D0
0008B4: 17400001                 move.b  D0, ($1,A3)
0008B8: 1213                     move.b  (A3), D1
0008BA: 4601                     not.b   D1
0008BC: 8001                     or.b    D1, D0
0008BE: 17400002                 move.b  D0, ($2,A3)
0008C2: 102B0001                 move.b  ($1,A3), D0
0008C6: C001                     and.b   D1, D0
0008C8: 17400003                 move.b  D0, ($3,A3)
0008CC: 4E75                     rts
