; Taak36: dertig passende standen en echte taakuitgang
; C: logic/recovered_camera.c :: powergoal_camera_settle_tick
; Contract: coroutine; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006e78, 0x006e9c
; Decrements only whenfc2a=68 andfc2c=58; mismatch preserves counter. SignedSUBQ/BGT exact; writes033e=ff then originaltaskexitb18. One974wait otherwise.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006e78
006E78: 0C6D0068FC2A             cmpi.w  #$68, (-$3d6,A5)
006E7E: 6614                     bne     $6e94
006E80: 0C6D0058FC2C             cmpi.w  #$58, (-$3d4,A5)
006E86: 660C                     bne     $6e94
006E88: 5340                     subq.w  #1, D0
006E8A: 6E08                     bgt     $6e94
006E8C: 50ED033E                 st      ($33e,A5)
006E90: 4EF80B18                 jmp     $b18.w
006E94: 3F3C0001                 move.w  #$1, -(A7)
006E98: 4EB80974                 jsr     $974.w
006E9C: 544F                     addq.w  #2, A7
006E9E: 60D8                     bra     $6e78
