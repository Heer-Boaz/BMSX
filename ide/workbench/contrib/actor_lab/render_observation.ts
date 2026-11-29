import { GuestCallRegister } from '../../../../toolchain/ts/lua/compiler/call_abi';
import { STOCK_CURRENT_THREAD_ADDRESS } from '../../../../toolchain/ts/firmware/stock_thread';
import type { CPU, InstructionObserverBinding } from '../../../../machine/ts/machine/cpu/cpu';
import { valueTable } from '../../../../machine/ts/machine/cpu/value';
import type { ValueSlots } from '../../../../machine/ts/machine/cpu/value_slots';
import { INSTRUCTION_BYTES, RegisterJumpMode } from '../../../../machine/ts/spec/blua32/instruction_format';
import { OpCode } from '../../../../machine/ts/spec/blua32/opcode';
import type { ResourceDomain } from '../../../common/resource';
import type { Blua32ToolingImage } from '../../../../toolchain/ts/rompack/blua32_media';
import type { DecodedInstruction } from '../../../../toolchain/ts/rompack/blua32_instruction_decode';
import { toLuaModulePath } from '../../../../toolchain/ts/lua/module_path';
import { bindFunctionInstructions } from '../../../runtime/instruction_probe';
import type { SuspendedGuestSession } from '../../../runtime/suspended_guest';
import { ActorRenderGeometry, type ActorVisualKind } from './render_geometry';

const JUMPS = new Set([OpCode.JREG]);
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

/** Observe the cart's indirect dispatch and its continuation; no simulated language frames. */
export class ActorRenderObservation implements InstructionObserverBinding {
	public readonly points = [new Set<number>(), new Set<number>(), new Set<number>()] as const;
	public readonly pages: RenderPage[] = [];
	private buildEntry = -1;
	private readonly calls = new Map<number, DecodedInstruction>();
	private readonly completions = new Set<number>();
	private readonly visualKinds = new Map<number, ActorVisualKind>();
	private readonly pending = { pc: 0, basis: 0, thread: 0, visual: 0, kind: undefined as ActorVisualKind | undefined };
	private buildingPage: RenderPage | undefined;
	public constructor(private readonly cpu: CPU, image: Blua32ToolingImage, private readonly domain: ResourceDomain,
		private readonly guest: SuspendedGuestSession, private readonly order: { value: number }) {
		const symbols = image.symbols!, metadata = symbols.metadata, points = this.points[domain + 1];
		for (let i = 0; i < metadata.functionDefinitions.length; i++) {
			const definition = metadata.functionDefinitions[i];
			if (definition === null) continue;
			const path = toLuaModulePath(definition.path), name = metadata.functionDisplayNames[i], entry = image.layout.functions[i].codeAddress;
			if (path === 'cartlib/world/world' && name === 'world_class._build_render_commands') this.buildEntry = entry;
			for (const [module, draw, kind] of VISUALS) if (path === module && name === draw) this.visualKinds.set(entry, kind);
		}
		if (this.buildEntry === -1) return;
		points.add(this.buildEntry);
		for (const [pc, jump] of bindFunctionInstructions(image, 'cartlib/world/world', 'world_class._build_render_commands', JUMPS)!) {
			if (jump.c !== RegisterJumpMode.Link) continue;
			this.calls.set(pc, jump); points.add(pc); points.add(jump.pc + INSTRUCTION_BYTES);
		}
		for (const name of ['world_class._render_single_page', 'world_class._render_double_page']) {
			for (const [pc, jump] of bindFunctionInstructions(image, 'cartlib/world/world', name, JUMPS)!) {
				if (jump.c !== RegisterJumpMode.Jump || jump.a !== GuestCallRegister.Link) continue;
				this.completions.add(pc); points.add(pc);
			}
		}
	}
	public reset(): void {
		this.buildingPage = undefined;
		this.pending.kind = undefined;
		for (const page of this.pages) { page.ready = false; page.order = 0; page.geometry.world.invalidate(); page.geometry.clear(); }
	}
	public observe(_domain: ResourceDomain, pc: number, registers: ValueSlots): void {
		const building = this.buildingPage, memory = this.cpu.memory;
		if (this.completions.has(pc)) {
			if (building !== undefined) building.ready = true;
			this.buildingPage = undefined;
			return;
		}
		if (pc !== this.buildEntry) {
			if (building === undefined) return;
			const jump = this.calls.get(pc);
			if (jump !== undefined) {
				const kind = this.visualKinds.get(registers.getPayload(jump.a));
				if (kind === undefined) return;
				const pending = this.pending;
				pending.kind = kind; pending.basis = this.cpu.registerBase; pending.pc = jump.pc + INSTRUCTION_BYTES;
				pending.thread = memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS);
				pending.visual = memory.readRamRecordWord(this.cpu.backingAddress + 4 * registers.getPayload(GuestCallRegister.First));
			} else if (this.pending.kind !== undefined) {
				const pending = this.pending;
				if (pending.pc === pc && pending.basis === this.cpu.registerBase && pending.thread === memory.readRamRecordWord(STOCK_CURRENT_THREAD_ADDRESS)) {
					building.geometry.capture(valueTable(pending.visual), pending.kind!, this.domain, this.guest);
					pending.kind = undefined;
				}
			}
			return;
		}
		this.pending.kind = undefined;
		const origin = memory.readRamRecordWord(this.cpu.backingAddress + 4 * (registers.getPayload(GuestCallRegister.First) + 1));
		const x = origin & 0xffff, y = origin >>> 16;
		let page: RenderPage | undefined;
		for (let i = 0; i < this.pages.length; i++) if (this.pages[i].x === x && this.pages[i].y === y) { page = this.pages[i]; break; }
		if (page === undefined) { page = { x, y, order: 0, ready: false, geometry: new ActorRenderGeometry() }; this.pages.push(page); }
		page.order = ++this.order.value; page.ready = false; page.geometry.clear(); this.buildingPage = page;
	}
}
