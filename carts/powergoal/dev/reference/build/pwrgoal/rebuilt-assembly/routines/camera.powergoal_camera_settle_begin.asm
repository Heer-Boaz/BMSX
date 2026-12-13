; Taak36: oorspronkelijke tellerinitialisatie
; C: logic/recovered_camera.c :: powergoal_camera_settle_begin
; Contract: coroutine; source SHA256: 6e240d48d6e8876d0d73c282c1d92269d578e1fe1bd00950700f60ebff817137
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x006e76
; OriginalMOVEQ30 initializes the live lowword counter. Hostfinished flag is only transport state.
; Validation: build/pwrgoal/camera/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x006e76
006E76: 701E                     moveq   #$1e, D0
