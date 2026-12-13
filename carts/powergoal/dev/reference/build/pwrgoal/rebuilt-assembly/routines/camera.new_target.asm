; Doelpointer en oorspronkelijke richting-/inhaalbytes
; C: logic/recovered_camera.c :: new_target
; Contract: internal-helper; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006b00
; Zero target enters automatic ball/owner selection; compares existing trackedXY and preserves independent flags36..3b.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006b00
006B00: 7000                     moveq   #$0, D0
006B02: B08A                     cmp.l   A2, D0
006B04: 57EE0038                 seq     ($38,A6)
006B08: 6610                     bne     $6b1a
006B0A: 4A6D3B48                 tst.w   ($3b48,A5)
006B0E: 6B06                     bmi     $6b16
006B10: 45ED3B48                 lea     ($3b48,A5), A2
006B14: 6004                     bra     $6b1a
006B16: 246D1B8A                 movea.l ($1b8a,A5), A2
006B1A: 50EE0039                 st      ($39,A6)
006B1E: 302A0006                 move.w  ($6,A2), D0
006B22: 906E0006                 sub.w   ($6,A6), D0
006B26: 56EE003A                 sne     ($3a,A6)
006B2A: 5BEE0036                 smi     ($36,A6)
006B2E: 302A0008                 move.w  ($8,A2), D0
006B32: 906E0008                 sub.w   ($8,A6), D0
006B36: 56EE003B                 sne     ($3b,A6)
006B3A: 5BEE0037                 smi     ($37,A6)
