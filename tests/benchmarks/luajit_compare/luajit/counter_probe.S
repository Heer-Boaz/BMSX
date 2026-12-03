/* Deliberately small ARM probe for validating the observer, not a workload. */
.syntax unified
.cpu cortex-a7
.arm
.global _start
.text
_start:
    mov r0, #2
    ldr r1, =begin_marker
    mov r2, #19
    mov r7, #4
    svc #0
    /* Measured interval: 3 + 5*6 + 5 = 38 instructions. */
    ldr r4, =cell
    mov r0, #5
    mov r1, #0
1:
    ldr r2, [r4]
    add r2, r2, #1
    str r2, [r4]
    add r1, r1, r2
    subs r0, r0, #1
    bne 1b
    mov r0, #2
    ldr r1, =end_marker
    mov r2, #17
    mov r7, #4
    svc #0
    /* End of interval. Two literal reads plus five cell reads; five writes. */
    mov r0, #0
    mov r7, #1
    svc #0
.data
.align 2
cell:
    .word 0
begin_marker:
    .ascii "BMSX_COMPARE_BEGIN\n"
end_marker:
    .ascii "BMSX_COMPARE_END\n"
.section .note.GNU-stack,"",%progbits
