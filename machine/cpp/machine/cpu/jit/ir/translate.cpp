#include "machine/cpu/jit/ir/region.h"

#include "machine/cpu/decoded_instruction.h"
#include "spec/blua32/cop0.h"

namespace bmsx {

NativeOperation translateNativeOperation(const DecodedInstruction& instruction) {
	const auto op = static_cast<OpCode>(instruction.op);
	const auto a = instruction.a;
	const auto b = instruction.b, c = instruction.c;
	switch (op) {
	case OpCode::MOV:
		switch (static_cast<ValueMoveKind>(c)) {
		case ValueMoveKind::Copy: case ValueMoveKind::FloatFromBits:
		case ValueMoveKind::Tag: case ValueMoveKind::Payload:
			return NativeMove{a, b, static_cast<ValueMoveKind>(c)};
		case ValueMoveKind::ReadIndexed: case ValueMoveKind::WriteIndexed:
		case ValueMoveKind::ReadBase: case ValueMoveKind::SetBase: case ValueMoveKind::AddBase:
			return NativeWindowMove{a, static_cast<u16>(b), static_cast<ValueMoveKind>(c)};
		}
		return NativeReplay{};

	case OpCode::LOADNIL: return NativeClearSlots{a, static_cast<u16>(b)};
	case OpCode::LOADK: return NativeConstantLoad{a, instruction.bx()};
	case OpCode::KNIL: return NativeLiteral{a, valueInteger(0)};
	case OpCode::KFALSE: return NativeLiteral{a, valueInteger(0)};
	case OpCode::KTRUE: return NativeLiteral{a, valueInteger(1)};
	case OpCode::K0: return NativeLiteral{a, valueInteger(0)};
	case OpCode::K1: return NativeLiteral{a, valueInteger(1)};
	case OpCode::KSMI: return NativeLiteral{a, valueInteger(instruction.sbx())};
	case OpCode::LOADKR: return NativePoolRead{a, static_cast<u16>(b)};
	case OpCode::MFC0: case OpCode::MTC0: {
		const bool implemented = cop0FieldImplemented(b);
		const auto mode = op == OpCode::MFC0
			? !implemented ? NativeControlMode::ReadFault : cop0ReadAsZero(b) ? NativeControlMode::ReadZero : NativeControlMode::ReadWord
			: !implemented || cop0WriteRetiresControl(b) ? NativeControlMode::WriteSemantic
			: (b == COP0_EPC || b == COP0_EDOMAIN || (b >= COP0_EBASIS && b <= COP0_ECAPACITY)) ? NativeControlMode::WriteWord : NativeControlMode::ConsumeWord;
		const bool privileged = (op == OpCode::MTC0 || !cop0UserReadable(b));
		return NativeControlAccess{a, static_cast<u16>(b), mode, privileged};
	}
	case OpCode::STORE_PAIR: return NativeMemoryAccess{a, b, 0, MemoryAccessKind::Word, NativeMemoryMode::StorePair, 2};
	case OpCode::LOAD_PAIR: return NativeMemoryAccess{a, b, 0, MemoryAccessKind::Word, NativeMemoryMode::LoadPair, 2};
	case OpCode::LOAD_MEM: case OpCode::LOAD_MEM_D:
		return NativeMemoryAccess{a, b, static_cast<u8>(op == OpCode::LOAD_MEM_D ? instruction.bx() : 0u),
			static_cast<MemoryAccessKind>(c), NativeMemoryMode::Load, 0};
	case OpCode::STORE_MEM: case OpCode::STORE_MEM_D:
		return NativeMemoryAccess{a, b, static_cast<u8>(op == OpCode::STORE_MEM_D ? instruction.bx() : 0u),
			static_cast<MemoryAccessKind>(c), NativeMemoryMode::Store, 0};
	case OpCode::STORE_MEM_WORDS: case OpCode::STORE_MEM_WORDS_D:
		return NativeMemoryAccess{a, b, static_cast<u8>(op == OpCode::STORE_MEM_WORDS_D ? instruction.bx() : 0u),
			MemoryAccessKind::Word, NativeMemoryMode::StoreWords, static_cast<u16>(c)};
	case OpCode::ADD: case OpCode::SUB: case OpCode::MUL:
	case OpCode::BAND: case OpCode::BOR: case OpCode::BXOR: case OpCode::SHL: case OpCode::SHR:
	case OpCode::MOD: case OpCode::FLOORDIV: case OpCode::UDIV: case OpCode::UMOD: case OpCode::MULHU:
	case OpCode::FADD: case OpCode::FSUB: case OpCode::FMUL: case OpCode::FDIV:
		return NativeWordArithmetic{a, b, c, op};
	case OpCode::FNEG: case OpCode::ITOF: case OpCode::FTOI: case OpCode::UTOF: case OpCode::FTOU: case OpCode::BNOT:
		return NativeWordArithmetic{a, b, NATIVE_NO_OPERAND, op};
	case OpCode::JMP: return NativeJump{instruction.bx()};
	case OpCode::JAL: return NativeJump{instruction.bx(), static_cast<NativeValueRef>(a)};
	case OpCode::JREG:
		return NativeRegisterJump{{a, c == static_cast<int>(RegisterJumpMode::Link) ? b : NATIVE_NO_OPERAND}};
	case OpCode::IEQ: case OpCode::ILT: case OpCode::ILE: case OpCode::LTU: case OpCode::LEU:
		return NativeComparison{b, c, op, a == 0};
	case OpCode::FEQ: case OpCode::FLT: case OpCode::FLE:
		return NativeComparison{b, c, op, a == 0};
	case OpCode::HALT: return NativeHalt{};
	case OpCode::SVC: return NativeSupervisorCall{{a, static_cast<u16>(b)}};
	case OpCode::RFE: return NativeExceptionReturn{};
	default:
		return NativeReplay{};
	}
}

} // namespace bmsx
