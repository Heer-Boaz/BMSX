import { ValueMoveKind as M } from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode as O } from '../../../../machine/ts/spec/blua32/opcode';
import type { WordFrame, WordLanes } from './optimizer/word_frame';
import { SsaValueType, WordValueWidth } from './optimizer/value_types';
import { emitDirectTuple, emitWordTuple, emitWordValuePair } from './word_values';
import { ReturnSource, decodeValueCount } from './ir_opcode';
import { WordCallRegister as R } from './call_abi';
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
	/** Source and Destination are offsets in the current backing window.
	 * Remaining is a word count. Zero padding writes canonical nil pairs. */
	private place(requested: number): void {
		const copyEnd = requested < 0 ? R.Limit : R.Index;
		this.op(O.ADD, copyEnd, R.Destination, R.Remaining);
		if (requested >= 0) {
			this.op(O.KSMI, R.Limit, 2 * requested);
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
			this.op(O.K0, R.Word, 0);
			const pad = this.rows.length;
			this.op(O.ILT, 0, R.Destination, R.Limit);
			const filled = this.op(O.JMP, 0, 0);
			this.op(O.MOV, R.Destination, R.Word, M.WriteIndexed);
			this.op(O.ADD, R.Destination, R.Destination, R.One);
			this.op(O.JMP, 0, 0).target = pad;
			filled.target = this.rows.length;
		}
	}
	/** Normalize the dense incoming vector before the first local definition.
	 * The final extent is supplied by window layout, after call widths settle. */
	enter(formals: number, vararg: boolean, minimumSupplied = 0, inlineExtras = false): Instruction | undefined {
		const firstExtra = R.FirstLocal + 2 * formals;
		let extent: Instruction | undefined;
		if (vararg) {
			const lane = this.op(O.KSMI, R.ExtraLane, inlineExtras ? firstExtra : 0);
			if (!inlineExtras) extent = lane;
			this.op(O.KSMI, R.Index, formals);
			this.op(O.SUB, R.ExtraCount, R.Count, R.Index);
			this.op(O.K0, R.Word, 0);
			this.op(O.ILT, 1, R.ExtraCount, R.Word);
			this.op(O.K0, R.ExtraCount, 0);
			if (!inlineExtras) {
				this.op(O.ADD, R.Remaining, R.ExtraCount, R.ExtraCount);
				this.op(O.KSMI, R.Index, firstExtra);
				this.op(O.ADD, R.Source, R.Index, R.Remaining);
				this.op(O.ADD, R.Destination, R.ExtraLane, R.Remaining);
				this.copyBackward();
			}
		}
		// Home addresses are fixed. Only the suffix length is dynamic.
		// Direct stores keep the link and all other header words untouched.
		const full: Instruction[] = [];
		for (let n = formals; n > minimumSupplied; --n) {
			this.op(O.KSMI, R.Index, n);
			this.op(O.ILT, 0, R.Count, R.Index);
			full.push(this.op(O.JMP, 0, 0));
			this.op(O.K0, R.FirstLocal + 2 * (n - 1), 0);
			this.op(O.K0, R.FirstLocal + 2 * (n - 1) + 1, 0);
		}
		for (const jump of full) jump.target = this.rows.length;
		return extent;
	}

	returnInlineExtras(formals: number, bound: number): void {
		// The full bounded span belongs to this activation. Only Count
		// payload/tag pairs are returned; the remainder is dead caller scratch.
		if (formals !== 0) for (let lane = 0; lane < 2 * bound; ++lane)
			this.op(O.MOV, R.FirstLocal + lane, R.FirstLocal + 2 * formals + lane);
		this.op(O.MOV, R.Count, R.ExtraCount);
		this.op(O.JREG, R.Link, 0);
	}

	arguments(destination: number, requested: number, inlineFirst?: number, bound?: number): void {
		if (inlineFirst !== undefined && requested >= 0) {
			const copied = Math.min(requested, bound!);
			for (let n = 0; n < copied; ++n) {
				const dst = destination + 2 * n, src = inlineFirst + 2 * n;
				this.op(O.KSMI, R.Index, n);
				this.op(O.ILT, 0, R.Index, R.ExtraCount);
				const absent = this.op(O.JMP, 0, 0);
				this.op(O.MOV, dst, src);
				this.op(O.MOV, dst + 1, src + 1);
				const done = this.op(O.JMP, 0, 0);
				absent.target = this.rows.length;
				this.op(O.K0, dst, 0);
				this.op(O.K0, dst + 1, 0);
				done.target = this.rows.length;
			}
			for (let n = 2 * copied; n < 2 * requested; ++n) this.op(O.K0, destination + n, 0);
			return;
		}
		this.op(O.MOV, R.Source, R.ExtraLane);
		this.op(O.ADD, R.Remaining, R.ExtraCount, R.ExtraCount);
		this.op(O.KSMI, R.Destination, destination);
		this.place(requested);
	}

	/** Move an already evaluated open pair vector higher in the caller
	 * window. Its end is dynamic and can cross the future child header.
	 * Copy backward before writing *any* field of that header. */
	placeOpenArguments(first: number, destination: number, end: OpenTupleEnd): void {
		emitOpenTupleEnd(this.rows, this.origin, R.Source, end);
		this.op(O.KSMI, R.Index, destination - first);
		this.op(O.ADD, R.Limit, R.Source, R.Index);
		this.op(O.MOV, R.Destination, R.Limit);
		this.op(O.KSMI, R.Index, first);
		this.copyBackward();
	}

	private copyBackward(): void {
		this.op(O.K1, R.One, 0);
		const loop = this.rows.length;
		this.op(O.ILT, 0, R.Index, R.Source);
		const done = this.op(O.JMP, 0, 0);
		this.op(O.SUB, R.Source, R.Source, R.One);
		this.op(O.SUB, R.Destination, R.Destination, R.One);
		this.op(O.MOV, R.Word, R.Source, M.ReadIndexed);
		this.op(O.MOV, R.Destination, R.Word, M.WriteIndexed);
		this.op(O.JMP, 0, 0).target = loop;
		done.target = this.rows.length;
	}

	static readonly openEnd: OpenTupleEnd = { register: R.Limit };

	ret(row: Instruction, openEnd?: OpenTupleEnd): void {
		const count = decodeValueCount(row.b, openEnd && 'constant' in openEnd ? (openEnd.constant - row.a) >> 1 : -1);
		if (row.c === ReturnSource.ExtraArguments) {
			this.op(O.MOV, R.Source, R.ExtraLane);
			this.op(O.K0, R.Count, 0);
			this.op(O.K0, R.Index, 0);
			this.op(O.ILT, 1, row.a, R.Index);
			const negative = this.op(O.JMP, 0, 0);
			this.op(O.ILE, 1, R.ExtraCount, row.a);
			const beyond = this.op(O.JMP, 0, 0);
			this.op(O.ADD, R.Index, row.a, row.a);
			this.op(O.ADD, R.Source, R.Source, R.Index);
			this.op(O.SUB, R.Count, R.ExtraCount, row.a);
			negative.target = beyond.target = this.rows.length;
		} else if (count >= 0) {
			this.op(O.KSMI, R.Count, count);
			if (row.a !== R.FirstLocal) for (let lane = 0; lane < 2 * count; ++lane)
				this.op(O.MOV, R.FirstLocal + lane, row.a + lane);
			this.op(O.JREG, R.Link, 0);
			return;
		} else {
			emitOpenTupleEnd(this.rows, this.origin, R.Count, openEnd);
			this.op(O.KSMI, R.Source, row.a);
			this.op(O.SUB, R.Count, R.Count, R.Source);
			this.op(O.K1, R.One, 0);
			this.op(O.SHR, R.Count, R.Count, R.One);
		}
		this.op(O.ADD, R.Remaining, R.Count, R.Count);
		this.op(O.KSMI, R.Destination, R.FirstLocal);
		this.place(-1);
		this.op(O.JREG, R.Link, 0);
	}

	private receiveScalar(frame: WordFrame, slot: number, type: SsaValueType, source: number, destination: number, requested: number): void {
		// A dynamic consumer materializes the known result directly
		// in its own pair vector, including canonical nil padding.
		if (requested !== 0) {
			const width = frame.widths[slot];
			if (width === WordValueWidth.Pair)
				emitWordValuePair(this.rows, this.origin, destination,
					{ slot: source, width: WordValueWidth.Single }, type, frame.scratch.word);
			else if (width === WordValueWidth.Single && destination !== source)
				this.op(O.MOV, destination, source);
			for (let i = 1; i < requested; ++i) {
				const lane = frame.bases[slot + i];
				const width = frame.widths[slot + i];
				for (let w = 0; w < width; ++w) this.op(O.K0, lane + w, 0);
			}
			if (requested < 0) this.op(O.KSMI, R.Limit, destination + 2);
		}
	}

	/** A variadic parent owns its tail until its last use. Build the
	 * child above that tail, through the indexed register datapath. */
	invokeAboveTuple(frame: WordFrame, callable: number, destination: number, supplied: number, requested: number,
		transfer: () => number, callerConstant: number, end?: OpenTupleEnd, formals?: WordFrame, forwardOpen = false): number {
		this.op(O.ADD, R.OutgoingWork, R.ExtraCount, R.ExtraCount);
		this.op(O.ADD, R.OutgoingWork, R.ExtraLane, R.OutgoingWork);
		if (supplied < 0) {
			const first = frame.bases[callable + 1];
			const suffix = end && 'register' in end ? end.suffix : undefined;
			if (suffix) this.op(O.MOV, R.Index, suffix.startRegister);
			else this.op(O.KSMI, R.Index, first);
			emitOpenTupleEnd(this.rows, this.origin, R.Source, end);
			this.op(O.ILT, 1, R.OutgoingWork, R.Source);
			this.op(O.MOV, R.OutgoingWork, R.Source);
			this.op(O.SUB, R.Remaining, R.Source, R.Index);
			const prefix = suffix ? suffix.home - first : 0;
			if (prefix) {
				this.op(O.KSMI, R.Word, prefix);
				this.op(O.ADD, R.Remaining, R.Remaining, R.Word);
			}
			this.op(O.KSMI, R.Destination, R.FirstLocal);
			this.op(O.ADD, R.Destination, R.OutgoingWork, R.Destination);
			this.op(O.ADD, R.Destination, R.Destination, R.Remaining);
			this.copyBackward();
			if (prefix) {
				this.op(O.KSMI, R.Source, first + prefix);
				this.op(O.KSMI, R.Index, first);
				this.copyBackward();
			}
			this.op(O.SHR, R.Remaining, R.Remaining, R.One);
		} else this.op(O.KSMI, R.Remaining, supplied);
		const at = (lane: number) => {
			this.op(O.KSMI, R.Index, lane);
			this.op(O.ADD, R.Destination, R.OutgoingWork, R.Index);
		};
		const write = (reg: number) => this.op(O.MOV, R.Destination, reg, M.WriteIndexed);
		const pair = (slot: number) => {
			emitWordValuePair(this.rows, this.origin, R.Source, { slot: frame.bases[slot], width: frame.widths[slot] },
				frame.homeTypes[slot], R.Word);
			// Source+1 is Destination; keep the indexed cursor in Index.
			this.op(O.MOV, R.Index, R.Source, M.WriteIndexed);
			this.op(O.ADD, R.Index, R.Index, R.One);
			this.op(O.MOV, R.Index, R.Source + 1, M.WriteIndexed);
			this.op(O.ADD, R.Index, R.Index, R.One);
		};
		at(R.Count); write(R.Remaining);
		at(R.FrameDelta); write(R.OutgoingWork);
		at(R.CallerFunction);
		emitPhysicalOperand(this.rows, this.origin, R.Word, -1 - callerConstant);
		write(R.Word);
		this.op(O.K1, R.One, 0);
		this.op(O.KSMI, R.Index, R.Callable);
		this.op(O.ADD, R.Index, R.OutgoingWork, R.Index);
		pair(callable);
		if (formals !== undefined) {
			// The child base is dynamic, but offsets and wire widths are
			// exactly those assigned by the target production allocator.
			for (let i = 0; i < formals.formalCount; ++i) {
				const width = formals.widths[i];
				if (width === WordValueWidth.NoWord) continue;
				this.op(O.KSMI, R.Index, formals.bases[i]);
				this.op(O.ADD, R.Index, R.OutgoingWork, R.Index);
				const slot = callable + 1 + i;
				if (i >= supplied) {
					this.op(O.K0, R.Word, 0);
					this.op(O.MOV, R.Index, R.Word, M.WriteIndexed);
					if (width === WordValueWidth.Pair) {
						this.op(O.ADD, R.Index, R.Index, R.One);
						this.op(O.MOV, R.Index, R.Word, M.WriteIndexed);
					}
				} else if (width === WordValueWidth.Pair) pair(slot);
				else {
					let source = frame.bases[slot];
					if (formals.homeTypes[i] === SsaValueType.Boolean && frame.widths[slot] === WordValueWidth.Pair) {
						this.op(O.SUB, R.Word, source + 1, R.One);
						source = R.Word;
					}
					this.op(O.MOV, R.Index, source, M.WriteIndexed);
				}
			}
		} else if (supplied > 0) {
			this.op(O.KSMI, R.Index, R.FirstLocal);
			this.op(O.ADD, R.Index, R.OutgoingWork, R.Index);
			for (let i = 1; i <= supplied; ++i) pair(callable + i);
		}
		this.op(O.MOV, R.Word, 0, M.ReadBase);
		this.op(O.ADD, R.Word, R.Word, R.OutgoingWork);
		this.op(O.MOV, 0, R.Word, M.SetBase);
		let width = transfer();
		const wire = formals?.resultWire;
		if (wire && requested < 0) {
			// Still in the retired child window: expand only the prefix
			// consumed by the caller. Never touch its unwind fields.
			const copied = wire.widths.length;
			emitWordTuple(this.rows, this.origin, wire, 0, R.FirstLocal, copied, R.Count);
			this.op(O.KSMI, R.Count, copied);
			width = Math.max(width, R.FirstLocal + 2 * copied);
		}
		// The compact return can occupy Word. Only borrow a header lane
		// below every result before switching back to the parent.
		this.op(O.MOV, R.ExtraLane, 0, M.ReadBase);
		this.op(O.SUB, R.ExtraLane, R.ExtraLane, R.FrameDelta);
		this.op(O.MOV, 0, R.ExtraLane, M.SetBase);
		if (wire && requested > 0) {
			for (let i = 0; i < requested; ++i) {
				const slot = callable + i, lane = frame.bases[slot];
				const width = frame.widths[slot];
				if (!width) continue;
				if (i >= wire.widths.length || !wire.widths[i]) {
					for (let w = 0; w < width; ++w) this.op(O.K0, lane + w, 0);
				} else if (wire.widths[i] === WordValueWidth.Pair) {
					for (let w = 0; w < width; ++w) {
						at(wire.bases[i] + w);
						this.op(O.MOV, lane + w, R.Destination, M.ReadIndexed);
					}
				} else {
					at(wire.bases[i]);
					this.op(O.MOV, R.Source, R.Destination, M.ReadIndexed);
					this.receiveScalar(frame, slot, wire.homeTypes[i], R.Source, lane, 1);
				}
			}
		} else if (requested !== 0 && formals?.scalarResult !== undefined) {
			at(R.Count);
			this.op(O.MOV, R.Source, R.Destination, M.ReadIndexed);
			this.receiveScalar(frame, callable, formals.scalarResult, R.Source, destination, requested);
		} else if (requested !== 0) {
			at(R.Count);
			this.op(O.MOV, R.Remaining, R.Destination, M.ReadIndexed);
			this.op(O.ADD, R.Remaining, R.Remaining, R.Remaining);
			this.op(O.KSMI, R.Source, R.FirstLocal);
			this.op(O.ADD, R.Source, R.OutgoingWork, R.Source);
			if (forwardOpen) {
				// The adjacent call borrows this retired child vector. Do not
				// write an unbounded result over the parent's incoming extras.
				this.op(O.ADD, R.Limit, R.Source, R.Remaining);
			} else {
				this.op(O.KSMI, R.Destination, destination);
				this.place(requested);
			}
		}
		return width;
	}

	invoke(base: number, destination: number, supplied: number, requested: number, transfer: () => number, callerConstant: number, openEnd?: OpenTupleEnd, fixedResults?: number, argumentEnd = supplied > 0 ? R.FirstLocal + 2 * supplied : 0, index: number = R.Index, result?: { type: SsaValueType; frame: WordFrame; slot: number }, wire?: WordLanes, receiver?: { frame: WordFrame; slot: number }): number {
		// The caller evaluates the callable and arguments in this child
		// window before transferring. Opening the window never moves them.
		const first = base + R.FirstLocal;
		if (supplied >= 0) this.op(O.KSMI, base + R.Count, supplied);
		else {
			emitOpenTupleEnd(this.rows, this.origin, R.Remaining, openEnd);
			this.op(O.KSMI, index, first);
			this.op(O.SUB, R.Remaining, R.Remaining, index);
			this.op(O.K1, R.One, 0);
			this.op(O.SHR, base + R.Count, R.Remaining, R.One);
		}
		this.op(O.KSMI, base + R.FrameDelta, base);
		emitPhysicalOperand(this.rows, this.origin, base + R.CallerFunction, -1 - callerConstant);
		this.op(O.MOV, 0, base, M.AddBase);
		const transferWidth = transfer();
		this.op(O.MOV, 0, -base, M.AddBase);
		if (result !== undefined) {
			const { frame, slot, type } = result;
			this.receiveScalar(frame, slot, type, base + R.Count, destination, requested);
			return Math.max(base + Math.max(R.CallerFunction + 1, argumentEnd, transferWidth),
				requested < 0 ? destination + 2 : requested === 0 ? 0 : frame.bases[slot + requested - 1] + frame.widths[slot + requested - 1]);
		}
		if (wire) {
			const wanted = requested < 0 ? wire.widths.length : requested, copied = Math.min(wanted, wire.widths.length);
			if (receiver && requested > 0) {
				const { frame, slot } = receiver;
				emitDirectTuple(this.rows, this.origin, wire, 0, frame, 0, copied, wanted, index, base, slot);
				return Math.max(base + Math.max(R.CallerFunction + 1, argumentEnd, transferWidth),
					frame.bases[slot + wanted - 1] + frame.widths[slot + wanted - 1]);
			}
			emitWordTuple(this.rows, this.origin, wire, 0, destination, copied, index, base);
			for (let w = 2 * copied; w < 2 * wanted; ++w) this.op(O.K0, destination + w, 0);
			if (requested < 0) this.op(O.KSMI, R.Limit, destination + 2 * wanted);
			return Math.max(base + Math.max(R.CallerFunction + 1, argumentEnd, transferWidth), destination + 2 * wanted);
		}
		if (requested > 0) {
			if (fixedResults === undefined) {
				const full: Instruction[] = [];
				for (let n = requested; n > 0; --n) {
					this.op(O.KSMI, index, n);
					this.op(O.ILT, 0, base + R.Count, index);
					full.push(this.op(O.JMP, 0, 0));
					this.op(O.K0, first + 2 * (n - 1), 0);
					this.op(O.K0, first + 2 * (n - 1) + 1, 0);
				}
				for (const jump of full) jump.target = this.rows.length;
			}
			const copied = 2 * Math.min(fixedResults ?? requested, requested);
			if (destination < first) {
				for (let word = 0; word < copied; ++word) this.op(O.MOV, destination + word, first + word);
			} else if (destination > first) {
				for (let word = copied - 1; word >= 0; --word) this.op(O.MOV, destination + word, first + word);
			}
			for (let word = copied; word < 2 * requested; ++word) this.op(O.K0, destination + word, 0);
		} else if (requested !== 0) {
			this.op(O.ADD, R.Remaining, base + R.Count, base + R.Count);
			if (destination < first) {
				this.op(O.KSMI, R.Source, first);
				this.op(O.KSMI, R.Destination, destination);
				this.place(requested);
			} else {
				this.op(O.KSMI, R.Limit, destination);
				this.op(O.ADD, R.Limit, R.Limit, R.Remaining);
				if (destination > first) {
					this.op(O.KSMI, R.Index, first);
					this.op(O.ADD, R.Source, R.Index, R.Remaining);
					this.op(O.MOV, R.Destination, R.Limit);
					this.copyBackward();
				}
			}
		}
		return Math.max(base + Math.max(R.CallerFunction + 1, argumentEnd, transferWidth), requested > 0 ? first + 2 * requested : 0, destination + 2 * Math.max(requested, 0));
	}
}
