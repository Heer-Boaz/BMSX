#pragma once

#include "machine/cpu/execution_image.h"
#include "machine/cpu/jit/runtime/exit_trace.h"
#include "machine/cpu/jit/runtime/gate_profile.h"
#include "machine/devices/system/debug_transmit.h"
#include <array>
#include <cstdio>
#include <map>
#include <string>
#include <string_view>
#include <tuple>

namespace bmsx::diagnostics {
constexpr const char* routes[] = {"gate", "transfer", "builtin"};
constexpr const char* reasons[] = {"semantic", "no-page", "no-entry", "credit", "collector", "guard-replay", "hot-side",
	"device", "parked", "signal", "depth", "halted", "no-frame", "no-image", "unaligned", "no-directory", "fault",
	"entry-window", "entry-result-window", "thread-stack", "retained-frame-depth", "halt-depth",
	"entry-captures", "entry-tag", "entry-alignment"};
constexpr const char* returns[] = {"-", "credit", "bank", "no-caller", "image", "protected", "completion", "depth", "window"};
constexpr const char* sideStates[] = {"-", "cold-snapshot", "start-recording", "tries-spent", "family-full", "recorder-busy", "worker-pending", "already-linked", "no-credit"};
constexpr const char* selectors[] = {
#define BC(name) #name,
#define OP(name) #name,
#include "spec/blua32/bytecode_list.inl"
#include "machine/cpu/dispatch_op_list.inl"
#undef OP
#undef BC
};
struct Counts { i64 cycles = 0; u64 issues = 0, episodes = 0; };
struct SideCost { i64 cycles = 0; u64 stops = 0; };
using Edge = std::tuple<u32, u32, u32, NativeBlockExit, NativeExitRoute, NativeStopReason, NativeReturnCheck, bool>;

struct Census : NativeTraceObserver {
	FILE* output;
	SystemDebugTransmit* serial;
	const std::string from, until;
	bool active, done = false;
	int tick = -1;
	Edge edge{};
	using Resume = std::tuple<u32, u8, u8, bool, bool, bool>;
	Resume first{};
	bool entered = false, initial = true;
	std::array<i64, 3> tiers{};
	std::map<std::tuple<bool, Edge, u32, u32, u8, bool>, Counts> work;
	std::map<Edge, u64> stops;
	NativeSideStatus side = NativeSideStatus::None;
	std::map<std::tuple<bool, Edge, NativeSideStatus>, SideCost> sideWork;
	// Unlike tails (first scalar PC), this samples the state at EVERY issue.
	std::map<std::tuple<bool, Edge, u8, u8>, i64> dispatchWork;
	std::map<std::tuple<bool, Edge, u32, std::string_view>, u64> paths;
	std::string_view publicDecision = "not-offered";
	std::map<std::tuple<bool, Edge, Resume, std::string_view>, Counts> tails;
	Census(FILE* output, SystemDebugTransmit* serial, const char* from, const char* until)
		: output(output), serial(serial), from(from), until(until), active(this->from.empty()) {}

	void drain() {
		while (serial->availableByteCount()) {
			std::string line;
			for (u8 c; (c = serial->readByte()) != '\n';) line.push_back(static_cast<char>(c));
			flush(); // Close the cost interval on the issuing instruction, even mid-tick.
			std::fprintf(output, "M\t%d\t%s\n", tick, line.c_str());
			const auto name = line.substr(0, line.find_first_of("\t "));
			if (!active && !done && !from.empty() && name == from) { active = true; entered = false; }
			if (active && !until.empty() && name == until) { done = true; active = false; }
		}
	}
	void debit(NativeTraceTier tier, u32 pc, u8 op, int cost, u8 dispatch, u8 context, bool warmEntry, bool emittable) override {
		if (active) {
			tiers[u8(tier)] += cost;
			if (tier == NativeTraceTier::Scalar) {
				if (!entered) first = {pc, op, dispatch, bool(context & ScalarRecording), warmEntry, emittable};
				dispatchWork[{initial, edge, context, dispatch < BC_COUNT ? u8(0) : dispatch}] += cost;
				auto& w = work[{initial,edge,std::get<0>(first),pc,op,emittable}]; w.cycles += cost; ++w.issues;
				auto& t = tails[{initial,edge,first,publicDecision}]; t.cycles += cost; ++t.issues;
				sideWork[{initial, edge, side}].cycles += cost;
				if (!entered) { ++t.episodes; entered = true; }
			}
		}
		if (serial && serial->availableByteCount()) drain();
	}
	void stopped(const NativeExitWitness& w) override {
		edge = {w.site, w.target, w.guardRoot, w.kind, w.route, w.reason, w.returnCheck, w.credit > 0};
		initial = false; entered = false;
		side = w.side;
		// A guard can already have made the decision at its private snapshot.
		// Replace it only if the materialized public receiver was actually visited.
		publicDecision = side == NativeSideStatus::None ? "not-offered" : sideStates[u8(side)];
		if (active) ++stops[edge];
		if (active) ++sideWork[{false, edge, side}].stops;
	}
	void continuation(const char* decision) override { publicDecision = decision; }
	void scalarPath(u32 pc, const char* outcome) override {
		if (active) ++paths[{initial, edge, pc, outcome}];
	}
	void body(u32 root, u32 pc, unsigned words, const char* entry) override {
		if (!done) std::fprintf(output, "P\t%d\t%x\t%x\t%u\t%s\n", tick, root, pc, words, entry);
	}
	void recording(const char* event, u32 root, u32 pc, u32 parent, unsigned rows, const char* outcome) override {
		if (!done) std::fprintf(output, "R\t%d\t%s\t%x\t%x\t%x\t%u\t%s\n", tick, event, root, pc, parent, rows, outcome);
	}
	void printEdge(const Edge& edge) {
		const auto [pc,target,guard,kind,route,why,check,funded] = edge;
		std::fprintf(output, "\t%x\t%x\t%x\t%s\t%s\t%s\t%s\t%d", pc, target, guard,
			NATIVE_GATE_EXIT_NAMES[size_t(kind)], routes[u8(route)], reasons[u8(why)], returns[u8(check)], funded);
	}
	// Bound collection memory by one logical tick, not by trace duration.
	void flush() {
		for (const auto& [key,v] : work) {
			const auto& [initial, e, resume, pc, op, emittable] = key;
			std::fprintf(output, "W\t%d", initial); printEdge(e);
			std::fprintf(output, "\t%x\t%x\t%s\t%d\t%lld\t%llu\n", resume, pc, selectors[op], emittable, (long long)v.cycles, (unsigned long long)v.issues);
		}
		for (const auto& [e,n] : stops) { std::fprintf(output, "E"); printEdge(e); std::fprintf(output, "\t%llu\n", (unsigned long long)n); }
		for (const auto& [key,v] : sideWork) {
			const auto& [initial, e, side] = key;
			std::fprintf(output, "S\t%d", initial); printEdge(e);
			std::fprintf(output, "\t%s\t%llu\t%lld\n", sideStates[u8(side)], (unsigned long long)v.stops, (long long)v.cycles);
		}
		for (const auto& [key, cycles] : dispatchWork) {
			const auto& [initial, e, context, dispatch] = key;
			std::fprintf(output, "D\t%d", initial); printEdge(e);
			std::fprintf(output, "\t%u\t%s\t%lld\n", unsigned(context), dispatch ? selectors[dispatch] : "guest-op", (long long)cycles);
		}
		for (const auto& [key,v] : tails) {
			const auto& [initial,e,resume,decision] = key; const auto [pc,op,selector,recording,entry,emittable] = resume;
			std::fprintf(output, "T\t%d", initial); printEdge(e); std::fprintf(output, "\t%x\t%lld\t%llu\t%llu\t%s\t%s\t%d\t%d\t%d\n", pc,
				(long long)v.cycles, (unsigned long long)v.issues, (unsigned long long)v.episodes, selectors[op], selectors[selector], recording, entry, emittable);
			std::fprintf(output, "U\t%d", initial); printEdge(e); std::fprintf(output, "\t%x\t%s\t%llu\t%lld\n", pc, decision.data(),
				(unsigned long long)v.episodes, (long long)v.cycles);
		}
		for (const auto& [key, count] : paths) {
			const auto& [initial, e, pc, outcome] = key;
			std::fprintf(output, "O\t%d", initial); printEdge(e);
			std::fprintf(output, "\t%x\t%s\t%llu\n", pc, outcome.data(), (unsigned long long)count);
		}
		work.clear(); stops.clear(); tails.clear(); paths.clear(); dispatchWork.clear(); sideWork.clear();
	}

	void finish() {
		flush();
		std::fprintf(output, "G\t%lld\t%lld\t%lld\n", (long long)tiers[1], (long long)tiers[2], (long long)tiers[0]);
	}
};
} // namespace bmsx::diagnostics
