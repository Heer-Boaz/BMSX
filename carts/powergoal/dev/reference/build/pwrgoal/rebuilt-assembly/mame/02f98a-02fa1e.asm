02F98A: 257C FFFF FFFF 0028 move.l  #$ffffffff, ($28,A2)
02F992: 426A 00BC           clr.w   ($bc,A2)
02F996: 357C FFFF 00C2      move.w  #$ffff, ($c2,A2)
02F99C: 356A 005C 00D8      move.w  ($5c,A2), ($d8,A2)
02F9A2: 102D E860           move.b  (-$17a0,A5), D0
02F9A6: 4880                ext.w   D0
02F9A8: D040                add.w   D0, D0
02F9AA: 122D E861           move.b  (-$179f,A5), D1
02F9AE: 4881                ext.w   D1
02F9B0: D241                add.w   D1, D1
02F9B2: 48AA 0003 00D0      movem.w D0-D1, ($d0,A2)
02F9B8: 066D 6543 E860      addi.w  #$6543, (-$17a0,A5)
02F9BE: 08AA 0001 0001      bclr    #$1, ($1,A2)
02F9C4: 4E75                rts
02F9C6: 906A 0006           sub.w   ($6,A2), D0
02F9CA: 926A 0008           sub.w   ($8,A2), D1
02F9CE: 3E02                move.w  D2, D7
02F9D0: 4EB9 0002 BC1C      jsr     $2bc1c.l
02F9D6: 3407                move.w  D7, D2
02F9D8: 3540 005C           move.w  D0, ($5c,A2)
02F9DC: 0C41 0010           cmpi.w  #$10, D1
02F9E0: 6300 0128           bls     $2fb0a
02F9E4: 0C41 0100           cmpi.w  #$100, D1
02F9E8: 6206                bhi     $2f9f0
02F9EA: 342A 0044           move.w  ($44,A2), D2
02F9EE: 6040                bra     $2fa30
02F9F0: 082A 0006 0001      btst    #$6, ($1,A2)
02F9F6: 6732                beq     $2fa2a
02F9F8: 4A2A 0061           tst.b   ($61,A2)
02F9FC: 672C                beq     $2fa2a
02F9FE: 322A 0006           move.w  ($6,A2), D1
02FA02: 0641 1980           addi.w  #$1980, D1
02FA06: 0C41 3300           cmpi.w  #$3300, D1
02FA0A: 621E                bhi     $2fa2a
02FA0C: 102A 0061           move.b  ($61,A2), D0
02FA10: 6718                beq     $2fa2a
02FA12: 426A 0060           clr.w   ($60,A2)
02FA16: 5340                subq.w  #1, D0
02FA18: 4EFB 0521 0004      jmp     ([$4,PC,D0.w*4])
