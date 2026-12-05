02C07C: 41ED 3C48           lea     ($3c48,A5), A0
02C080: 6010                bra     $2c092
02C082: 41ED 3CC8           lea     ($3cc8,A5), A0
02C086: 600A                bra     $2c092
02C088: 41ED 3D48           lea     ($3d48,A5), A0
02C08C: 6004                bra     $2c092
02C08E: 41ED 3DC8           lea     ($3dc8,A5), A0
02C092: 4A6A 0024           tst.w   ($24,A2)
02C096: 6B00 0128           bmi     $2c1c0
02C09A: 4A2A 0018           tst.b   ($18,A2)
02C09E: 6672                bne     $2c112
02C0A0: 102D 3B48           move.b  ($3b48,A5), D0
02C0A4: 6A34                bpl     $2c0da
02C0A6: 0800 0000           btst    #$0, D0
02C0AA: 6600 0130           bne     $2c1dc
02C0AE: 4A68 0006           tst.w   ($6,A0)
02C0B2: 6B1E                bmi     $2c0d2
02C0B4: 2668 0008           movea.l ($8,A0), A3
02C0B8: B7ED 1B8A           cmpa.l  ($1b8a,A5), A3
02C0BC: 6608                bne     $2c0c6
02C0BE: 4A2B 0001           tst.b   ($1,A3)
02C0C2: 6B00 00F8           bmi     $2c1bc
02C0C6: 377C FFFF 006E      move.w  #$ffff, ($6e,A3)
02C0CC: 08AB 0007 0001      bclr    #$7, ($1,A3)
02C0D2: 266D 1B8A           movea.l ($1b8a,A5), A3
02C0D6: 6000 00CA           bra     $2c1a2
02C0DA: 4A68 0006           tst.w   ($6,A0)
02C0DE: 6B20                bmi     $2c100
02C0E0: 2668 0008           movea.l ($8,A0), A3
02C0E4: 082B 0002 0001      btst    #$2, ($1,A3)
02C0EA: 6600 00D0           bne     $2c1bc
02C0EE: 317C FFFF 0006      move.w  #$ffff, ($6,A0)
02C0F4: 377C FFFF 006E      move.w  #$ffff, ($6e,A3)
02C0FA: 08AB 0007 0001      bclr    #$7, ($1,A3)
02C100: 266A 003C           movea.l ($3c,A2), A3
02C104: 082B 0002 0001      btst    #$2, ($1,A3)
02C10A: 6600 009C           bne     $2c1a8
02C10E: 6000 00B0           bra     $2c1c0
02C112: 0C6D 0003 0090      cmpi.w  #$3, ($90,A5)
02C118: 6606                bne     $2c120
02C11A: 4A6D 06D6           tst.w   ($6d6,A5)
02C11E: 6618                bne     $2c138
02C120: 082D 0006 F7B5      btst    #$6, (-$84b,A5)
02C126: 6730                beq     $2c158
02C128: 266A 004C           movea.l ($4c,A2), A3
02C12C: D6FC 0A00           adda.w  #$a00, A3
02C130: 0C6B 0580 0072      cmpi.w  #$580, ($72,A3)
02C136: 6220                bhi     $2c158
02C138: 4A68 0006           tst.w   ($6,A0)
02C13C: 6B10                bmi     $2c14e
02C13E: 2668 0008           movea.l ($8,A0), A3
02C142: 377C FFFF 006E      move.w  #$ffff, ($6e,A3)
02C148: 08AB 0007 0001      bclr    #$7, ($1,A3)
02C14E: 266A 004C           movea.l ($4c,A2), A3
02C152: D6FC 0A00           adda.w  #$a00, A3
02C156: 604A                bra     $2c1a2
02C158: 4A68 0006           tst.w   ($6,A0)
02C15C: 6B38                bmi     $2c196
02C15E: 2668 0008           movea.l ($8,A0), A3
02C162: 3013                move.w  (A3), D0
02C164: 0240 4081           andi.w  #$4081, D0
02C168: 0C40 0081           cmpi.w  #$81, D0
02C16C: 6616                bne     $2c184
02C16E: 0C6B 0500 0072      cmpi.w  #$500, ($72,A3)
02C174: 620E                bhi     $2c184
02C176: 4A68 002C           tst.w   ($2c,A0)
02C17A: 6A40                bpl     $2c1bc
02C17C: 0C6B 01E0 0072      cmpi.w  #$1e0, ($72,A3)
02C182: 6338                bls     $2c1bc
02C184: 317C FFFF 0006      move.w  #$ffff, ($6,A0)
02C18A: 377C FFFF 006E      move.w  #$ffff, ($6e,A3)
02C190: 08AB 0007 0001      bclr    #$7, ($1,A3)
02C196: 4EBA 006C           jsr     ($6c,PC) ; ($2c204)
02C19A: 6724                beq     $2c1c0
02C19C: 317C 0024 002C      move.w  #$24, ($2c,A0)
02C1A2: 08EB 0007 0001      bset    #$7, ($1,A3)
02C1A8: 214B 0008           move.l  A3, ($8,A0)
02C1AC: 316B 0024 0006      move.w  ($24,A3), ($6,A0)
02C1B2: 3768 0004 006E      move.w  ($4,A0), ($6e,A3)
02C1B8: 2748 006A           move.l  A0, ($6a,A3)
02C1BC: 2750 0028           move.l  (A0), ($28,A3)
02C1C0: 4A68 002C           tst.w   ($2c,A0)
02C1C4: 6B12                bmi     $2c1d8
02C1C6: 4A2A 0018           tst.b   ($18,A2)
02C1CA: 6706                beq     $2c1d2
02C1CC: 5368 002C           subq.w  #1, ($2c,A0)
02C1D0: 6006                bra     $2c1d8
02C1D2: 317C FFFF 002C      move.w  #$ffff, ($2c,A0)
02C1D8: 6000 032E           bra     $2c508
02C1DC: 4A68 0006           tst.w   ($6,A0)
02C1E0: 6B00 0326           bmi     $2c508
02C1E4: 2668 0008           movea.l ($8,A0), A3
02C1E8: 317C FFFF 0006      move.w  #$ffff, ($6,A0)
02C1EE: 317C FFFF 002C      move.w  #$ffff, ($2c,A0)
02C1F4: 377C FFFF 006E      move.w  #$ffff, ($6e,A3)
02C1FA: 08AB 0007 0001      bclr    #$7, ($1,A3)
02C200: 6000 0306           bra     $2c508
02C204: 7000                moveq   #$0, D0
02C206: 7203                moveq   #$3, D1
02C208: 47EA 002C           lea     ($2c,A2), A3
02C20C: 4CB3 000C 0152 0006 movem.w ([A3],$6), D2-D3
02C214: 946D 3B4E           sub.w   ($3b4e,A5), D2
02C218: 966D 3B50           sub.w   ($3b50,A5), D3
02C21C: 4A2A 0017           tst.b   ($17,A2)
02C220: 6706                beq     $2c228
02C222: 0642 0040           addi.w  #$40, D2
02C226: 6004                bra     $2c22c
02C228: 0442 0040           subi.w  #$40, D2
02C22C: 0C42 FBA0           cmpi.w  #-$460, D2
02C230: 6D14                blt     $2c246
02C232: 0C42 0460           cmpi.w  #$460, D2
02C236: 6E0E                bgt     $2c246
02C238: 0C43 FD60           cmpi.w  #-$2a0, D3
02C23C: 6D08                blt     $2c246
02C23E: 0C43 04A0           cmpi.w  #$4a0, D3
02C242: 6E02                bgt     $2c246
02C244: 03C0                bset    D1, D0
02C246: 588B                addq.l  #4, A3
02C248: 51C9 FFC2           dbra    D1, $2c20c
02C24C: 4A00                tst.b   D0
02C24E: 6602                bne     $2c252
02C250: 4E75                rts
02C252: 7203                moveq   #$3, D1
02C254: 47EA 002C           lea     ($2c,A2), A3
02C258: 0300                btst    D1, D0
02C25A: 660A                bne     $2c266
02C25C: 588B                addq.l  #4, A3
02C25E: 51C9 FFF8           dbra    D1, $2c258
02C262: 7000                moveq   #$0, D0
02C264: 4E75                rts
02C266: 2813                move.l  (A3), D4
02C268: 3410                move.w  (A0), D2
02C26A: 0242 000F           andi.w  #$f, D2
02C26E: 343B 2320 002E      move.w  ($2e,PC,D2.w*2), D2
02C274: 6B1C                bmi     $2c292
02C276: 0300                btst    D1, D0
02C278: 6712                beq     $2c28c
02C27A: 3633 0152 0070      move.w  ([A3],$70), D3
02C280: 9602                sub.b   D2, D3
02C282: 0603 0020           addi.b  #$20, D3
02C286: 0C03 0040           cmpi.b  #$40, D3
02C28A: 630C                bls     $2c298
02C28C: 588B                addq.l  #4, A3
02C28E: 51C9 FFE6           dbra    D1, $2c276
02C292: 2644                movea.l D4, A3
02C294: 70FF                moveq   #-$1, D0
02C296: 4E75                rts
02C298: 2653                movea.l (A3), A3
02C29A: 70FF                moveq   #-$1, D0
02C29C: 4E75                rts
