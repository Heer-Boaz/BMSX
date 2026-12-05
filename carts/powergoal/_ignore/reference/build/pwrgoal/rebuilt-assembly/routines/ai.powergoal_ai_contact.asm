; powergoal_ai_contact
; C: logic/recovered_ai.c :: powergoal_ai_contact
; Contract: reconstructed; source SHA256: ed61c1531d814c5ea8164fcd8156cb278dbbf128431a8151dd92a26fcd0d9f4b
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x0050f0
; 
; Validation: build/pwrgoal/ai/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x0050f0
0050F0: 4A6A0078                 tst.w   ($78,A2)
0050F4: 6B0000BC                 bmi     $51b2
0050F8: 0C6A00C00080             cmpi.w  #$c0, ($80,A2)
0050FE: 620000B2                 bhi     $51b2
005102: 206A007A                 movea.l ($7a,A2), A0
005106: 082800050001             btst    #$5, ($1,A0)
00510C: 660000A4                 bne     $51b2
005110: 082A00060001             btst    #$6, ($1,A2)
005116: 660A                     bne     $5122
005118: 082800060001             btst    #$6, ($1,A0)
00511E: 6700008E                 beq     $51ae
005122: 0C6A00800080             cmpi.w  #$80, ($80,A2)
005128: 63000012                 bls     $513c
00512C: 0C6A00140088             cmpi.w  #$14, ($88,A2)
005132: 637A                     bls     $51ae
005134: 357C00140088             move.w  #$14, ($88,A2)
00513A: 6072                     bra     $51ae
00513C: 0C6A00500080             cmpi.w  #$50, ($80,A2)
005142: 623A                     bhi     $517e
005144: 302A007E                 move.w  ($7e,A2), D0
005148: 3200                     move.w  D0, D1
00514A: 922A005D                 sub.b   ($5d,A2), D1
00514E: 0C010020                 cmpi.b  #$20, D1
005152: 6408                     bcc     $515c
005154: 06000020                 addi.b  #$20, D0
005158: 9001                     sub.b   D1, D0
00515A: 600C                     bra     $5168
00515C: 0C0100E0                 cmpi.b  #-$20, D1
005160: 6306                     bls     $5168
005162: 04000020                 subi.b  #$20, D0
005166: 9001                     sub.b   D1, D0
005168: 06000080                 addi.b  #-$80, D0
00516C: 7254                     moveq   #$54, D1
00516E: 926A0080                 sub.w   ($80,A2), D1
005172: 4EB82062                 jsr     $2062.w
005176: D16A0006                 add.w   D0, ($6,A2)
00517A: D36A0008                 add.w   D1, ($8,A2)
00517E: 0C6A00020088             cmpi.w  #$2, ($88,A2)
005184: 6306                     bls     $518c
005186: 357C00020088             move.w  #$2, ($88,A2)
00518C: 082A00060001             btst    #$6, ($1,A2)
005192: 661A                     bne     $51ae
005194: 3028005C                 move.w  ($5c,A0), D0
005198: 906A005C                 sub.w   ($5c,A2), D0
00519C: 060000B0                 addi.b  #-$50, D0
0051A0: 0C000060                 cmpi.b  #$60, D0
0051A4: 6204                     bhi     $51aa
0051A6: 7003                     moveq   #$3, D0
0051A8: 4E75                     rts
0051AA: 7002                     moveq   #$2, D0
0051AC: 4E75                     rts
0051AE: 7001                     moveq   #$1, D0
0051B0: 4E75                     rts
0051B2: 7000                     moveq   #$0, D0
0051B4: 4E75                     rts
