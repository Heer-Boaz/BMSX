#pragma once
#include "common/types.h"
#include <array>
#include <vector>

namespace bmsx {

struct ApuQueueState {
	u32 time{};
	u32 dest{};
	u32 head{};
	u32 count{};
	u32 taken{};
	u32 purge{};
};

struct ApuTransferState {
	std::array<u32, 48> fifo{};
	u32 head{};
	u32 count{};
	u32 address{};
	u32 mode{};
	u32 remaining{};
	u32 decoder{};
	u32 reserved{};
	u32 stop{};
	std::array<u32, 24> download{};
};

struct ApuEffectsState {
	std::array<u32, 17> registers{};
	u32 headA{};
	u32 headB{};
	u32 phase{};
	std::array<i32, 2> previous{};
	std::array<i32, 4> damped{};
	std::array<i32, 8> writes{};
};

struct ApuVoiceState {
	std::array<u32, 64> words{};
	u32 bank{};
	i64 position{};
	i32 remainder{};
	i32 step{};
	i32 gain{};
	u32 level{};
	u32 stage{};
	u32 reflected{};
	u32 exitLoop{};
	u32 fadeLength{};
	u32 fadeLeft{};
	bool fadeToTarget{};
	u32 fadeStep{};
	u32 fadeRest{};
	u32 fadeError{};
	i32 z1{};
	i32 z2{};
	u32 decoder{};
	u32 nextCode{};
	u32 publishedPos{};
	u32 publishedFrac{};
	u32 publishedEnv{};
	u32 publishedStep{};
	u32 endTag{};
	u32 endTime{};
};

struct AudioDeviceState {
	std::array<u32, 57> registers{};
	ApuQueueState music{};
	ApuQueueState live{};
	std::array<u32, 768> musicWords{};
	std::array<u32, 96> liveWords{};
	ApuTransferState transfer{};
	ApuEffectsState effects{};
	std::array<ApuVoiceState, 32> voices{};
	u32 active{};
	u32 paused{};
	u32 ended{};
	u32 marked{};
	u32 late{};
	u32 alarmArmed{};
	u32 dac{};
	i64 sampleCarry{};
	i64 sampleSequence{};
	u32 apuFaultCode{};
	u32 apuFaultDetail{};
	u32 raised{};
	u32 newEnd{};
	u32 newMark{};
};

struct AudioControllerState : AudioDeviceState {
	std::vector<u8> sampleRam;
};

} // namespace bmsx
