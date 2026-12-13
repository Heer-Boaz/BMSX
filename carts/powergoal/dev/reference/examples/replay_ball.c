/*
 * Execute the recovered ball update natively from an actual captured state.
 * No MAME, Unicorn or original MC68020 execution is involved in this program.
 * This isolates ball integration: player contact, walls, possession changes
 * and other game-state transitions are not simulated here.
 *
 * Usage: replay-ball maincpu.bin workram.bin [steps]
 */
#include "recovered_movement.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>

static uint16_t u16be(const uint8_t *p)
{
    return (uint16_t)(((uint16_t)p[0] << 8) | p[1]);
}

static int signed_word(uint16_t value)
{
    return value < 0x8000u ? (int)value : (int)value - 0x10000;
}

static int read_at(const char *path, long offset, void *target, size_t count)
{
    FILE *file = fopen(path, "rb");
    if (file == NULL) return 0;
    int ok = fseek(file, offset, SEEK_SET) == 0 && fread(target, 1, count, file) == count;
    if (fclose(file) != 0) ok = 0;
    return ok;
}

static void row(unsigned tick, const uint8_t ball[256])
{
    const uint32_t velocity = ((uint32_t)u16be(ball + 0x2c) << 16) | u16be(ball + 0x2e);
    printf("%u,%d,%d,%d,%u,%u,0x%08lx\n", tick,
           signed_word(u16be(ball + 6)), signed_word(u16be(ball + 8)),
           signed_word(u16be(ball + 10)), u16be(ball + 0x22),
           u16be(ball + 0x20), (unsigned long)velocity);
}

int main(int argc, char **argv)
{
    if (argc < 3 || argc > 4) {
        fprintf(stderr, "Usage: %s maincpu.bin workram.bin [steps]\n", argv[0]);
        return 2;
    }
    unsigned steps = 30;
    if (argc == 4) {
        char *end = NULL;
        errno = 0;
        const unsigned long parsed = strtoul(argv[3], &end, 10);
        if (errno || *end != '\0' || parsed < 1 || parsed > 10000) {
            fprintf(stderr, "steps must be an integer from 1 through 10000\n");
            return 2;
        }
        steps = (unsigned)parsed;
    }
    uint8_t table_bytes[512], ball[256], timer_bytes[2];
    if (!read_at(argv[1], 0x228a, table_bytes, sizeof(table_bytes)) ||
        !read_at(argv[2], 0x13b48, ball, sizeof(ball)) ||
        !read_at(argv[2], 0x11b88, timer_bytes, sizeof(timer_bytes))) {
        fprintf(stderr, "Cannot read the original table or captured ball state\n");
        return 1;
    }
    int16_t table[256];
    for (unsigned i = 0; i < 256; ++i)
        table[i] = (int16_t)signed_word(u16be(table_bytes + i * 2));
    uint16_t timer = u16be(timer_bytes);
    puts("tick,x,y,height,speed,angle,vertical_velocity_16_16_raw");
    row(0, ball);
    for (unsigned tick = 1; tick <= steps; ++tick) {
        powergoal_update_ball(ball, &timer, table);
        row(tick, ball);
        /* This example schedules one age increment between isolated updates.
         * The captured age is retained for the first update. */
        const uint16_t age = (uint16_t)(u16be(ball + 0x3c) + 1);
        ball[0x3c] = (uint8_t)(age >> 8);
        ball[0x3d] = (uint8_t)age;
    }
    return 0;
}
