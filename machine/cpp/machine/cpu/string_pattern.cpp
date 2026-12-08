// Lua byte patterns. The matcher keeps the BIOS matcher's structure, depth
// bound and messages; that one was adapted from LuaJIT lib_string.c:
// (C) 2005-2026 Mike Pall, (C) 1994-2008 Lua.org, PUC-Rio.
// License: third_party/luajit/COPYRIGHT.
#include "machine/cpu/string_pattern.h"

#include "machine/cpu/errors.h"
#include "machine/cpu/string_library.h"

namespace bmsx {
namespace {

constexpr int Unfinished = -1;
constexpr int Position = -2;
constexpr int MaxDepth = 200;
constexpr int Escape = 37;
constexpr int Bracket = 91;
constexpr int Caret = 94;

// ASCII class bits and escape masks from LuaJIT lj_char.c and match_class.
constexpr std::array<u8, 256> ByteClasses = [] {
	std::array<u8, 256> classes{
		1, 1, 1, 1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 1, 1,
		1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
		2, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4,
		152, 152, 152, 152, 152, 152, 152, 152, 152, 152, 4, 4, 4, 4, 4, 4,
		4, 176, 176, 176, 176, 176, 176, 160, 160, 160, 160, 160, 160, 160, 160, 160,
		160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 4, 4, 4, 4, 132,
		4, 208, 208, 208, 208, 208, 208, 192, 192, 192, 192, 192, 192, 192, 192, 192,
		192, 192, 192, 192, 192, 192, 192, 192, 192, 192, 192, 4, 4, 4, 4, 1,
	};
	for (size_t i = 128; i < 256; ++i) classes[i] = 128;
	return classes;
}();
constexpr std::array<u8, 32> LetterClasses{
	0, 96, 0, 1, 8, 0, 0, 108, 0, 0, 0, 0, 64, 0, 0, 0,
	4, 0, 0, 2, 0, 32, 0, 104, 16, 0, 0, 0, 0, 0, 0, 0,
};
// ^$*+?.([%-
constexpr std::array<bool, 256> Magic = [] {
	std::array<bool, 256> magic{};
	for (const int code : {94, 36, 42, 43, 63, 46, 40, 91, 37, 45}) magic[static_cast<size_t>(code)] = true;
	return magic;
}();

bool classMatch(int c, int token) {
	if ((token & 0xc0) == 0x40) {
		const int mask = LetterClasses[static_cast<size_t>(token & 31)];
		if (mask != 0) return ((ByteClasses[static_cast<size_t>(c)] & mask) != 0) == ((token & 32) != 0);
		if (token == 122) return c == 0; // %z
		if (token == 90) return c != 0; // %Z
	}
	return c == token;
}

// Like posrelatI: the gap just past the last byte can still match.
i32 startPosition(Value arg, i32 length, const StringPool& strings) {
	if (isNil(arg)) return 1;
	const i32 i = libraryInteger(arg, strings);
	if (i > 0) return i;
	if (i == 0 || i < -length) return 1;
	return length + i + 1;
}

} // namespace

void PatternMatcher::fail(std::string_view message) {
	throw LuaThrownValueError(valueString(m_strings.intern(message)));
}

void PatternMatcher::bind(StringId subject, StringId pattern) {
	const auto s = m_strings.bytes(subject), p = m_strings.bytes(pattern);
	m_s = reinterpret_cast<const unsigned char*>(s.data());
	m_sLength = static_cast<int>(s.size());
	m_p = reinterpret_cast<const unsigned char*>(p.data());
	m_pLength = static_cast<int>(p.size());
}

int PatternMatcher::itemEnd(int i, int token) {
	if (token == Escape) {
		if (i == m_pLength - 1) fail("malformed pattern (ends with %)");
		return i + 2;
	}
	if (token != Bracket) return i + 1;
	i += 1;
	if (i < m_pLength && m_p[i] == Caret) i += 1;
	do { // the first ']' in a set is a member
		if (i >= m_pLength) fail("unfinished pattern set");
		if (m_p[i] == Escape) i += 1;
		i += 1;
	} while (i >= m_pLength || m_p[i] != 93);
	return i + 1;
}

bool PatternMatcher::inSet(int c, int i, int close) const {
	i += 1;
	const bool positive = m_p[i] != Caret;
	if (!positive) i += 1;
	while (i < close) {
		const int token = m_p[i];
		if (token == Escape) {
			if (classMatch(c, m_p[i + 1])) return positive;
			i += 2;
		} else if (i + 2 < close && m_p[i + 1] == 45) {
			if (c >= token && c <= m_p[i + 2]) return positive;
			i += 3;
		} else {
			if (c == token) return positive;
			i += 1;
		}
	}
	return !positive;
}

bool PatternMatcher::single(int c, int i, int token, int after) const {
	if (token == Escape) return classMatch(c, m_p[i + 1]);
	if (token == Bracket) return inSet(c, i, after - 1);
	return token == 46 || token == c;
}

// Returns the exclusive end of a match at `at`, or -1. Only real
// backtracking frames count against the depth, not a literal run.
int PatternMatcher::matchAt(int at, int i, int level, int depth) {
	if (depth == MaxDepth) fail("pattern too complex");
	const unsigned char* s = m_s;
	const unsigned char* p = m_p;
	const int sn = m_sLength, pn = m_pLength;
	while (i < pn) {
		const int token = p[i];
		if (token == 40) { // '('
			if (level == MaxCaptures) fail("too many captures");
			m_starts[static_cast<size_t>(level)] = at;
			if (i + 1 < pn && p[i + 1] == 41) {
				m_lengths[static_cast<size_t>(level)] = Position;
				i += 2;
			} else {
				m_lengths[static_cast<size_t>(level)] = Unfinished;
				i += 1;
			}
			level += 1;
			continue;
		}
		if (token == 41) { // ')'
			int k = level - 1;
			while (k >= 0 && m_lengths[static_cast<size_t>(k)] != Unfinished) k -= 1;
			if (k < 0) fail("invalid pattern capture");
			m_lengths[static_cast<size_t>(k)] = at - m_starts[static_cast<size_t>(k)];
			const int last = matchAt(at, i + 1, level, depth + 1);
			if (last < 0) m_lengths[static_cast<size_t>(k)] = Unfinished;
			return last;
		}
		if (token == 36 && i == pn - 1) {
			if (at != sn) return -1;
			m_level = level;
			return at;
		}
		if (token == Escape && i + 1 < pn) {
			const int command = p[i + 1];
			if (command == 98) { // %bxy
				if (i + 3 >= pn) fail("missing balanced pattern delimiters");
				const int opening = p[i + 2], closing = p[i + 3];
				if (at >= sn || s[at] != opening) return -1;
				int balance = 1;
				do {
					at += 1;
					if (at >= sn) return -1;
					const int c = s[at];
					if (c == closing) balance -= 1;
					else if (c == opening) balance += 1;
				} while (balance != 0);
				at += 1;
				i += 4;
				continue;
			}
			if (command == 102) { // %f[set]
				i += 2;
				if (i >= pn || p[i] != Bracket) fail("missing frontier set");
				const int after = itemEnd(i, Bracket);
				const int previous = at == 0 ? 0 : s[at - 1];
				const int current = at < sn ? s[at] : 0;
				if (inSet(previous, i, after - 1) || !inSet(current, i, after - 1)) return -1;
				i = after;
				continue;
			}
			if (command >= 48 && command <= 57) { // %1 .. %9
				const int k = command - 48;
				if (k == 0 || k > level || m_lengths[static_cast<size_t>(k - 1)] == Unfinished) fail("invalid capture index");
				const int n = m_lengths[static_cast<size_t>(k - 1)];
				if (n == Position || at + n > sn) return -1;
				const int start = m_starts[static_cast<size_t>(k - 1)];
				for (int j = 0; j < n; ++j) if (s[start + j] != s[at + j]) return -1;
				at += n;
				i += 2;
				continue;
			}
		}
		const int after = itemEnd(i, token);
		const int suffix = after < pn ? p[after] : -1;
		const bool matched = at < sn && single(s[at], i, token, after);
		if (suffix == 63) { // ?
			if (matched) {
				const int last = matchAt(at + 1, after + 1, level, depth + 1);
				if (last >= 0) return last;
			}
			i = after + 1;
		} else if (suffix == 42 || suffix == 43) { // * or +
			if (!matched) {
				if (suffix == 43) return -1;
				i = after + 1;
			} else {
				const int first = suffix == 43 ? at + 1 : at;
				at += 1;
				while (at < sn && single(s[at], i, token, after)) at += 1;
				while (at > first) {
					const int last = matchAt(at, after + 1, level, depth + 1);
					if (last >= 0) return last;
					at -= 1;
				}
				i = after + 1;
			}
		} else if (suffix == 45) { // shortest expansion
			while (at < sn) {
				const int last = matchAt(at, after + 1, level, depth + 1);
				if (last >= 0) return last;
				if (!single(s[at], i, token, after)) return -1;
				at += 1;
			}
			i = after + 1;
		} else {
			if (!matched) return -1;
			at += 1;
			i = after;
		}
	}
	m_level = level;
	return at;
}

// The first match at or after `first` (0-based) whose end differs from
// `previousEnd`; -1 if none. An anchored pattern is tried once.
int PatternMatcher::search(int first, int patternStart, bool anchored, int previousEnd) {
	for (int at = first; at <= m_sLength; ++at) {
		const int last = matchAt(at, patternStart, 0, 0);
		if (last >= 0 && last != previousEnd) {
			m_end = last;
			return at;
		}
		if (anchored) break;
	}
	return -1;
}

bool PatternMatcher::pushCapture(StringId subject, int k, BuiltinResults& out) {
	const int n = m_lengths[static_cast<size_t>(k)], start = m_starts[static_cast<size_t>(k)];
	if (n == Unfinished) return false;
	out.push_back(n == Position ? valueInteger(start + 1)
		: valueString(m_strings.internSlice(subject, static_cast<size_t>(start), static_cast<size_t>(n))));
	return true;
}

// Lua results of one match: the captures, or the whole match without any.
void PatternMatcher::pushResults(StringId subject, int first, BuiltinResults& out) {
	if (m_level == 0) {
		out.push_back(valueString(m_strings.internSlice(subject, static_cast<size_t>(first), static_cast<size_t>(m_end - first))));
		return;
	}
	for (int k = 0; k < m_level; ++k) if (!pushCapture(subject, k, out)) fail("unfinished capture");
}

bool PatternMatcher::hasPattern() const {
	for (int i = 0; i < m_pLength; ++i) if (Magic[m_p[i]]) return true;
	return false;
}

int PatternMatcher::plainFind(int first) const {
	const int n = m_pLength;
	if (n == 0) return first;
	const int head = m_p[0];
	for (int at = first; at <= m_sLength - n; ++at) {
		if (m_s[at] != head) continue;
		int i = 1;
		while (i < n && m_s[at + i] == m_p[i]) i += 1;
		if (i == n) return at;
	}
	return -1;
}

void PatternMatcher::findOrMatch(BuiltinArgsView args, BuiltinResults& out, bool find) {
	const StringId subject = libraryString(args[0], m_strings);
	const StringId pattern = libraryString(args[1], m_strings);
	const i32 subjectLength = m_strings.byteLength(subject);
	const i32 start = startPosition(args[2], subjectLength, m_strings);
	if (start > subjectLength + 1) { out.push_back(valueNil()); return; }
	bind(subject, pattern);
	if (find && (isTruthy(args[3]) || !hasPattern())) {
		const int at = plainFind(start - 1);
		if (at < 0) { out.push_back(valueNil()); return; }
		out.push_back(valueInteger(at + 1));
		out.push_back(valueInteger(at + m_pLength));
		return;
	}
	const bool anchored = m_pLength > 0 && m_p[0] == Caret;
	const int first = search(start - 1, anchored ? 1 : 0, anchored, -1);
	if (first < 0) { out.push_back(valueNil()); return; }
	if (!find) { pushResults(subject, first, out); return; }
	out.push_back(valueInteger(first + 1));
	out.push_back(valueInteger(m_end));
	for (int k = 0; k < m_level; ++k) if (!pushCapture(subject, k, out)) fail("unfinished capture");
}

void PatternMatcher::searchStep(BuiltinArgsView args, BuiltinResults& out) {
	const StringId subject = libraryString(args[0], m_strings);
	const StringId pattern = libraryString(args[1], m_strings);
	const i32 init = libraryInteger(args[2], m_strings);
	const bool anchored = isTruthy(args[3]);
	const Value previous = args[4];
	const int previousEnd = isNil(previous) ? -1 : libraryInteger(previous, m_strings) - 1;
	if (init < 1) throw LuaExecutionError(LUA_FAULT_REASON_INVALID_ARGUMENT);
	bind(subject, pattern);
	const int first = search(init - 1, anchored ? 1 : 0, anchored, previousEnd);
	if (first < 0) { out.push_back(valueNil()); return; }
	out.push_back(valueInteger(first + 1));
	out.push_back(valueInteger(m_end + 1));
	if (m_level == 0) {
		out.push_back(valueBool(true));
		out.push_back(valueString(m_strings.internSlice(subject, static_cast<size_t>(first), static_cast<size_t>(m_end - first))));
		return;
	}
	bool complete = true;
	for (int k = 0; k < m_level; ++k) if (m_lengths[static_cast<size_t>(k)] == Unfinished) complete = false;
	out.push_back(valueBool(complete));
	for (int k = 0; k < m_level; ++k) if (!pushCapture(subject, k, out)) out.push_back(valueBool(false));
}

} // namespace bmsx
