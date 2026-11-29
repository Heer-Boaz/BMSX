#pragma once
#include "machine/cpu/thread_record.h"

namespace bmsx::test {
constexpr u32 THREAD_INITIAL_VALUES = 8, THREAD_INITIAL_FRAMES = 2, THREAD_RECORD_KIND = 4;
enum class ThreadStatus : u32 { New, Running, Normal, Suspended, Dead, Failed };
constexpr u32 THREAD_STATUS = 8, THREAD_RESUMER = 12, THREAD_ENTRY = 16, THREAD_ERROR_WORD = 40, THREAD_ERROR_KIND = 44;
}
