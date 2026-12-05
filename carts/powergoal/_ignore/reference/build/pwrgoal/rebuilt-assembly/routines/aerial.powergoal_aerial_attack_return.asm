; Terugkeer naar aanval na geslaagde bijzondere actie
; C: logic/recovered_aerial.c :: powergoal_aerial_attack_return
; Contract: factored-helper; source SHA256: c060e4fd695f32b1511a4451b0c760e3c27e03d245a5c53e09e5329e0f3b44c2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x03110e, 0x03125e
; Beide aanvallende callerstaarten schrijven actor+28=ffffff00 en actor+c2=ffff en keren met RTS terug. Dit is anders dan buitenste2f79a→2f98a reset_choices. De native host bewaart welke caller de actie startte.
; Validation: build/pwrgoal/aerial/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x03110e
03110E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031116: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03111C: 4E75                     rts

; Code interval begins at 0x03125e
03125E: 257CFFFFFF000028         move.l  #$ffffff00, ($28,A2)
031266: 357CFFFF00C2             move.w  #$ffff, ($c2,A2)
03126C: 6000000E                 bra     $3127c

; Code interval begins at 0x03127c
03127C: 4E75                     rts
