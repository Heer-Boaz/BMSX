004E24: 7000      moveq   #$0, D0
004E26: 4A41      tst.w   D1
004E28: 6B12      bmi     $4e3c
004E2A: 4400      neg.b   D0
004E2C: 0600 0040 addi.b  #$40, D0
004E30: 4E75      rts
