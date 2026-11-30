import { ValueMoveKind as M } from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode as O } from '../../../../machine/ts/spec/blua32/opcode';
import { ReturnSource, decodeValueCount } from './ir_opcode';
import { GuestCallRegister as R } from './call_abi';
import type { Instruction } from './optimizer';
import { controlInstruction, emitPhysicalOperand } from './window_instructions';
import { emitOpenTupleEnd, type OpenTupleEnd } from './open_tuple';

// The resolver borrows slots above the incoming header. Its width and target
// come from the same linked BIOS symbol as the resident compiler's emitter.
export class IndirectCallEmitter {
	constructor(private readonly rows: Instruction[], private readonly origin: Instruction) {}

	private op(op: O, a: number, b: number, c = 0): Instruction {
		const row = controlInstruction(this.origin, op, a, b, c);
		this.rows.push(row);
		return row;
	}
	private header(field: R, reg: R, write = false): void {
		this.op(O.KSMI, R.Index, field);
		this.op(O.ADD, R.Index, R.OutgoingWork, R.Index);
		if (write) this.op(O.MOV, R.Index, reg, M.WriteIndexed);
		else this.op(O.MOV, reg, R.Index, M.ReadIndexed);
	}
	private source(): void {
		this.header(R.Count, R.Remaining);
		this.header(R.First, R.Source);
		this.op(O.MOV, R.Index, 0, M.ReadBase);
		this.op(O.SUB, R.Source, R.Source, R.Index);
	}
	private place(requested: number): void {
		if (requested === 1) {
			this.op(O.KNIL, R.Word, 0);
			this.op(O.K0, R.Index, 0);
			this.op(O.ILT, 1, R.Index, R.Remaining);
			this.op(O.MOV, R.Word, R.Source, M.ReadIndexed);
			this.op(O.MOV, R.Destination, R.Word, M.WriteIndexed);
			return;
		}
		const copyEnd = requested < 0 ? R.Limit : R.Index;
		this.op(O.ADD, copyEnd, R.Destination, R.Remaining);
		if (requested >= 0) {
			this.op(O.KSMI, R.Limit, requested);
			this.op(O.ADD, R.Limit, R.Destination, R.Limit);
			this.op(O.ILT, 1, R.Limit, copyEnd);
			this.op(O.MOV, copyEnd, R.Limit);
		}
		this.op(O.K1, R.One, 0);
		const loop = this.rows.length;
		this.op(O.ILT, 0, R.Destination, copyEnd);
		const done = this.op(O.JMP, 0, 0);
		this.op(O.MOV, R.Word, R.Source, M.ReadIndexed);
		this.op(O.ADD, R.Source, R.Source, R.One);
		this.op(O.MOV, R.Destination, R.Word, M.WriteIndexed);
		this.op(O.ADD, R.Destination, R.Destination, R.One);
		this.op(O.JMP, 0, 0).target = loop;
		done.target = this.rows.length;
		if (requested >= 0) {
			this.op(O.KNIL, R.Word, 0);
			const pad = this.rows.length;
			this.op(O.ILT, 0, R.Destination, R.Limit);
			const filled = this.op(O.JMP, 0, 0);
			this.op(O.MOV, R.Destination, R.Word, M.WriteIndexed);
			this.op(O.ADD, R.Destination, R.Destination, R.One);
			this.op(O.JMP, 0, 0).target = pad;
			filled.target = this.rows.length;
		}
	}
	arguments(destination: number, skip: number, requested: number): void {
		this.op(O.MOV, 0, R.ParentBase, M.SetBase);
		this.source();
		if (skip !== 0) {
			this.op(O.KSMI, R.Index, skip);
			this.op(O.ADD, R.Source, R.Source, R.Index);
			this.op(O.SUB, R.Remaining, R.Remaining, R.Index);
			if (requested < 0) {
				this.op(O.K0, R.Word, 0);
				this.op(O.ILT, 1, R.Remaining, R.Word);
				this.op(O.K0, R.Remaining, 0);
			}
		}
		this.op(O.KSMI, R.Destination, destination);
		this.op(O.ADD, R.Destination, R.Destination, R.OutgoingWork);
		this.place(requested);
		if (requested < 0) {
			// The copy ran in the parent's basis. Hand the open end to the next
			// instruction in this window's own Limit slot, relative to its basis.
			this.op(O.SUB, R.Limit, R.Limit, R.OutgoingWork);
			this.op(O.KSMI, R.Index, R.Limit);
			this.op(O.ADD, R.Index, R.Index, R.OutgoingWork);
			this.op(O.MOV, R.Index, R.Limit, M.WriteIndexed);
		}
		this.op(O.MOV, R.Index, 0, M.ReadBase);
		this.op(O.ADD, R.Index, R.Index, R.OutgoingWork);
		this.op(O.MOV, 0, R.Index, M.SetBase);
	}
	/** The open tuple left by `arguments` or `invoke` with open results. */
	static readonly openEnd: OpenTupleEnd = { register: R.Limit };
	ret(row: Instruction, parameters: number, openEnd?: OpenTupleEnd): void {
		const count = decodeValueCount(row.b, -1);
		if (row.c === ReturnSource.ExtraArguments) {
			if (parameters !== 0) {
				this.op(O.KSMI, R.Index, parameters);
				this.op(O.SUB, R.Count, R.Count, R.Index);
				this.op(O.ADD, R.First, R.First, R.Index);
			}
			this.op(O.K0, R.Index, 0);
			this.op(O.ILT, 1, row.a, R.Index);
			const negative = this.op(O.JMP, 0, 0);
			this.op(O.ILE, 1, R.Count, row.a);
			const empty = this.op(O.JMP, 0, 0);
			this.op(O.ADD, R.First, R.First, row.a);
			this.op(O.SUB, R.Count, R.Count, row.a);
			this.op(O.JREG, R.Link, 0);
			negative.target = empty.target = this.rows.length;
			this.op(O.K0, R.Count, 0);
			this.op(O.K0, R.First, 0);
		} else if (count === 0) {
			this.op(O.K0, R.Count, 0);
			this.op(O.K0, R.First, 0);
		} else {
			if (count < 0) emitOpenTupleEnd(this.rows, this.origin, R.Count, openEnd);
			this.op(O.KSMI, R.First, row.a);
			if (count < 0) this.op(O.SUB, R.Count, R.Count, R.First);
			else this.op(O.KSMI, R.Count, count);
			this.op(O.MOV, R.Index, 0, M.ReadBase);
			this.op(O.ADD, R.First, R.First, R.Index);
		}
		this.op(O.JREG, R.Link, 0);
	}
	invoke(base: number, supplied: number, requested: number, transfer: () => number, direct: boolean, readsIncoming: boolean, callerConstant: number, openEnd?: OpenTupleEnd): number {
		const first = base + 1, delta = first + Math.max(supplied, 0);
		if (supplied >= 0) {
			if (readsIncoming) {
				this.op(O.KSMI, R.OutgoingWork, delta);
				this.op(O.KSMI, delta + R.Count, supplied);
			}
			this.op(O.MOV, delta + R.ParentBase, 0, M.ReadBase);
			if (direct && readsIncoming) {
				this.op(O.KSMI, R.Index, first);
				this.op(O.ADD, delta + R.First, delta + R.ParentBase, R.Index);
			}
			// The callable expression below the child basis remains the strong
			// root for the activation; the header itself carries words.
			this.op(O.MOV, delta + R.Closure, base, M.Payload);
			this.op(O.MOV, delta + R.ClosureTag, base, M.Tag);
			emitPhysicalOperand(this.rows, this.origin, delta + R.CallerFunction, -1 - callerConstant);
			this.op(O.MOV, 0, delta, M.AddBase);
		} else {
			emitOpenTupleEnd(this.rows, this.origin, R.OutgoingWork, openEnd);
			this.op(O.KSMI, R.Index, first);
			this.op(O.SUB, R.Remaining, R.OutgoingWork, R.Index);
			this.op(O.MOV, R.Destination, 0, M.ReadBase);
			if (direct) this.op(O.ADD, R.Limit, R.Index, R.Destination);
			this.header(R.Count, R.Remaining, true);
			if (direct) this.header(R.First, R.Limit, true);
			this.op(O.MOV, R.Word, base, M.Payload);
			this.header(R.Closure, R.Word, true);
			this.op(O.MOV, R.Word, base, M.Tag);
			this.header(R.ClosureTag, R.Word, true);
			this.header(R.ParentBase, R.Destination, true);
			emitPhysicalOperand(this.rows, this.origin, R.Word, -1 - callerConstant);
			this.header(R.CallerFunction, R.Word, true);
			this.op(O.ADD, R.Source, R.Destination, R.OutgoingWork);
			this.op(O.MOV, 0, R.Source, M.SetBase);
		}
		const transferWidth = transfer();
		if (supplied >= 0) this.op(O.MOV, 0, -delta, M.AddBase);
		else this.op(O.MOV, 0, R.ParentBase, M.SetBase);
		// Keep every receiving slot below the child header used as scratch.
		if (requested >= 1 && requested <= 3 && requested <= supplied + 1) {
			const source = delta + R.First, threshold = delta + R.Link;
			this.op(O.SUB, source, source, delta + R.ParentBase);
			// The returned range can alias the destinations (forwarded
			// arguments). Initialize one slot at a time, then copy forward.
			for (let result = 0; result < requested; ++result) {
				if (result !== 0) {
					this.op(O.K1, threshold, 0);
					this.op(O.ADD, source, source, threshold);
				}
				if (result === 0) this.op(O.K0, threshold, 0);
				else if (result !== 1) this.op(O.KSMI, threshold, result);
				this.op(O.KNIL, base + result, 0);
				this.op(O.ILT, 1, threshold, delta + R.Count);
				this.op(O.MOV, base + result, source, M.ReadIndexed);
			}
		} else if (requested !== 0) {
			if (supplied < 0) this.source();
			else {
				this.op(O.MOV, R.Remaining, delta + R.Count);
				this.op(O.SUB, R.Source, delta + R.First, delta + R.ParentBase);
			}
			this.op(O.KSMI, R.Destination, base);
			this.place(requested);
		}
		return delta + Math.max(R.FirstLocal, transferWidth);
	}
}
