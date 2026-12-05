; single_controller
; C: logic/recovered_selection.c :: single_controller
; Contract: reconstructed; source SHA256: 9de0cae972e2fd60a7d7e327db1c43b9a6f93049471d62739d237eb50e51d294
; Program SHA256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Entries: 0x02c07c, 0x02c082, 0x02c088, 0x02c08e, 0x02c092
; Four LEA entry stubs choose controller0..3, then share2c092. Binding/input tails2c1a2/2c1a8/2c1bc and timer2c1c0 are branch targets, not independent callable routines. 2c1dc branches straight to2c508 and intentionally skips the common timer finish.
; Validation: build/pwrgoal/selection/validation.json [historical attestation only; original execution not repeated]
;

; Code interval begins at 0x02c07c
02C07C: 41ED3C48                 lea     ($3c48,A5), A0
02C080: 6010                     bra     $2c092
02C082: 41ED3CC8                 lea     ($3cc8,A5), A0
02C086: 600A                     bra     $2c092
02C088: 41ED3D48                 lea     ($3d48,A5), A0
02C08C: 6004                     bra     $2c092
02C08E: 41ED3DC8                 lea     ($3dc8,A5), A0
02C092: 4A6A0024                 tst.w   ($24,A2)
02C096: 6B000128                 bmi     $2c1c0
02C09A: 4A2A0018                 tst.b   ($18,A2)
02C09E: 6672                     bne     $2c112
02C0A0: 102D3B48                 move.b  ($3b48,A5), D0
02C0A4: 6A34                     bpl     $2c0da
02C0A6: 08000000                 btst    #$0, D0
02C0AA: 66000130                 bne     $2c1dc
02C0AE: 4A680006                 tst.w   ($6,A0)
02C0B2: 6B1E                     bmi     $2c0d2
02C0B4: 26680008                 movea.l ($8,A0), A3
02C0B8: B7ED1B8A                 cmpa.l  ($1b8a,A5), A3
02C0BC: 6608                     bne     $2c0c6
02C0BE: 4A2B0001                 tst.b   ($1,A3)
02C0C2: 6B0000F8                 bmi     $2c1bc
02C0C6: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C0CC: 08AB00070001             bclr    #$7, ($1,A3)
02C0D2: 266D1B8A                 movea.l ($1b8a,A5), A3
02C0D6: 600000CA                 bra     $2c1a2
02C0DA: 4A680006                 tst.w   ($6,A0)
02C0DE: 6B20                     bmi     $2c100
02C0E0: 26680008                 movea.l ($8,A0), A3
02C0E4: 082B00020001             btst    #$2, ($1,A3)
02C0EA: 660000D0                 bne     $2c1bc
02C0EE: 317CFFFF0006             move.w  #$ffff, ($6,A0)
02C0F4: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C0FA: 08AB00070001             bclr    #$7, ($1,A3)
02C100: 266A003C                 movea.l ($3c,A2), A3
02C104: 082B00020001             btst    #$2, ($1,A3)
02C10A: 6600009C                 bne     $2c1a8
02C10E: 600000B0                 bra     $2c1c0
02C112: 0C6D00030090             cmpi.w  #$3, ($90,A5)
02C118: 6606                     bne     $2c120
02C11A: 4A6D06D6                 tst.w   ($6d6,A5)
02C11E: 6618                     bne     $2c138
02C120: 082D0006F7B5             btst    #$6, (-$84b,A5)
02C126: 6730                     beq     $2c158
02C128: 266A004C                 movea.l ($4c,A2), A3
02C12C: D6FC0A00                 adda.w  #$a00, A3
02C130: 0C6B05800072             cmpi.w  #$580, ($72,A3)
02C136: 6220                     bhi     $2c158
02C138: 4A680006                 tst.w   ($6,A0)
02C13C: 6B10                     bmi     $2c14e
02C13E: 26680008                 movea.l ($8,A0), A3
02C142: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C148: 08AB00070001             bclr    #$7, ($1,A3)
02C14E: 266A004C                 movea.l ($4c,A2), A3
02C152: D6FC0A00                 adda.w  #$a00, A3
02C156: 604A                     bra     $2c1a2
02C158: 4A680006                 tst.w   ($6,A0)
02C15C: 6B38                     bmi     $2c196
02C15E: 26680008                 movea.l ($8,A0), A3
02C162: 3013                     move.w  (A3), D0
02C164: 02404081                 andi.w  #$4081, D0
02C168: 0C400081                 cmpi.w  #$81, D0
02C16C: 6616                     bne     $2c184
02C16E: 0C6B05000072             cmpi.w  #$500, ($72,A3)
02C174: 620E                     bhi     $2c184
02C176: 4A68002C                 tst.w   ($2c,A0)
02C17A: 6A40                     bpl     $2c1bc
02C17C: 0C6B01E00072             cmpi.w  #$1e0, ($72,A3)
02C182: 6338                     bls     $2c1bc
02C184: 317CFFFF0006             move.w  #$ffff, ($6,A0)
02C18A: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C190: 08AB00070001             bclr    #$7, ($1,A3)
02C196: 4EBA006C                 jsr     ($6c,PC) ; ($2c204)
02C19A: 6724                     beq     $2c1c0
02C19C: 317C0024002C             move.w  #$24, ($2c,A0)
02C1A2: 08EB00070001             bset    #$7, ($1,A3)
02C1A8: 214B0008                 move.l  A3, ($8,A0)
02C1AC: 316B00240006             move.w  ($24,A3), ($6,A0)
02C1B2: 37680004006E             move.w  ($4,A0), ($6e,A3)
02C1B8: 2748006A                 move.l  A0, ($6a,A3)
02C1BC: 27500028                 move.l  (A0), ($28,A3)
02C1C0: 4A68002C                 tst.w   ($2c,A0)
02C1C4: 6B12                     bmi     $2c1d8
02C1C6: 4A2A0018                 tst.b   ($18,A2)
02C1CA: 6706                     beq     $2c1d2
02C1CC: 5368002C                 subq.w  #1, ($2c,A0)
02C1D0: 6006                     bra     $2c1d8
02C1D2: 317CFFFF002C             move.w  #$ffff, ($2c,A0)
02C1D8: 6000032E                 bra     $2c508
02C1DC: 4A680006                 tst.w   ($6,A0)
02C1E0: 6B000326                 bmi     $2c508
02C1E4: 26680008                 movea.l ($8,A0), A3
02C1E8: 317CFFFF0006             move.w  #$ffff, ($6,A0)
02C1EE: 317CFFFF002C             move.w  #$ffff, ($2c,A0)
02C1F4: 377CFFFF006E             move.w  #$ffff, ($6e,A3)
02C1FA: 08AB00070001             bclr    #$7, ($1,A3)
02C200: 60000306                 bra     $2c508
