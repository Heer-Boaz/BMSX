033002: 082A 0001 0001 btst    #$1, ($1,A2)
033008: 6600 017C      bne     $33186
03300C: 382D 0090      move.w  ($90,A5), D4
033010: 6716           beq     $33028
033012: 0C44 0003      cmpi.w  #$3, D4
033016: 6760           beq     $33078
033018: 0C44 0004      cmpi.w  #$4, D4
03301C: 6700 0194      beq     $331b2
033020: 0C44 0005      cmpi.w  #$5, D4
033024: 6700 01FA      beq     $33220
033028: 4A6D 1B88      tst.w   ($1b88,A5)
03302C: 6A0E           bpl     $3303c
03302E: 4A2D 3B48      tst.b   ($3b48,A5)
033032: 6B10           bmi     $33044
033034: 4CAD 000C 3B4E movem.w ($3b4e,A5), D2-D3
03303A: 6012           bra     $3304e
03303C: 4CAD 000C 1B84 movem.w ($1b84,A5), D2-D3
033042: 600A           bra     $3304e
033044: 206D 1B8A      movea.l ($1b8a,A5), A0
033048: 4CA8 000C 0006 movem.w ($6,A0), D2-D3
03304E: 4A6B 0018      tst.w   ($18,A3)
033052: 6610           bne     $33064
033054: 4A2B 0017      tst.b   ($17,A3)
033058: 6606           bne     $33060
03305A: 0442 0300      subi.w  #$300, D2
03305E: 6004           bra     $33064
033060: 0642 0300      addi.w  #$300, D2
033064: 4EBA 030E      jsr     ($30e,PC) ; ($33374)
033068: 4EBA 0330      jsr     ($330,PC) ; ($3339a)
03306C: D042           add.w   D2, D0
03306E: D243           add.w   D3, D1
033070: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
033076: 4E75           rts
033078: 4CAD 000C 014C movem.w ($14c,A5), D2-D3
03307E: 4A6D 06D6      tst.w   ($6d6,A5)
033082: 666E           bne     $330f2
033084: 4A2B 0018      tst.b   ($18,A3)
033088: 6700 008E      beq     $33118
03308C: 4A2B 0017      tst.b   ($17,A3)
033090: 6708           beq     $3309a
033092: 4CAD 0003 3BCC movem.w ($3bcc,A5), D0-D1
033098: 6006           bra     $330a0
03309A: 4CAD 0003 3BD0 movem.w ($3bd0,A5), D0-D1
0330A0: 0441 0800      subi.w  #$800, D1
0330A4: 6A04           bpl     $330aa
0330A6: 7200           moveq   #$0, D1
0330A8: 6008           bra     $330b2
0330AA: 0C41 0500      cmpi.w  #$500, D1
0330AE: 6468           bcc     $33118
0330B0: E049           lsr.w   #8, D1
0330B2: 4441           neg.w   D1
0330B4: 5A41           addq.w  #5, D1
0330B6: 41FA 06DC      lea     ($6dc,PC) ; ($33794), A0
0330BA: 3818           move.w  (A0)+, D4
0330BC: B86A 0024      cmp.w   ($24,A2), D4
0330C0: 670A           beq     $330cc
0330C2: D0FC 0004      adda.w  #$4, A0
0330C6: 51C9 FFF2      dbra    D1, $330ba
0330CA: 604C           bra     $33118
0330CC: 08EA 0001 0001 bset    #$1, ($1,A2)
0330D2: D058           add.w   (A0)+, D0
0330D4: 3218           move.w  (A0)+, D1
0330D6: 4EB8 2062      jsr     $2062.w
0330DA: D042           add.w   D2, D0
0330DC: D243           add.w   D3, D1
0330DE: 0C40 1C00      cmpi.w  #$1c00, D0
0330E2: 6E34           bgt     $33118
0330E4: 0C40 E400      cmpi.w  #-$1c00, D0
0330E8: 6D2E           blt     $33118
0330EA: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
0330F0: 4E75           rts
0330F2: 4EBA 0280      jsr     ($280,PC) ; ($33374)
0330F6: 3802           move.w  D2, D4
0330F8: E444           asr.w   #2, D4
0330FA: 9444           sub.w   D4, D2
0330FC: E244           asr.w   #1, D4
0330FE: 9444           sub.w   D4, D2
033100: 4A2B 0018      tst.b   ($18,A3)
033104: 6702           beq     $33108
033106: 9444           sub.w   D4, D2
033108: 4EBA 0290      jsr     ($290,PC) ; ($3339a)
03310C: D042           add.w   D2, D0
03310E: D243           add.w   D3, D1
033110: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
033116: 4E75           rts
033118: 4EBA 025A      jsr     ($25a,PC) ; ($33374)
03311C: 4EBA 027C      jsr     ($27c,PC) ; ($3339a)
033120: D042           add.w   D2, D0
033122: D243           add.w   D3, D1
033124: 342D 014C      move.w  ($14c,A5), D2
033128: 9440           sub.w   D0, D2
03312A: 0642 0300      addi.w  #$300, D2
03312E: 0C42 0600      cmpi.w  #$600, D2
033132: 624A           bhi     $3317e
033134: 362D 014E      move.w  ($14e,A5), D3
033138: 9641           sub.w   D1, D3
03313A: 0643 0300      addi.w  #$300, D3
03313E: 0C43 0600      cmpi.w  #$600, D3
033142: 623A           bhi     $3317e
033144: 3400           move.w  D0, D2
033146: 0642 1000      addi.w  #$1000, D2
03314A: 0C42 2000      cmpi.w  #$2000, D2
03314E: 6218           bhi     $33168
033150: 4A40           tst.w   D0
033152: 6B0A           bmi     $3315e
033154: 302D 014C      move.w  ($14c,A5), D0
033158: 0640 0300      addi.w  #$300, D0
03315C: 6020           bra     $3317e
03315E: 302D 014C      move.w  ($14c,A5), D0
033162: 0440 0300      subi.w  #$300, D0
033166: 6016           bra     $3317e
033168: 4A41           tst.w   D1
03316A: 6B0A           bmi     $33176
03316C: 322D 014E      move.w  ($14e,A5), D1
033170: 0641 0300      addi.w  #$300, D1
033174: 6008           bra     $3317e
033176: 322D 014E      move.w  ($14e,A5), D1
03317A: 0441 0300      subi.w  #$300, D1
03317E: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
033184: 4E75           rts
033186: 0C6D 0003 0090 cmpi.w  #$3, ($90,A5)
03318C: 6608           bne     $33196
03318E: 4A6D 06D6      tst.w   ($6d6,A5)
033192: 6616           bne     $331aa
033194: 601A           bra     $331b0
033196: 4A6D 0090      tst.w   ($90,A5)
03319A: 660E           bne     $331aa
03319C: 102D 3B48      move.b  ($3b48,A5), D0
0331A0: 6B08           bmi     $331aa
0331A2: 0C6D 0020 3B84 cmpi.w  #$20, ($3b84,A5)
0331A8: 6306           bls     $331b0
0331AA: 08AA 0001 0001 bclr    #$1, ($1,A2)
0331B0: 4E75           rts
0331B2: 0C6D 0002 06D6 cmpi.w  #$2, ($6d6,A5)
0331B8: 6766           beq     $33220
0331BA: 4CAD 000C 06E6 movem.w ($6e6,A5), D2-D3
0331C0: 0C6D 0001 06D6 cmpi.w  #$1, ($6d6,A5)
0331C6: 672A           beq     $331f2
0331C8: 3002           move.w  D2, D0
0331CA: 0640 1200      addi.w  #$1200, D0
0331CE: 0C40 2400      cmpi.w  #$2400, D0
0331D2: 621E           bhi     $331f2
0331D4: 4EBA 019E      jsr     ($19e,PC) ; ($33374)
0331D8: 4EBA 01D0      jsr     ($1d0,PC) ; ($333aa)
0331DC: 0443 1000      subi.w  #$1000, D3
0331E0: E443           asr.w   #2, D3
0331E2: 0643 1000      addi.w  #$1000, D3
0331E6: D042           add.w   D2, D0
0331E8: D243           add.w   D3, D1
0331EA: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
0331F0: 4E75           rts
0331F2: 4EBA 0180      jsr     ($180,PC) ; ($33374)
0331F6: 3800           move.w  D0, D4
0331F8: E644           asr.w   #3, D4
0331FA: 9044           sub.w   D4, D0
0331FC: E244           asr.w   #1, D4
0331FE: 9044           sub.w   D4, D0
033200: 4EBA 01A8      jsr     ($1a8,PC) ; ($333aa)
033204: 0443 1000      subi.w  #$1000, D3
033208: E643           asr.w   #3, D3
03320A: 0643 1000      addi.w  #$1000, D3
03320E: 3802           move.w  D2, D4
033210: E644           asr.w   #3, D4
033212: D444           add.w   D4, D2
033214: D042           add.w   D2, D0
033216: D243           add.w   D3, D1
033218: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
03321E: 4E75           rts
033220: 4CAD 000C 06E6 movem.w ($6e6,A5), D2-D3
033226: 4EBA 014C      jsr     ($14c,PC) ; ($33374)
03322A: 0641 1000      addi.w  #$1000, D1
03322E: 48AA 0003 00CC movem.w D0-D1, ($cc,A2)
033234: 4E75           rts
033236: 4CAA 0003 00CC movem.w ($cc,A2), D0-D1
03323C: 906A 0006      sub.w   ($6,A2), D0
033240: 926A 0008      sub.w   ($8,A2), D1
033244: 4EB9 0002 BC1C jsr     $2bc1c.l
03324A: 3540 005C      move.w  D0, ($5c,A2)
03324E: E849           lsr.w   #4, D1
033250: 7003           moveq   #$3, D0
033252: 4A6A 0088      tst.w   ($88,A2)
033256: 6620           bne     $33278
033258: 526A 0058      addq.w  #1, ($58,A2)
03325C: 0C6A 001E 0058 cmpi.w  #$1e, ($58,A2)
033262: 6518           bcs     $3327c
033264: 302A 0072      move.w  ($72,A2), D0
033268: E048           lsr.w   #8, D0
03326A: 4440           neg.w   D0
03326C: 0640 0014      addi.w  #$14, D0
033270: 0C40 0006      cmpi.w  #$6, D0
033274: 6C02           bge     $33278
033276: 7006           moveq   #$6, D0
033278: B240           cmp.w   D0, D1
03327A: 6220           bhi     $3329c
03327C: 426A 005A      clr.w   ($5a,A2)
033280: 082A 0001 0001 btst    #$1, ($1,A2)
033286: 67FF FFFF C882 beq     $2fb0a; (2+)
03328C: 302A 0070      move.w  ($70,A2), D0
033290: 4EB9 0001 70AC jsr     $170ac.l
033296: 4EF9 0003 2E78 jmp     $32e78.l
03329C: 0C41 0010      cmpi.w  #$10, D1
0332A0: 6300 0082      bls     $33324
0332A4: 4A2D 3B48      tst.b   ($3b48,A5)
0332A8: 6A02           bpl     $332ac
0332AA: E249           lsr.w   #1, D1
0332AC: 4A6A 005A      tst.w   ($5a,A2)
0332B0: 6B06           bmi     $332b8
0332B2: 536A 005A      subq.w  #1, ($5a,A2)
0332B6: 6A72           bpl     $3332a
0332B8: 302A 0040      move.w  ($40,A2), D0
0332BC: 5640           addq.w  #3, D0
0332BE: 342A 004C      move.w  ($4c,A2), D2
0332C2: 0642 00B0      addi.w  #$b0, D2
0332C6: 0C42 0160      cmpi.w  #$160, D2
0332CA: 6302           bls     $332ce
0332CC: 5840           addq.w  #4, D0
0332CE: B041           cmp.w   D1, D0
0332D0: 6402           bcc     $332d4
0332D2: 3200           move.w  D0, D1
0332D4: 926A 0088      sub.w   ($88,A2), D1
0332D8: E841           asr.w   #4, D1
0332DA: 6602           bne     $332de
0332DC: 7201           moveq   #$1, D1
0332DE: D36A 0088      add.w   D1, ($88,A2)
0332E2: B06A 0088      cmp.w   ($88,A2), D0
0332E6: 6404           bcc     $332ec
0332E8: 3540 0088      move.w  D0, ($88,A2)
0332EC: 302A 005C      move.w  ($5c,A2), D0
0332F0: 322D 8114      move.w  (-$7eec,A5), D1
0332F4: 0241 0003      andi.w  #$3, D1
0332F8: 6606           bne     $33300
0332FA: 3540 000C      move.w  D0, ($c,A2)
0332FE: 6004           bra     $33304
033300: 302A 000C      move.w  ($c,A2), D0
033304: 4EB9 0001 70B0 jsr     $170b0.l
03330A: 4EB9 0001 6F38 jsr     $16f38.l
033310: 4EB9 0000 50F0 jsr     $50f0.l
033316: 0C40 0001      cmpi.w  #$1, D0
03331A: 6302           bls     $3331e
03331C: 7001           moveq   #$1, D0
03331E: 4EF9 0001 7AA4 jmp     $17aa4.l
033324: 357C 0008 005A move.w  #$8, ($5a,A2)
03332A: E249           lsr.w   #1, D1
03332C: 926A 0088      sub.w   ($88,A2), D1
033330: E841           asr.w   #4, D1
033332: 6602           bne     $33336
033334: 7201           moveq   #$1, D1
033336: D36A 0088      add.w   D1, ($88,A2)
03333A: 302A 005C      move.w  ($5c,A2), D0
03333E: 322D 8114      move.w  (-$7eec,A5), D1
033342: 0241 0003      andi.w  #$3, D1
033346: 6606           bne     $3334e
033348: 3540 000C      move.w  D0, ($c,A2)
03334C: 6004           bra     $33352
03334E: 302A 000C      move.w  ($c,A2), D0
033352: 4EB9 0001 70B0 jsr     $170b0.l
033358: 4EB9 0001 6F38 jsr     $16f38.l
03335E: 4EB9 0000 50F0 jsr     $50f0.l
033364: 4A2A 0060      tst.b   ($60,A2)
033368: 67FF FFFF FA72 beq     $32ddc; (2+)
03336E: 4EF9 0002 FB0A jmp     $2fb0a.l
033374: 3013           move.w  (A3), D0
033376: 207B 0520 0050 movea.l ($50,PC,D0.w*4), A0
03337C: 302A 0024      move.w  ($24,A2), D0
033380: 4CB0 0003 0400 movem.w (A0,D0.w*4), D0-D1
033386: 4A2B 0017      tst.b   ($17,A3)
03338A: 6704           beq     $33390
03338C: 4440           neg.w   D0
03338E: 4441           neg.w   D1
033390: D06A 00D0      add.w   ($d0,A2), D0
033394: D26A 00D2      add.w   ($d2,A2), D1
033398: 4E75           rts
03339A: 0443 1000      subi.w  #$1000, D3
03339E: E243           asr.w   #1, D3
0333A0: 3803           move.w  D3, D4
0333A2: E444           asr.w   #2, D4
0333A4: 9644           sub.w   D4, D3
0333A6: 0643 1000      addi.w  #$1000, D3
0333AA: 3802           move.w  D2, D4
0333AC: E444           asr.w   #2, D4
0333AE: 9444           sub.w   D4, D2
0333B0: 0C42 1000      cmpi.w  #$1000, D2
0333B4: 6F06           ble     $333bc
0333B6: 343C 1000      move.w  #$1000, D2
0333BA: 600A           bra     $333c6
0333BC: 0C42 F000      cmpi.w  #-$1000, D2
0333C0: 6C04           bge     $333c6
0333C2: 343C F000      move.w  #$f000, D2
0333C6: 4E75           rts
