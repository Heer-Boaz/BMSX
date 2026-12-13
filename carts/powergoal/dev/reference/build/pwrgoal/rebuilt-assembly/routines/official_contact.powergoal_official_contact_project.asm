; Original official unsignedword clipping and visibleprojectedcache
; C: logic/recovered_official_contact.c :: powergoal_official_contact_project
; Contract: reconstructed; source SHA256: 48e1ee04f3464f4f2d4c4e57d0e41995a32a751c6a8a9dc7e760694dbab66d12
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x007bd6, 0x007c08
; Original unsignedWORD tests(px+224)<448 and(py+112)<368. Offscreen7c08 discardsitscallerreturn. Visible7be0 writesactor+28/+2a;7bd6 clearsD0highbefore31a0. Cfunction implementsonlyclip/cache andreturnsvisibility; imagevalue/scale/queue boundary remainscaller responsibility. Separateoriginaloracle verifies actualgraphicword0 andstackclipreturn.
; Validation: build/pwrgoal/official-contact/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x007bd6
007BD6: 4EBA0030                 jsr     ($30,PC) ; ($7c08)
007BDA: 3200                     move.w  D0, D1
007BDC: 7000                     moveq   #$0, D0
007BDE: 3001                     move.w  D1, D0
007BE0: 48AA000C0028             movem.w D2-D3, ($28,A2)
007BE6: 4EF831A0                 jmp     $31a0.w

; Code interval begins at 0x007c08
007C08: 3202                     move.w  D2, D1
007C0A: 064100E0                 addi.w  #$e0, D1
007C0E: 0C4101C0                 cmpi.w  #$1c0, D1
007C12: 640C                     bcc     $7c20
007C14: 3203                     move.w  D3, D1
007C16: 06410070                 addi.w  #$70, D1
007C1A: 0C410170                 cmpi.w  #$170, D1
007C1E: 6502                     bcs     $7c22
007C20: 584F                     addq.w  #4, A7
007C22: 4E75                     rts
