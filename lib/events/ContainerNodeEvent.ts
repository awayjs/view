import { EventBase } from '@awayjs/core';

export class ContainerNodeEvent extends EventBase {

	/**
	 * Dispatched from a mask node's invalidate() so a cache can recache
	 * when the mask or its content changes.
	 */
	public static MASKS_INVALIDATE: string = 'masksInvalidate';

	/**
	 *
	 */
	public static INVALIDATE_MATRIX3D: string = 'invalidateMatrix3D';

	constructor(type: string) {
		super(type);
	}

	/**
	 * Clones the event.
	 * @return An exact duplicate of the current object.
	 */
	public clone(): ContainerNodeEvent {
		return new ContainerNodeEvent(this.type);
	}
}