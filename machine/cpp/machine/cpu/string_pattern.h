#pragma once

#include <array>
#include <string_view>
#include "machine/cpu/builtin_values.h"
#include "machine/cpu/string_pool.h"

namespace bmsx {

// Lua byte patterns for string.find, string.match and the gmatch/gsub search.
// One reusable matcher per CPU; subject and pattern are views of immutable
// string records and capture starts are 0-based subject offsets.
class PatternMatcher {
public:
	explicit PatternMatcher(StringPool& strings) : m_strings(strings) {}

	// string.find (find) and string.match.
	void findOrMatch(BuiltinArgsView args, BuiltinResults& out, bool find);
	// gmatch/gsub step: (subject, pattern, init, anchored, previousEnd). Returns
	// nil, or the 1-based start, the exclusive end, whether every capture
	// closed, and the Lua results of the match with false for an unfinished capture.
	void searchStep(BuiltinArgsView args, BuiltinResults& out);

	static constexpr int MaxCaptures = 32;

private:
	[[noreturn]] void fail(std::string_view message);
	void bind(StringId subject, StringId pattern);
	int itemEnd(int i, int token);
	bool inSet(int c, int i, int close) const;
	bool single(int c, int i, int token, int after) const;
	int matchAt(int at, int i, int level, int depth);
	int search(int first, int patternStart, bool anchored, int previousEnd);
	bool pushCapture(StringId subject, int k, BuiltinResults& out);
	void pushResults(StringId subject, int first, BuiltinResults& out);
	bool hasPattern() const;
	int plainFind(int first) const;

	StringPool& m_strings;
	const unsigned char* m_s = nullptr;
	int m_sLength = 0;
	const unsigned char* m_p = nullptr;
	int m_pLength = 0;
	std::array<int, MaxCaptures> m_starts{};
	std::array<int, MaxCaptures> m_lengths{};
	int m_level = 0;
	int m_end = 0;
};

} // namespace bmsx
