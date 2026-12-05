; Bal plaatsen, schothoek en curve vrijgeven
; C: logic/recovered_player.c :: powergoal_player_launch_ground_shot
; Contract: reconstructed; source SHA256: 3ad8d4fd31e1d7c9c836ffaf38e352a172d82acaac8829f13c055830bc10f740
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x015a54
; Uitgefactorde oorspronkelijke15a54-body; voorbereiding en uitzwaaien behoren aan de caller.
; Validation: build/pwrgoal/player-control/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x015a54
015A54: 6100F2BE                 bsr     $14d14
015A58: 302A005E                 move.w  ($5e,A2), D0
015A5C: 323C0040                 move.w  #$40, D1
015A60: 4EB82062                 jsr     $2062.w
015A64: D06A0006                 add.w   ($6,A2), D0
015A68: D26A0008                 add.w   ($8,A2), D1
015A6C: 48AD00033B4E             movem.w D0-D1, ($3b4e,A5)
015A72: 426D3B52                 clr.w   ($3b52,A5)
015A76: 302A005E                 move.w  ($5e,A2), D0
015A7A: 4EB9000303BA             jsr     $303ba.l
015A80: 322A008C                 move.w  ($8c,A2), D1
015A84: 242A008A                 move.l  ($8a,A2), D2
015A88: 4242                     clr.w   D2
015A8A: 0CAA002E0040008A         cmpi.l  #$2e0040, ($8a,A2)
015A92: 660C                     bne     $15aa0
015A94: 3F3C0069                 move.w  #$69, -(A7)
015A98: 4EB81886                 jsr     $1886.w
015A9C: 548F                     addq.l  #2, A7
015A9E: 600A                     bra     $15aaa
015AA0: 3F3C0069                 move.w  #$69, -(A7)
015AA4: 4EB81886                 jsr     $1886.w
015AA8: 548F                     addq.l  #2, A7
015AAA: 162A005F                 move.b  ($5f,A2), D3
015AAE: 962A005D                 sub.b   ($5d,A2), D3
015AB2: 06030060                 addi.b  #$60, D3
015AB6: 0C030040                 cmpi.b  #$40, D3
015ABA: 620E                     bhi     $15aca
015ABC: 4EB90002AF9E             jsr     $2af9e.l
015AC2: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
015AC8: 4E75                     rts
015ACA: 162A005F                 move.b  ($5f,A2), D3
015ACE: 962A005D                 sub.b   ($5d,A2), D3
015AD2: 060300E0                 addi.b  #-$20, D3
015AD6: 0C030040                 cmpi.b  #$40, D3
015ADA: 620E                     bhi     $15aea
015ADC: 4EB90002AF96             jsr     $2af96.l
015AE2: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
015AE8: 4E75                     rts
015AEA: 4EB90002AFB4             jsr     $2afb4.l
015AF0: 356A005E005C             move.w  ($5e,A2), ($5c,A2)
015AF6: 4E75                     rts
