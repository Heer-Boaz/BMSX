; Framewoord en oorspronkelijke random-generator
; C: preview/team_host.inc :: team_frame_begin
; Contract: partial; source SHA256: bc02e24ac42077ff661c3d4987d534317f5f92ee0669575c161bc9c55f8085ba
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x000662, 0x001fbe
; Alleen framewoord408114 en RNG40e860 uit de originele updateprefix. De invoerhelper7ae wordt afzonderlijk uitgevoerd door native_demo; interruptsynchronisatie, hardware en algemene scheduler zijn hostgrenzen. RNG behoudt xor9630, aftrekken6553 en rol.w2.
; Validation: build/pwrgoal/team-host/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x000662
000662: 526D8114                 addq.w  #1, (-$7eec,A5)

; Code interval begins at 0x00066a
00066A: 4EB81FBE                 jsr     $1fbe.w

; Code interval begins at 0x001fbe
001FBE: 302DE860                 move.w  (-$17a0,A5), D0
001FC2: 0A409630                 eori.w  #$9630, D0
001FC6: 04406553                 subi.w  #$6553, D0
001FCA: E558                     rol.w   #2, D0
001FCC: 3B40E860                 move.w  D0, (-$17a0,A5)
001FD0: 4E75                     rts
