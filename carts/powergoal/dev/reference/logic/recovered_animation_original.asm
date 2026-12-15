; Power Goal: original running-animation instructions.
; Program first-MiB SHA-256: 3e8f8cfb966374c0941b50931986ef3ab346eab99a86c07e055c1386a4e9ed2d
; Decoded from supplied verified ROM with Capstone 5.0.6.
; Differential validation stops before the renderer BSR at 0x1664a.

01660c:  4a2a00ad                 tst.b      $ad(a2)
016610:  6616                     bne.b      $16628
016612:  157c000200ad             move.b     #$2, $ad(a2)
016618:  522a00ac                 addq.b     #$1, $ac(a2)
01661c:  0c2a000a00ac             cmpi.b     #$a, $ac(a2)
016622:  6d04                     blt.b      $16628
016624:  422a00ac                 clr.b      $ac(a2)
016628:  532a00ad                 subq.b     #$1, $ad(a2)
01662c:  303c1bd4                 move.w     #$1bd4, d0
016630:  7200                     moveq      #$0, d1
016632:  322a005e                 move.w     $5e(a2), d1
016636:  06010010                 addi.b     #$10, d1
01663a:  ea41                     asr.w      #$5, d1
01663c:  c3fc000a                 muls.w     #$a, d1
016640:  d041                     add.w      d1, d0
016642:  7200                     moveq      #$0, d1
016644:  122a00ac                 move.b     $ac(a2), d1
016648:  d041                     add.w      d1, d0
01664a:  61000c04                 bsr.w      $17250
01664e:  3f3c0001                 move.w     #$1, -(a7)
016652:  4eb80974                 jsr        $974.w
016656:  544f                     addq.w     #$2, a7
