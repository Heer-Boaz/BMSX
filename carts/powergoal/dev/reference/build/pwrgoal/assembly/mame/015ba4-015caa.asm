015BA4: 4A6A 0096           tst.w   ($96,A2)
015BA8: 663E                bne     $15be8
015BAA: 206D 1B8A           movea.l ($1b8a,A5), A0
015BAE: 3012                move.w  (A2), D0
015BB0: 3210                move.w  (A0), D1
015BB2: B340                eor.w   D1, D0
015BB4: 0800 0008           btst    #$8, D0
015BB8: 672E                beq     $15be8
015BBA: 3028 0006           move.w  ($6,A0), D0
015BBE: 3228 0008           move.w  ($8,A0), D1
015BC2: 906A 0006           sub.w   ($6,A2), D0
015BC6: 926A 0008           sub.w   ($8,A2), D1
015BCA: 4EB9 0000 4EA8      jsr     $4ea8.l
015BD0: 902A 005F           sub.b   ($5f,A2), D0
015BD4: 0600 0018           addi.b  #$18, D0
015BD8: 0C00 0030           cmpi.b  #$30, D0
015BDC: 620A                bhi     $15be8
015BDE: 0C41 0180           cmpi.w  #$180, D1
015BE2: 6E04                bgt     $15be8
015BE4: 6100 0004           bsr     $15bea
015BE8: 4E75                rts
015BEA: 206D 1B8A           movea.l ($1b8a,A5), A0
015BEE: 4A68 0088           tst.w   ($88,A0)
015BF2: 6602                bne     $15bf6
015BF4: 4E75                rts
015BF6: 4A68 006E           tst.w   ($6e,A0)
015BFA: 6B0E                bmi     $15c0a
015BFC: 3028 006E           move.w  ($6e,A0), D0
015C00: 0C75 0003 0320 1FF6 cmpi.w  #$3, ($1ff6,A5,D0.w*2)
015C08: 6750                beq     $15c5a
015C0A: 102D E860           move.b  (-$17a0,A5), D0
015C0E: 0240 0003           andi.w  #$3, D0
015C12: 1228 0047           move.b  ($47,A0), D1
015C16: D228 0048           add.b   ($48,A0), D1
015C1A: E209                lsr.b   #1, D1
015C1C: 102D E861           move.b  (-$179f,A5), D0
015C20: 0240 000F           andi.w  #$f, D0
015C24: D02A 004B           add.b   ($4b,A2), D0
015C28: D02A 0048           add.b   ($48,A2), D0
015C2C: E208                lsr.b   #1, D0
015C2E: 4A30 0162 0066 0016 tst.b   ([$66,A0],$16)
015C36: 6702                beq     $15c3a
015C38: 5641                addq.w  #3, D1
015C3A: 4A32 0162 0066 0016 tst.b   ([$66,A2],$16)
015C42: 6702                beq     $15c46
015C44: 5A40                addq.w  #5, D0
015C46: B200                cmp.b   D0, D1
015C48: 6508                bcs     $15c52
015C4A: 082D 0000 E861      btst    #$0, (-$179f,A5)
015C50: 6708                beq     $15c5a
015C52: 317C 2000 0060      move.w  #$2000, ($60,A0)
015C58: 4E75                rts
015C5A: 1028 005F           move.b  ($5f,A0), D0
015C5E: 902A 005F           sub.b   ($5f,A2), D0
015C62: 0600 0098           addi.b  #-$68, D0
015C66: 0C00 0030           cmpi.b  #$30, D0
015C6A: 620C                bhi     $15c78
015C6C: 317C 0003 0060      move.w  #$3, ($60,A0)
015C72: 50EA 0097           st      ($97,A2)
015C76: 4E75                rts
015C78: 4EB9 0000 1FBE      jsr     $1fbe.l
015C7E: 302D E860           move.w  (-$17a0,A5), D0
015C82: 0240 0001           andi.w  #$1, D0
015C86: 5240                addq.w  #1, D0
015C88: 3140 0060           move.w  D0, ($60,A0)
015C8C: 50EA 0097           st      ($97,A2)
015C90: 4E75                rts
015C92: 303C 0000           move.w  #$0, D0
015C96: 4CAA 001C 0006      movem.w ($6,A2), D2-D4
015C9C: 4EB8 52BE           jsr     $52be.w
015CA0: 6706                beq     $15ca8
015CA2: 316A 005E 000A      move.w  ($5e,A2), ($a,A0)
015CA8: 4E75                rts
