; Original idle-look gate before official rendering
; C: logic/recovered_goal_actor.c :: official_look
; Contract: factored-helper; source SHA256: 5bb8f7ee5664b5c7185e0c49f53ea9ba330cbc5a8b5d93e4680e4839bdf529f2
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x007b30
; Match/global/frame gates precede BYTE countdown; reload180 and real RNG low2 decide explicit7ae6. Matchstate2 bypasses this look coroutine entirely.
; Validation: build/pwrgoal/goal-actor/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x007b30
007B30: 0C6D001E0158             cmpi.w  #$1e, ($158,A5)
007B36: 6E2C                     bgt     $7b64
007B38: 4A6D0090                 tst.w   ($90,A5)
007B3C: 6626                     bne     $7b64
007B3E: 4A6DFC2A                 tst.w   (-$3d6,A5)
007B42: 6720                     beq     $7b64
007B44: 532A003A                 subq.b  #1, ($3a,A2)
007B48: 621A                     bhi     $7b64
007B4A: 157C00B4003A             move.b  #$b4, ($3a,A2)
007B50: 4EB81FBE                 jsr     $1fbe.w
007B54: 02000003                 andi.b  #$3, D0
007B58: 660A                     bne     $7b64
007B5A: 4EBAFF8A                 jsr     (-$76,PC) ; ($7ae6)
007B5E: 4CAA000C0006             movem.w ($6,A2), D2-D3
007B64: 4E75                     rts
