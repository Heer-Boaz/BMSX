import { valueTagIsLuaFunction } from '../../../../machine/ts/spec/blua32/value';
import { functionPc } from '../../../../machine/ts/machine/cpu/frames/closure';
import { ScratchBuffer } from '../../../../machine/ts/common/scratchbuffer';
import type { CPU, InstructionObserverBinding } from '../../../../machine/ts/machine/cpu/cpu';
import { numberToHost } from '../../../../machine/ts/machine/cpu/values/value';
import type { ValueSlots } from '../../../../machine/ts/machine/cpu/values/value_slots';
import { INSTRUCTION_BYTES } from '../../../../machine/ts/spec/blua32/instruction_format';
import { Bc } from '../../../../machine/ts/spec/blua32/bytecode';
import { blua32FunctionIndexAtPc } from '../../../../toolchain/ts/rompack/disassembler';
import type { ResourceDomain } from '../../../common/resource';
import type { Blua32ToolingImage } from '../../../../toolchain/ts/rompack/blua32_media';
import { blua32InlineCallSitesAtPc } from '../../../../toolchain/ts/rompack/blua32_symbols';
import type { DecodedInstruction } from '../../../../toolchain/ts/rompack/disassembler';
import { toLuaModulePath } from '../../../../toolchain/ts/lua/module_path';
import { bindFunctionInstructions } from '../../../runtime/instruction_probe';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import { ActorRenderGeometry, type ActorVisualKind } from './render_geometry';

const CALLS = new Set([Bc.CALL, Bc.CALLM]);
// TSETS A,B,C: B[kgc(C)] = A.
const STORES = new Set([Bc.TSETS]);
const RETURNS = new Set([Bc.RETM, Bc.RET, Bc.RET0, Bc.RET1]);
const VISUALS = [
	['cartlib/component/surface_component', 'surface_component.draw_visual', 'surface'],
	['cartlib/component/surface_component', 'surface_component.draw_image_visual', 'surface'],
	['cartlib/component/model_renderer_component', 'renderer.draw_models', 'models'],
	['cartlib/component/sprite_component', 'sprite_component.draw_visual', 'sprite'],
	['cartlib/component/sprite_component', 'sprite_component.draw_region_visual', 'region'],
	['cartlib/component/rectangle_component', 'rectangle_component.draw_rectangle', 'rectangle'],
	['cartlib/text/text_component', 'text_component.draw_visual', 'text'],
] as const;

type RenderPage = { x: number; y: number; order: number; ready: boolean; geometry: ActorRenderGeometry };
type Store = { instruction: DecodedInstruction; inBuild: boolean };

/** Real CALL/return and command-list publication boundaries, not function-entry
 * guesses. All instruction/inline ownership is resolved once for this image. */
export class ActorRenderObservation implements InstructionObserverBinding {
	public readonly points = [new Set<number>(), new Set<number>()] as const;
	public readonly pages: RenderPage[] = [];
	private readonly calls: ReadonlyMap<number, DecodedInstruction>;
	private readonly stores = new Map<number, Store>();
	private readonly completions = new Set<number>();
	private readonly buildCallSites = new Set<number>();
	private readonly visualKinds = new Map<number, ActorVisualKind>();
	private readonly returns = new ScratchBuffer(() => ({ pc: 0, thread: 0, register: 0, kind: undefined as ActorVisualKind | undefined }));
	private buildingPage: RenderPage | undefined;
	public constructor(private readonly cpu: CPU, image: Blua32ToolingImage, private readonly domain: ResourceDomain,
		private readonly guest: SuspendedGuestSession, private readonly order: { value: number }) {
		this.calls = bindFunctionInstructions(image, 'cartlib/world/world', 'build_render_commands', CALLS) ?? new Map();
		if (this.calls.size === 0) return;
		const symbols = image.symbols!, metadata = symbols.metadata;
		for (const [pc, instruction] of this.calls) {
			this.points[domain + 1].add(pc); this.points[domain + 1].add(instruction.pc + INSTRUCTION_BYTES);
			this.buildCallSites.add(pc); this.buildCallSites.add(instruction.pc);
		}
		let buildId!: string;
		for (let i = 0; i < metadata.functionDefinitions.length; i++) {
			const definition = metadata.functionDefinitions[i];
			if (definition === null) continue;
			const path = toLuaModulePath(definition.path), name = metadata.functionDisplayNames[i];
			if (path === 'cartlib/world/world' && name === 'build_render_commands') buildId = metadata.functionIds[i];
			for (const [module, draw, kind] of VISUALS) if (path === module && name === draw) this.visualKinds.set(symbols.functionAddresses[i], kind);
		}
		const stores = bindFunctionInstructions(image, 'cartlib/gx/command_list', 'command_list.begin', STORES)!;
		for (const [pc, instruction] of stores) {
			const layout = image.layout, key = layout.functions[blua32FunctionIndexAtPc(layout, pc)].kgc[instruction.c];
			if (layout.strings.get(key) !== 'drawing_offset') continue;
			const chain = blua32InlineCallSitesAtPc(symbols, image.layout.header.textAddress, instruction.pc);
			this.stores.set(pc, { instruction, inBuild: chain.some(site => site.calleeFunctionId === buildId) });
			this.points[domain + 1].add(pc);
		}
		// World.render's physical RET follows every streamed submission, including
		// an empty final buffer. A word_count store is not a render-completion boundary.
		const returns = bindFunctionInstructions(image, 'cartlib/world/world', 'world.render', RETURNS)!;
		for (const pc of returns.keys()) { this.completions.add(pc); this.points[domain + 1].add(pc); }
	}
	public reset(): void {
		this.buildingPage = undefined;
		for (const page of this.pages) { page.ready = false; page.order = 0; page.geometry.world.invalidate(); page.geometry.clear(); }
		for (let i = 0; i < this.returns.length; i++) this.returns.peek(i).kind = undefined;
	}
	private insideBuild(inlined: boolean): boolean {
		if (inlined) return true;
		for (let frame = this.cpu.getFrameDepth() - 1; frame > 0; frame--) {
			if (this.cpu.readFrameExecutionDomain(frame - 1) !== this.domain) break;
			if (this.buildCallSites.has(this.cpu.readFrameCallSitePc(frame))) return true;
		}
		return false;
	}
	public observe(_domain: ResourceDomain, pc: number, registers: ValueSlots): void {
		const building = this.buildingPage;
		if (this.completions.has(pc)) {
			// Restore can reach this RET without having observed
			// the command-list begin. Only publish pages observed from the start.
			if (building !== undefined) building.ready = true;
			this.buildingPage = undefined;
			return;
		}
		if (building !== undefined) {
			const pending = this.returns.get(this.cpu.getFrameDepth());
			if (pending.kind !== undefined && pending.pc === pc && pending.thread === this.cpu.activeThread.address) {
				building.geometry.capture(registers.get(pending.register), pending.kind, this.domain, this.guest);
				pending.kind = undefined;
			}
			const call = this.calls.get(pc);
			if (call !== undefined) {
				const tag = registers.getTag(call.a);
				if (!valueTagIsLuaFunction(tag)) return;
				pending.kind = this.visualKinds.get(functionPc(this.cpu.memory, tag, registers.getPayload(call.a)));
				pending.pc = call.pc + INSTRUCTION_BYTES; pending.thread = this.cpu.activeThread.address; pending.register = call.a + 1;
				return;
			}
		}
		const store = this.stores.get(pc);
		if (store === undefined) return;
		if (!this.insideBuild(store.inBuild)) return;
		const draw = registers.get(store.instruction.b);
		const x = numberToHost(this.guest.readStringMember(draw, 'target_x')), y = numberToHost(this.guest.readStringMember(draw, 'target_y'));
		let page: RenderPage | undefined;
		for (let i = 0; i < this.pages.length; i++) if (this.pages[i].x === x && this.pages[i].y === y) { page = this.pages[i]; break; }
		if (page === undefined) { page = { x, y, order: 0, ready: false, geometry: new ActorRenderGeometry() }; this.pages.push(page); }
		page.order = ++this.order.value; page.ready = false; page.geometry.clear(); this.buildingPage = page;
	}
}
