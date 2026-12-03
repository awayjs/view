import { IAbstractionPool, IAsset, Matrix3D, Rectangle, Transform, WeakAssetSet } from '@awayjs/core';
import { BlendMode } from '@awayjs/stage';

import { BoundingVolumeType } from '../bounds/BoundingVolumeType';
import { ContainerNode } from '../partition/ContainerNode';
import { BoundsPicker } from '../pick/BoundsPicker';
import { AlignmentMode } from './AlignmentMode';
import { IEntity } from './IEntity';
import { OrientationMode } from './OrientationMode';

export interface IContainer extends IAsset, IAbstractionPool
{
	readonly id: number;
	
	_containerNodes: Record<number, ContainerNode>;

	getNode(container: IContainer): ContainerNode;

	pickObjectFromTimeline: boolean;

	zOffset: number;

	getBoundsPrimitive(picker: BoundsPicker): IContainer;

	getScrollRectPrimitive(): IContainer;

	castsShadows: boolean;

	mouseEnabled: boolean;

	boundsVisible: boolean;

	transform: Transform;

	_registrationMatrix3D: Matrix3D;

	readonly maskId: number;

	readonly filters: Array<any>;

	cacheAsBitmap: boolean;

	scale9Grid: Rectangle;

	readonly inheritScale9?: boolean;

	getEntity(): IEntity;

	getMouseCursor(): string;

	tabEnabled: boolean;

	isAVMScene: boolean;

	setFocus(value: boolean, fromMouseDown?: boolean, sendSoftKeyEvent?: boolean);

	maskMode: boolean;

	mask: IContainer | undefined;

	timelineMasks: IContainer[] | undefined;

	// Display objects that use this object as a script or timeline mask.
	// A shared timeline mask has more than one entry.
	// Named separately from ContainerNode._maskOwners (ancestor nodes
	// whose masks apply to this node). WeakAssetSet so a disposed owner
	// can be collected.
	_maskedOwners: WeakAssetSet<IContainer> | undefined;

	blendMode: BlendMode;

	alignmentMode: AlignmentMode;

	orientationMode: OrientationMode;

	scrollRect: Rectangle;

	/**
	 *
	 */
	defaultBoundingVolume: BoundingVolumeType;

	pickObject: IContainer;

	/**
	 * @internal
	 */
	mouseChildren: boolean;

	/**
	 * @internal
	 */
	visible: boolean;

	_initNode(node: ContainerNode);
}