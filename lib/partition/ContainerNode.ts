import {
	Plane3D,
	Vector3D,
	AbstractionBase,
	Matrix3D,
	ColorTransform,
	Point,
	Transform,
	Rectangle,
	PerspectiveProjection,
	CoordinateSystem,
	AssetBase
} from '@awayjs/core';

import { IPartitionTraverser } from './IPartitionTraverser';
import { INode } from './INode';
import { PickGroup } from '../PickGroup';
import { HierarchicalProperty } from '../base/HierarchicalProperty';
import { IContainer } from '../base/IContainer';
import { BlendMode, Stage, Settings as StageSettings, isNativeBlend } from '@awayjs/stage';
import { AlignmentMode } from '../base/AlignmentMode';
import { OrientationMode } from '../base/OrientationMode';
import { ContainerNodeEvent } from '../events/ContainerNodeEvent';
import { View } from '../View';
import { PartitionNode } from './PartitionNode';
import { Partition } from './Partition';

// Dummy container for the empty mask node: no parent chain, not visible,
// and maskId -1 so its node is not renderable.
class EmptyMaskContainer extends AssetBase {
	public _containerNodes: Record<number, ContainerNode> = {};
	public readonly maskId: number = -1;
	public visible: boolean = false;

	public _initNode(): void {}
}

export class ContainerNode extends AbstractionBase implements INode {

	private static _nullTransform: Transform = new Transform();
	private static _emptyMaskNode: ContainerNode;
	private static _tempVector3D: Vector3D = new Vector3D();
	public static nullColorTransform = new ColorTransform();

	private _invalidateMatrix3DEvent: ContainerNodeEvent;
	private _invalidatePositionEvent: ContainerNodeEvent;
	private _invalidateColorTransformEvent: ContainerNodeEvent;
	private _invalidateScale9Event: ContainerNodeEvent;

	private _localView: View | undefined;
	private _localNode: ContainerNode;
	private _localPartitionNode: PartitionNode;
	private _pickObject: IContainer;
	private _pickObjectNode: ContainerNode | undefined;
	private _bitmapMaskNode: ContainerNode | undefined;
	private _scrollRect: Rectangle;
	private _scrollRectNode: ContainerNode;
	private _renderToImage: boolean = false;
	private _isDragEntity: boolean;

	private _position: Vector3D = new Vector3D();
	private _positionDirty: boolean;
	private _scale9Container: ContainerNode;
	private _matrix3D: Matrix3D = new Matrix3D();
	private _globalTransformVersion: number = -1;
	// -1: not cached, 0: inside the global node's tree, 1: outside it
	private _globalTreeState: number = -1;
	private _globalTreeSubtreeCached: boolean = false;
	private _colorTransform: ColorTransform;
	private _inverseMatrix3D: Matrix3D;
	private _inverseMatrix3DDirty: boolean = true;
	private _orientationMatrix: Matrix3D;
	public transformDisabled: boolean = false;
	public maskDisabled: boolean = false;
	public timelineMasksDisabled: boolean = false;

	private _invisible: boolean;
	private _maskId: number = -1;
	private _mouseChildrenDisabled: boolean;
	private _maskOwners: ContainerNode[];
	private _masks: ContainerNode[] = [];
	private _hasIndependentOwnMask: boolean = false;
	private _hasSiblingMaskInParent: boolean = false;
	private _recacheSiblingMask: boolean = false;

	private _parent: ContainerNode | undefined;
	private _invalidatingProperty: HierarchicalProperty | undefined;
	private _childNodes: ContainerNode[] = [];
	private _numChildNodes: number = 0;

	public _hierarchicalPropsDirty: HierarchicalProperty = HierarchicalProperty.ALL;
	public _collectionMark: number;// = 0;

	public get parent(): ContainerNode | undefined {
		return this._parent;
	}

	public get container(): IContainer {
		return this._useWeak ? (<WeakRef<IContainer>> this._asset).deref() : <IContainer> this._asset;
	}

	public get pickObjectNode(): ContainerNode | undefined {
		const container = this.container;
		if (this._pickObject != container.pickObject) {
			this._pickObject = container.pickObject;

			if (this._pickObject) {
				this._pickObjectNode = (<PartitionNode> this._pool).getNode(this._pickObject);

				if (this._pickObject.pickObjectFromTimeline)
					this._pickObjectNode.setParent(this);

			} else if (this._pickObjectNode) {
				this._pickObjectNode.setParent(undefined);
				this._pickObjectNode = undefined;
			}
		}

		return this._pickObjectNode;
	}

	public get renderToImage(): boolean {
		this._renderToImage = this.isRenderable() && ContainerNode._containerRendersToImage(this.container);

		if (!this._renderToImage) {
			this._localView = undefined;
			this.clearLocalNode();
		}

		return this._renderToImage;
	}

	private static _containerRendersToImage(container: IContainer): boolean {
		const { blendMode, filters, cacheAsBitmap } = container;
		return !!(cacheAsBitmap
			|| (filters && filters.length > 0)
			|| (blendMode && blendMode !== BlendMode.NORMAL && (StageSettings.USE_NON_NATIVE_BLEND || isNativeBlend(blendMode))));
	}

	public get bitmapMaskNode(): ContainerNode | undefined {
		const mask: IContainer | undefined = this.container.mask;

		// A bitmap mask is a mask that itself renders to an image.
		if (mask && this.renderToImage && ContainerNode._containerRendersToImage(mask)) {
			const node: ContainerNode = this._getMaskNode(mask);

			this._bitmapMaskNode = node.renderToImage ? node : undefined;
		} else if (this._bitmapMaskNode) {
			this._bitmapMaskNode = undefined;
		}

		return this._bitmapMaskNode;
	}

	public get scrollRect(): Rectangle {
		const container = this.container;
		const scrollRect = container.scrollRect;

		if (!!this._scrollRect != !!scrollRect) {
			this._scrollRect = scrollRect;

			if (this._scrollRect) {
				this._scrollRectNode = (<PartitionNode> this._pool).getNode(container.getScrollRectPrimitive());

				//this._scrollRectNode.container.scrollRect = this._scrollRect;
				this._scrollRectNode.setParent(this);
			} else if (this._scrollRectNode) {
				this._scrollRectNode.setParent(null);
				this._scrollRectNode = null;
			}
		}

		return this._scrollRect;
	}

	public get boundsVisible(): boolean {
		return false;
	}

	public get partitionNode(): PartitionNode {
		return <PartitionNode> this._pool;
	}

	public getScale9Container(advanced: boolean = false): ContainerNode {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.SCALE9) {
			const container: IContainer = this.container;

			// A local cache node shares the owner's container but has
			// transformDisabled, so skip it and take the parent node.
			if (this.transformDisabled)
				this._scale9Container = this._parent?.getScale9Container(advanced);
			// Use this node when it has a scale9Grid. Otherwise walk to the
			// parent when advanced is true, or when inheritScale9 is true
			// (the default: Shapes and timeline sprites). When advanced is
			// false, a child with inheritScale9 false (script Sprites and
			// MovieClips) does not take an ancestor grid.
			else if (container.scale9Grid)
				this._scale9Container = this;
			else if (advanced || container.inheritScale9)
				this._scale9Container = this._parent?.getScale9Container(advanced);
			else
				this._scale9Container = null;

			this._hierarchicalPropsDirty ^= HierarchicalProperty.SCALE9;
		}

		return this._scale9Container;
	}

	/**
	 *
	 */
	public getPosition(): Vector3D {
		if (this._positionDirty) {
			const container: IContainer = this.container;
			if (container._registrationMatrix3D &&
				container.alignmentMode === AlignmentMode.REGISTRATION_POINT
			) {
				this._position.x = -container._registrationMatrix3D._rawData[12];
				this._position.y = -container._registrationMatrix3D._rawData[13];
				this._position.z = -container._registrationMatrix3D._rawData[14];
				this._position = this.getMatrix3D().transformVector(
					this._position,
					this._position);
				/*
				this._position.decrementBy(
					new Vector3D(
						this._registrationPoint.x*this._scaleX,
						this._registrationPoint.y*this._scaleY,
						this._registrationPoint.z*this._scaleZ));
				*/
			} else {
				this.getMatrix3D().copyColumnTo(3, this._position);
			}

			this._positionDirty = false;
		}

		return this._position;
	}

	/**
	 *
	 */
	public getInverseMatrix3D(): Matrix3D {
		if (this._inverseMatrix3DDirty) {
			if (!this._inverseMatrix3D)
				this._inverseMatrix3D = new Matrix3D();

			this._inverseMatrix3DDirty = false;
			this._inverseMatrix3D.copyFrom(this.getMatrix3D());
			this._inverseMatrix3D.invert();
		}

		return this._inverseMatrix3D || (this._inverseMatrix3D = new Matrix3D());
	}

	// A node outside the global node's tree (an off-stage mask tree) still
	// sits in the global node's space, so it takes the global transform.
	private _updateGlobalTreeState(): number {
		const globalNode: ContainerNode = this.partitionNode.globalNode;

		if (this === globalNode) {
			this._globalTreeState = 0;
			this._markGlobalTreeCached();
			return 0;
		}

		let top: ContainerNode = this;

		while (top._parent && (top === this || top === globalNode || top._globalTreeState < 0))
			top = top._parent;

		const state: number = (top !== this && top !== globalNode && top._globalTreeState >= 0)
			? top._globalTreeState
			: (top !== globalNode ? 1 : 0);

		let node: ContainerNode = this;

		while (node !== top) {
			if (node !== globalNode || !node._parent)
				node._globalTreeState = state;

			node = node._parent;
		}

		if (top !== globalNode || !top._parent)
			top._globalTreeState = state;

		this._markGlobalTreeCached();

		return state;
	}

	private _markGlobalTreeCached(): void {
		let node: ContainerNode = this;

		while (node && !node._globalTreeSubtreeCached) {
			node._globalTreeSubtreeCached = true;
			node = node._parent;
		}
	}

	private _invalidateGlobalTreeState(): void {
		this._globalTreeState = -1;

		if (!this._globalTreeSubtreeCached)
			return;

		this._globalTreeSubtreeCached = false;

		const children: ContainerNode[] = this._childNodes;

		for (let i: number = 0; i < children.length; i++) {
			const child: ContainerNode = children[i];

			if (child._parent === this)
				child._invalidateGlobalTreeState();
		}

		if (this._localNode && this._localNode._parent === this)
			this._localNode._invalidateGlobalTreeState();

		if (this._pickObjectNode && this._pickObjectNode._parent === this)
			this._pickObjectNode._invalidateGlobalTreeState();

		if (this._scrollRectNode && this._scrollRectNode._parent === this)
			this._scrollRectNode._invalidateGlobalTreeState();
	}

	public getMatrix3D(): Matrix3D {
		let state: number = this._globalTreeState;

		if (state < 0)
			state = this._updateGlobalTreeState();

		const outside: boolean = state === 1;

		if ((this._hierarchicalPropsDirty & HierarchicalProperty.SCENE_TRANSFORM_POSITION)
			|| (outside && this._globalTransformVersion !== this.partitionNode.partition.globalTransformVersion)) {
			const container: IContainer = this.container;

			this._matrix3D.copyFrom(this.transformDisabled ? ContainerNode._nullTransform.matrix3D : container.transform.matrix3D);

			if (container._registrationMatrix3D && !this.transformDisabled) {

				this._matrix3D.prepend(container._registrationMatrix3D);

				if (container.alignmentMode != AlignmentMode.REGISTRATION_POINT) {
					this._matrix3D.appendTranslation(
						-container._registrationMatrix3D._rawData[12] * container.transform.scale.x,
						-container._registrationMatrix3D._rawData[13] * container.transform.scale.y,
						-container._registrationMatrix3D._rawData[14] * container.transform.scale.z);
				}
			}

			if (this._parent)
				this._matrix3D.append(this._parent.getMatrix3D());
			else if (outside)
				this._matrix3D.append(this.partitionNode.globalNode.getMatrix3D());

			this._globalTransformVersion = outside ? this.partitionNode.partition.globalTransformVersion : 0;
			this._positionDirty = true;
			this._inverseMatrix3DDirty = true;

			// scrollRect-masks are childs of the object that have the scrollRect applied
			// to support scrolling we need to:
			// 		- move objects with scrollRect by negative scrollRect position
			// 		- move scrollRect-masks by positive scrollRect position

			if (container.scrollRect && !this.transformDisabled)
				this._matrix3D.prependTranslation(-container.scrollRect.x, -container.scrollRect.y, 0);

			this._hierarchicalPropsDirty &= ~HierarchicalProperty.SCENE_TRANSFORM_POSITION;

			//TODO: refactor controller API
			if (container['_iController'])
				container['_iController'].updateController();
		}

		return this._matrix3D;
	}

	/**
	 *
	 */
	public getRenderMatrix3D(cameraTransform: Matrix3D): Matrix3D {
		const container: IContainer = this.container;

		if (container.orientationMode == OrientationMode.CAMERA_PLANE) {
			const comps: Array<Vector3D> = cameraTransform.decompose();
			comps[0].copyFrom(this.getPosition());
			comps[2].copyFrom(container.transform.scale);

			(this._orientationMatrix || (this._orientationMatrix = new Matrix3D())).recompose(comps);

			//add in case of registration point
			if (container._registrationMatrix3D) {
				this._orientationMatrix.prepend(container._registrationMatrix3D);

				if (container.alignmentMode != AlignmentMode.REGISTRATION_POINT)
					this._orientationMatrix.appendTranslation(
						-container._registrationMatrix3D._rawData[12] * container.transform.scale.x,
						-container._registrationMatrix3D._rawData[13] * container.transform.scale.y,
						-container._registrationMatrix3D._rawData[14] * container.transform.scale.z);
			}

			return this._orientationMatrix;
		}
		return this.getMatrix3D();
	}

	public getColorTransform(): ColorTransform {

		if (this._hierarchicalPropsDirty & HierarchicalProperty.COLOR_TRANSFORM) {
			const container: IContainer = this.container;

			this._hierarchicalPropsDirty ^= HierarchicalProperty.COLOR_TRANSFORM;

			const colorTransform = this.transformDisabled ? ContainerNode.nullColorTransform : container.transform.colorTransform;
			// a filtered cache applies its colour transform to the filtered image instead
			const filters = this.transformDisabled && this._parent?.container.filters;
			const parentColorTransform = this._parent?.getColorTransform();
			// no parent transform to combine: the node's own transform
			if (!parentColorTransform || parentColorTransform.isIdentity() || (filters && filters.length > 0)) {
				this._colorTransform = colorTransform;
			} else if (colorTransform.isIdentity()) {
				// the node's own transform is identity: the parent's transform
				this._colorTransform = parentColorTransform;
			} else {
				// new object: _colorTransform may be a shared transform
				this._colorTransform = new ColorTransform();

				this._colorTransform.copyFrom(parentColorTransform);
				// we MUST prepend real transform in cached phase, but reset in cached image render phase
				this._colorTransform.prepend(colorTransform);
			}

			/*
			// if we will use getter - it return empty blend in USE_UNSAFE_BLEND = false
			if ((<any> container)._blendMode === BlendMode.OVERLAY) {
				// apply 0.5 alpha for object with `overlay` because we not support it now
				this._colorTransform.alphaMultiplier *= 0.5;
			}*/

		}

		return this._colorTransform;
	}

	/**
	 *
	 * @returns {number}
	 */
	public getMaskId(): number {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.MASK_ID) {
			const container: IContainer = this.container;

			this._maskId = (container.maskId != -1)
				? container.maskId
				: (this._parent)
					? this._parent.getMaskId()
					: -1;

			this._hierarchicalPropsDirty ^= HierarchicalProperty.MASK_ID;
		}

		return this._maskId;
	}

	public getMasks(update: boolean = false): ContainerNode[] {
		if (!update)
			return this._masks;

		const container: IContainer = this.container;
		const scriptMask: IContainer | undefined = this.bitmapMaskNode ? undefined : container.mask;
		const timelineMasks: IContainer[] | undefined = container.timelineMasks;

		if (timelineMasks && !this.timelineMasksDisabled) {
			const len = timelineMasks.length;
			this._masks.length = 0;

			let scriptMaskListed: boolean = false;

			// Timeline masks apply only while they are siblings, and resolve
			// through _getMaskNode like script masks.
			for (let i = 0; i < len; i++) {
				const mask: IContainer = timelineMasks[i];

				if (mask === scriptMask)
					scriptMaskListed = true;
				else if (mask.parent !== container.parent)
					continue;

				this._masks.push(this._getMaskNode(mask));
			}
			if (scriptMask && !scriptMaskListed)
				this._masks.push(this._getMaskNode(scriptMask));

		} else if (scriptMask) {
			this._masks = [this._getMaskNode(scriptMask)];
		} else {
			this._masks.length = 0;
		}

		if (this.scrollRect)
			this._masks.push(this._scrollRectNode);

		// Own masks only: a non-descendant is baked into this cache but
		// does not move with it. Inherited ancestor masks stay on the quad
		// and are not listed here. When maskDisabled, test against the
		// outer node (this._parent), which shares this container. A sibling
		// mask has the same parent container as that node, and also moves
		// with that parent, so it is not independent.
		this._hasIndependentOwnMask = false;
		this._hasSiblingMaskInParent = false;
		const ancestor: ContainerNode = (this.maskDisabled && this._parent)
			? this._parent
			: this;
		for (let i = 0; i < this._masks.length; i++) {
			const mask: ContainerNode = this._masks[i];
			if (ancestor.parent && mask.parent
				&& mask.parent.container === ancestor.parent.container) {
				this._hasSiblingMaskInParent = true;
			} else if (!mask.isDescendant(ancestor)) {
				this._hasIndependentOwnMask = true;
				break;
			}
		}

		return this._masks;
	}

	/**
	 * The mask's node: under the local root, connected here,
	 * under a partition global but not connected, or an orphan.
	 */
	private _getMaskNode(mask: IContainer): ContainerNode {
		const globalNode: PartitionNode = this.partitionNode.globalNode.partitionNode;
		const root: IContainer = this.partitionNode.root;

		let top: IContainer = mask;

		// 1) Under the local root.
		do {
			if (top === root)
				return this.partitionNode.getNode(mask);
		} while (top.parent && (top = top.parent));

		// Existing node only. getNode would create one.
		const maskNode: ContainerNode = mask._containerNodes[globalNode.id];
		const globalContainerNode: ContainerNode = globalNode.globalNode;

		let connected: boolean = false;
		let nodeAncestor: ContainerNode = maskNode;

		while (nodeAncestor) {
			if (nodeAncestor === globalContainerNode) {
				connected = true;
				break;
			}

			nodeAncestor = nodeAncestor.parent;
		}

		// 2) Connected to this hierarchy's global node.
		if (connected)
			return maskNode;

		// 3) Under a partition global, but not connected here. Fully clipped.
		if (Partition.isGlobalContainer(top))
			return ContainerNode._getEmptyMaskNode(globalNode);

		// 4) Orphan. Build its own tree.
		globalNode.getNode(top);

		const node: ContainerNode = globalNode.getNode(mask);

		let ancestor: IContainer = mask;

		// Unregister the chain so later moves do not update it.
		while (ancestor) {
			delete ancestor._containerNodes[globalNode.id];
			ancestor = ancestor.parent;
		}

		return node;
	}

	private static _getEmptyMaskNode(partitionNode: PartitionNode): ContainerNode {
		if (!ContainerNode._emptyMaskNode) {
			// The dummy declares maskId as a field: IContainer.maskId is
			// readonly, so it cannot be assigned after construction.
			ContainerNode._emptyMaskNode = partitionNode.getNode(<IContainer> <unknown> new EmptyMaskContainer());
		}

		return ContainerNode._emptyMaskNode;
	}

	/**
	 * True when an own mask (see getMasks) is not a descendant of this node,
	 * or of the outer scene node when maskDisabled, and is not a sibling
	 * of that node (same parent container).
	 * Stored when the mask list is rebuilt; do not recompute on read.
	 */
	public get hasIndependentOwnMask(): boolean {
		return this._hasIndependentOwnMask;
	}

	/**
	 * True when a sibling mask in the parent did not inherit this
	 * SCENE_POSITION walk, so the cache moved relative to it and must recache.
	 * Recorded at IHP; do not recompute on read.
	 */
	public get recacheSiblingMask(): boolean {
		return this._recacheSiblingMask;
	}

	public getMaskOwners(): ContainerNode[] {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.MASKS) {
			const masks = this.getMasks(true);
			// maskDisabled (set on a cache local root): keep this node's
			// own masks, but do not inherit a parent's.
			this._maskOwners = this.maskDisabled
				? (masks.length ? [this] : null)
				: (this._parent?.getMaskOwners() && this.getMaskId() == -1)
					? masks.length
						? this._parent.getMaskOwners().concat([this])
						: this._parent.getMaskOwners().concat()
					: masks.length
						? [this]
						: null;

			this._hierarchicalPropsDirty ^= HierarchicalProperty.MASKS;
		}

		return this._maskOwners;
	}

	/**
	 * Converts the `point` object from the Stage(global) coordinates to the
	 * display object's(local) coordinates.
	 *
	 * To use this method, first create an instance of the Point class. The _x_
	 * and _y_ values that you assign represent global coordinates because they
	 * relate to the origin(0,0) of the main display area. Then pass the Point
	 * instance as the parameter to the `globalToLocal()` method. The method
	 * returns a new Point object with _x_ and _y_ values that relate to the
	 * origin of the display object instead of the origin of the Stage.
	 *
	 */
	public globalToLocal(point: Point, target: Point = null): Point {
		const tmp = ContainerNode._tempVector3D;
		tmp.setTo(point.x, point.y, 0);

		const pos = this.getInverseMatrix3D().transformVector(tmp, tmp);

		if (!target) {
			target = new Point();
		}

		target.x = pos.x;
		target.y = pos.y;

		return target;
	}

	/**
	 * Converts a two-dimensional point from the Scene(global) coordinates to a
	 * three-dimensional display object's(local) coordinates.
	 *
	 * <p>To use this method, first create an instance of the Vector3D class. The x,
	 * y and z values that you assign to the Vector3D object represent global
	 * coordinates because they are relative to the origin(0,0,0) of the scene. Then
	 * pass the Vector3D object to the <code>globalToLocal3D()</code> method as the
	 * <code>position</code> parameter.
	 * The method returns three-dimensional coordinates as a Vector3D object
	 * containing <code>x</code>, <code>y</code>, and <code>z</code> values that
	 * are relative to the origin of the three-dimensional display object.</p>
	 *
	 */
	public globalToLocal3D(position: Vector3D): Vector3D {
		return this.getInverseMatrix3D().transformVector(position);
	}

	/**
	 * Converts the `point` object from the display object's(local) coordinates
	 * to the Stage(global) coordinates.
	 *
	 * This method allows you to convert any given _x_ and _y_ coordinates from
	 * values that are relative to the origin(0,0) of a specific display
	 * object(local coordinates) to values that are relative to the origin of
	 * the Stage(global coordinates).
	 *
	 * To use this method, first create an instance of the Point class. The _x_
	 * and _y_ values that you assign represent local coordinates because they
	 * relate to the origin of the display object.
	 *
	 * You then pass the Point instance that you created as the parameter to the
	 * `localToGlobal()` method. The method returns a new Point object with _x_
	 * and _y_ values that relate to the origin of the Stage instead of the
	 * origin of the display object.
	 *
	 * @param point The name or identifier of a point created with the Point
	 *              class, specifying the _x_ and _y_ coordinates as properties.
	 * @param target Result point
	 * @return A Point object with coordinates relative to the Stage.
	 */
	public localToGlobal(point: Point, target: Point = null): Point {
		const tmp = ContainerNode._tempVector3D;
		tmp.setTo(point.x, point.y, 0);

		const pos = this.getMatrix3D().transformVector(tmp, tmp);

		if (!target) {
			target = new Point();
		}

		target.x = pos.x;
		target.y = pos.y;

		return target;
	}

	public getBoundsPrimitive(_pickGroup: PickGroup): ContainerNode {
		return null;
	}

	public init(container: IContainer, partitionNode: PartitionNode) {
		super.init(container, partitionNode, true);

		this._globalTreeState = -1;
		this._globalTreeSubtreeCached = false;

		container._initNode(this);

		container._containerNodes[partitionNode.id] = this;

		this._hierarchicalPropsDirty = HierarchicalProperty.ALL;
	}

	public getLocalView(stage: Stage): View {

		if (!this._localView) {
			/**
			* projection is not simple object
			* not needed spawn it for every cached partition
			* it has 3 matrices = 100 bytes + Transform,
			* that have 4 matrices + a lot of vectors (16 bytes) = 300 bytes,
			* And this is under heavy extending. 1 projection allocate more that 4kb per instance
			*/
			const projection = new PerspectiveProjection();
			projection.coordinateSystem = CoordinateSystem.LEFT_HANDED;
			projection.originX = -1;
			projection.originY = -1;
			projection.transform = new Transform();
			projection.transform.moveTo(0, 0, -1000);
			projection.transform.lookAt(new Vector3D());

			this._localView = new View(projection, stage);
			this._localView.backgroundAlpha = 0;
		}

		return this._localView;
	}

	public getLocalNode(): ContainerNode {
		if (!this._localNode) {
			const partitionNode = <PartitionNode> this._pool;
			const container = this.container;
			const local = partitionNode.partition.getNode(container);
			this._localPartitionNode = local;

			this._localNode = local.getNode(container);

			// The container has one local node per hierarchy: if another owner
			// (e.g. the same container inside an outer cache) still holds it,
			// take it over so that owner does not later clear it from under us.
			if (this._localNode._parent)
				this._localNode._parent._localNode = null;

			this._localNode.maskDisabled = true;
			this._localNode.transformDisabled = true;
			this._localNode.setParent(this);
		}

		return this._localNode;
	}

	public clearLocalNode(): void {
		if (this._localNode) {
			this._localNode.setParent(undefined);
			// A local tree is only used by its cache, so when it is released
			// every node in its PartitionNode goes back to the pool, even if
			// its container is still alive.
			this._localPartitionNode.onClear();
			this._localPartitionNode = null;
			this._localNode = null;
		}
	}

	public onClear(): void {
		const container: IContainer = this.container;

		// Notify owners before this node is unregistered.
		this._invalidateAppliedMaskOwners();

		// The mask node is cleared by its own container, not by this owner.
		this._bitmapMaskNode = undefined;

		if (container)
			delete container._containerNodes[this._pool.id];

		this._localView = null;
		// Release the local tree (and its nested local nodes) back to the pool.
		this.clearLocalNode();

		this._maskOwners = null;
		this._hasIndependentOwnMask = false;
		this._hasSiblingMaskInParent = false;
		this._recacheSiblingMask = false;
		this.transformDisabled = false;
		this.maskDisabled = false;
		this.timelineMasksDisabled = false;

		this._masks.length = 0;

		if (this._pickObject) {
			this._pickObject = null;
			this._pickObjectNode.setParent(undefined);
			this._pickObjectNode = null;
		}

		this._invalidateGlobalTreeState();
		this._childNodes.length = 0;
		this._numChildNodes = 0;

		this._scrollRect = null;
		this._scrollRectNode = null;
		this._renderToImage = false;
		this._isDragEntity = false;
		this._positionDirty = false;
		this._scale9Container = null;
		this._inverseMatrix3DDirty = true;

		this._parent = null;

		super.clear();

		super.onClear();
	}

	public onInvalidate(): void {
		this.invalidate();
	}

	public clear(): void {
		// The owner list is rebuilt on the next getMaskOwners.
		this._maskOwners = null;
		this._hierarchicalPropsDirty |= HierarchicalProperty.MASKS;
		this._hasIndependentOwnMask = false;
		this._hasSiblingMaskInParent = false;
		this._recacheSiblingMask = false;
		// Owners must be notified while this node's abstractions are
		// still intact; after super.clear() a MASKS invalidation can
		// re-enter a half-cleared renderer.
		this._invalidateAppliedMaskOwners();

		super.clear();

		for (let i: number = 0; i < this._masks.length; i++)
			this._masks[i].clear();

		// Drop the local tree so the next getLocalNode builds a fresh one.
		this.clearLocalNode();

		for (let i: number = 0; i < this._numChildNodes; i++)
			this._childNodes[i].clear();

		if (this._pickObject)
			this._pickObjectNode.clear();
	}

	public isInFrustum(
		_rootEntity: INode,
		_planes: Array<Plane3D>,
		_numPlanes: number,
		_pickGroup: PickGroup
	): boolean {

		return !this.isInvisible();
	}

	/**
	 * The property being invalidated by invalidateHierarchicalProperty(),
	 * or undefined outside that call. Lets an abstraction tell in
	 * onInvalidate() what triggered the notify.
	 */
	public get invalidatingProperty(): HierarchicalProperty | undefined {
		return this._invalidatingProperty;
	}

	public invalidate(): void {
		if (this._invalid)
			return;

		// A SCENE_POSITION change does not set _invalid, so it does not
		// block a later same-tick content invalidation.
		if (this._invalidatingProperty !== HierarchicalProperty.SCENE_POSITION)
			this._invalid = true;

		super.invalidate();

		// A scene node skips a parent that is already propagating
		// SCENE_POSITION. A local root must always bubble: an invalidated
		// CacheRenderer has to invalidate its parent renderer as well.
		if (this._parent && (this.maskDisabled || this._parent._invalidatingProperty !== HierarchicalProperty.SCENE_POSITION))
			this._parent.invalidate();

		// A mask node (scene or local) notifies the same-pool owner so a
		// baked sibling or shared mask invalidates the CacheRenderer. Inside
		// masks already reach it through the scene tree; this covers own
		// masks that are not descendants of the owner. Skip when the owner
		// is already in an IHP walk (an inside mask would otherwise re-enter),
		// when a descendant reports a position-only move, or when this mask
		// shares a parent container with the owner and that parent is in a
		// SCENE_POSITION walk (the mask moves with that parent).
		this._invalidateAppliedMaskOwners();
	}

	private _invalidateAppliedMaskOwners(): void {
		const container = this.container;
		const owners = container?._maskOwners;
		if (!owners)
			return;
		owners.forEach((asset) => {
			const owner = asset._containerNodes[this._pool.id];
			if (!owner
				|| owner._invalidatingProperty !== undefined
				|| (this._invalidatingProperty === HierarchicalProperty.SCENE_POSITION && this.isDescendant(owner)))
				return;
			// A sibling mask shares the owner's parent container and moves
			// with that parent when the parent is in this SCENE_POSITION walk.
			if (this._invalidatingProperty === HierarchicalProperty.SCENE_POSITION
				&& this._parent && owner.parent
				&& this._parent.container === owner.parent.container
				&& this._parent._invalidatingProperty === HierarchicalProperty.SCENE_POSITION)
				return;
			// IHP MASKS early-returns when the bit is already set, and would
			// not invalidate the CacheRenderer. Still poke the owner then.
			if (owner._hierarchicalPropsDirty & HierarchicalProperty.MASKS)
				owner.invalidate();
			else
				owner.invalidateHierarchicalProperty(HierarchicalProperty.MASKS);
			// The owner's cache local root holds the same own masks, but the
			// owner's IHP walk does not reach it.
			if (owner._localNode) {
				if (this._invalidatingProperty === HierarchicalProperty.SCENE_POSITION)
					owner._localNode.invalidate();
				else
					owner._localNode.invalidateHierarchicalProperty(HierarchicalProperty.MASKS);
			}
		});
	}

	/**
	 * @internal
	 */
	public isInvisible(): boolean {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.VISIBLE) {
			this._invisible = this.transformDisabled
				? false
				: !this.container.visible || this.parent?.isInvisible();

			this._hierarchicalPropsDirty ^= HierarchicalProperty.VISIBLE;
		}

		return this._invisible;
	}

	public isIntersectingRay(
		_rootEntity: INode,
		_rayPosition: Vector3D,
		_rayDirection: Vector3D,
		_pickGroup: PickGroup
	): boolean {
		return true;
	}

	/**
	 *
	 * @returns {boolean}
	 */
	public isRenderable(): boolean {
		// if container is invisible - all child nodes automatically invisible to
		return  this.getMaskId() != -1 || !this.isInvisible() && this.getColorTransform()._isRenderable();
	}

	/**
	 *
	 * @returns {boolean}
	 */
	public isCastingShadow(): boolean {
		return true;
	}

	/**
	 * @param traverser
	 */
	public acceptTraverser(traverser: IPartitionTraverser): void {
		this._invalid = false;

		//get the sub-traverser for this node, if different, terminate this traversal
		if (traverser.node != this && traverser !== traverser.getTraverser(this))
			return;

		if (!traverser.enterNode(this))
			return;

		traverser.applyEntity(this);

		for (let i: number = 0; i < this._numChildNodes; i++)
			this._childNodes[i].acceptTraverser(traverser);

		// a bitmap mask is visited last, so renderers apply it over all other content of this node.
		// Only this visit is flagged: any other visit of the mask node is rejected by its mask id.
		const bitmapMaskNode: ContainerNode | undefined = this.bitmapMaskNode;
		if (bitmapMaskNode) {
			traverser.isBitmapMaskVisit = true;
			bitmapMaskNode.acceptTraverser(traverser);
			traverser.isBitmapMaskVisit = false;
		}
	}

	public addChildAt(entity: IContainer, index: number): ContainerNode {
		const node = (<PartitionNode> this._pool).getNode(entity);

		node.setParent(this);

		if (index == this._numChildNodes)
			this._childNodes.push(node);
		else
			this._childNodes.splice(index, 0, node);

		this._numChildNodes++;

		this.invalidate();

		return node;
	}

	public removeChildAt(index: number): ContainerNode {
		this._numChildNodes--;

		const node: ContainerNode = (index === this._numChildNodes)
			? this._childNodes.pop()
			: this._childNodes.splice(index, 1)[0];

		node.setParent(null);

		this.invalidate();

		return node;
	}

	public getChildAt(index: number): ContainerNode {
		return this._childNodes.length > index ? this._childNodes[index] : null;
	}

	public startDrag(): void {
		this._isDragEntity = true;
	}

	public stopDrag(): void {
		this._isDragEntity = false;
	}

	public isDragEntity(): boolean {
		return this._isDragEntity;
	}

	public isMouseDisabled(): boolean {
		return this.isInvisible() || !this.container.mouseEnabled || this.parent?.isMouseChildrenDisabled();
	}

	public isMouseChildrenDisabled(): boolean {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.MOUSE_ENABLED) {
			this._mouseChildrenDisabled = !this.container.mouseChildren || this.parent?.isMouseChildrenDisabled();

			this._hierarchicalPropsDirty ^= HierarchicalProperty.MOUSE_ENABLED;
		}

		return this._mouseChildrenDisabled;
	}

	public isDescendant(node: INode): boolean {
		let parent: INode = this;
		while (parent.parent) {
			parent = parent.parent;
			if (parent == node)
				return true;
		}

		return false;
	}

	public invalidateHierarchicalProperty(property: HierarchicalProperty): void {

		const propertyDirty: number = (this._hierarchicalPropsDirty ^ property) & property;
		// A set SCENE_POSITION bit means this node has not recomputed since
		// it last moved, not that it is not moving again, so still invalidate.
		if (!propertyDirty && property !== HierarchicalProperty.SCENE_POSITION) {
			// MASKS can stay dirty on a mask that was never resolved as an
			// owner (a bitmap mask is not visited with getMaskOwners). A type
			// flip still has to reach applied owners so the stencil is baked.
			// Only when this node is the IHP origin: a parent walk would
			// otherwise recache owners on every inherited MASKS pulse.
			if ((property & HierarchicalProperty.MASKS)
				&& (!this._parent || this._parent._invalidatingProperty === undefined))
				this._invalidateAppliedMaskOwners();
			return;
		}

		// Set before propagating, so a child's invalidate() reaching this
		// node does not mark it invalid for a move that is only a move.
		this._invalidatingProperty = property;

		if ((property & HierarchicalProperty.SCENE_TRANSFORM_POSITION) && this === this.partitionNode.globalNode)
			this.partitionNode.partition.globalTransformVersion++;

		// A sibling mask in the parent (same parent container as this
		// node's scene node, which shares this container) is not
		// independent, but if that parent is not in this walk the cache
		// moved relative to the mask. Record it here for CacheRenderer.
		if (property === HierarchicalProperty.SCENE_POSITION) {
			this._recacheSiblingMask = this._hasSiblingMaskInParent
				&& !(this._parent && this._parent.parent
					&& this._parent.parent._invalidatingProperty === HierarchicalProperty.SCENE_POSITION);
		}

		if (propertyDirty) {
			this._hierarchicalPropsDirty |= propertyDirty;

			for (let i = 0; i < this._childNodes.length; ++i)
				this._childNodes[i].invalidateHierarchicalProperty(property);

			if (this._pickObjectNode)
				this._pickObjectNode.invalidateHierarchicalProperty(property);

			if (this._scrollRectNode)
				this._scrollRectNode.invalidateHierarchicalProperty(property);

			if (property & HierarchicalProperty.COLOR_TRANSFORM) {
				this.dispatchEvent(this._invalidateColorTransformEvent
					|| (this._invalidateColorTransformEvent = new ContainerNodeEvent(ContainerNodeEvent.INVALIDATE_COLOR_TRANSFORM)));
			}

			// The stage elements of a sliced shape depend on the scale9 owner and
			// on the scale between the shape and that owner. A newly dirty SCALE9
			// bit means the owner may have changed. A transform change only
			// matters when the cached owner is set and SCALE9 is not pending (a
			// pending SCALE9 has already notified). A pure position move never does.
			if ((propertyDirty & HierarchicalProperty.SCALE9)
				|| ((property & HierarchicalProperty.SCENE_TRANSFORM)
					&& this._scale9Container
					&& !(this._hierarchicalPropsDirty & HierarchicalProperty.SCALE9))) {
				this.dispatchEvent(this._invalidateScale9Event
					|| (this._invalidateScale9Event = new ContainerNodeEvent(ContainerNodeEvent.INVALIDATE_SCALE9)));
			}

			if (property & HierarchicalProperty.SCENE_TRANSFORM_POSITION) {
				this._positionDirty = true;
				this._inverseMatrix3DDirty = true;

				// A position-only move has its own event, so listeners can
				// treat it as a translation.
				this.dispatchEvent((property & HierarchicalProperty.SCENE_TRANSFORM)
					? this._invalidateMatrix3DEvent
						|| (this._invalidateMatrix3DEvent = new ContainerNodeEvent(ContainerNodeEvent.INVALIDATE_MATRIX3D))
					: this._invalidatePositionEvent
						|| (this._invalidatePositionEvent = new ContainerNodeEvent(ContainerNodeEvent.INVALIDATE_POSITION)));
			}
		}

		this.invalidate();

		this._invalidatingProperty = undefined;
	}

	public setParent(parent: ContainerNode | undefined): void {
		if (this._parent == parent)
			return;

		if (this._parent)
			this.clear();

		this._parent = parent;
		this._invalidateGlobalTreeState();

		this.invalidateHierarchicalProperty(HierarchicalProperty.ALL);
	}
}
