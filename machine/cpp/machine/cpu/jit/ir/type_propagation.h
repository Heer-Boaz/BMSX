#pragma once

#include <optional>
#include <span>
#include <vector>
#include "machine/cpu/jit/compilation_input.h"
#include "machine/cpu/jit/ir/value_flow.h"

namespace bmsx {

struct NativeInstruction;
struct NativeIrBlock;
class NativeRegisterUses;

// Facts follow captured values on the successful path, independently of
// slot assignment and spills. Entry facts require an explicit admission proof.
class NativeTypePropagation {
public:
	void specializeRegion(std::span<NativeIrBlock> blocks,
		const NativeRegisterUses& uses, std::vector<NativeSlotType>& imports,
		std::span<const NativeImageConstant> constants, bool observesArithmetic);
private:
	struct Transfer;
	struct Fact {
		ValueTag tag = ValueTag::Nil;
		u32 assumption = 0;
	};
	struct Parameter { NativeValueRef lane; ValueTag tag; };
	struct Assumption {
		Parameter type;
		u32 firstDependency = 0;
		bool required = false;
	};
	struct Dependency { u32 source, next; };
	struct Candidate {
		NativeValueRef lane;
		// A missing tag records a conflicting offer, which never narrows again.
		std::optional<ValueTag> tag;
	};
	struct Incoming {
		std::vector<Candidate> types;
		size_t first = 0, count = 0;
		bool queued = false;
	};

	using Type = std::optional<Fact>;
	Type type(NativeValueId value) const;
	void define(NativeValueId value, Fact fact);
	void define(NativeValueId value, ValueTag tag) { define(value, Fact{tag}); }
	void require(Type type);
	void specialize(NativeIrBlock&, std::span<const NativeImageConstant> constants,
		bool observesArithmetic, size_t noSuccessor, size_t first = 0, size_t count = 0);
	bool transferBlock(NativeIrBlock&, std::span<const NativeImageConstant> constants,
		bool observesArithmetic, size_t noSuccessor, bool commit);

	struct Binding { NativeValueId value; Fact fact; };
	std::vector<Binding> m_facts;
	std::vector<Assumption> m_assumptions;
	std::vector<Dependency> m_dependencies;
	std::vector<Incoming> m_incoming;
	std::vector<size_t> m_worklist;
};

} // namespace bmsx
