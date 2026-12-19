import type { FrameBitmap } from '../../../common/frame_bitmap';
import type { InputRecipient } from 'bmsx-hosts/common/input/channel';
import type { VideoPresenter } from 'bmsx-machine/render/video_presenter';
import type { RuntimeTransport } from '../../../runtime/transport';

/** Actual output, input and transport owners of the inspected physical machine. */
export type ActorLabViewport = {
	readonly transport: RuntimeTransport;
	readonly presenter: VideoPresenter;
	readonly recipient: InputRecipient;
} & ({ readonly kind: 'direct' } | { readonly kind: 'offscreen'; readonly frames: FrameBitmap });
