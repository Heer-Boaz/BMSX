; Bezit vrijgeven wanneer actor eigenaar is
; C: logic/recovered_ball_control.c :: powergoal_release_ball
; Contract: reconstructed; source SHA256: f81182cc7e62442b352a138064c1beb8fe39c61b0b2d22f0a573c9c07a3ee21f
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02b288
; 
; Validation: build/pwrgoal/ball-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02b288
02B288: 4A6D3B48                 tst.w   ($3b48,A5)
02B28C: 6A1A                     bpl     $2b2a8
02B28E: B5ED1B8A                 cmpa.l  ($1b8a,A5), A2
02B292: 6614                     bne     $2b2a8
02B294: 08AA00060001             bclr    #$6, ($1,A2)
02B29A: 022D00473B48             andi.b  #$47, ($3b48,A5)
02B2A0: 426D3B84                 clr.w   ($3b84,A5)
02B2A4: 51ED3BCA                 sf      ($3bca,A5)
02B2A8: 4E75                     rts
