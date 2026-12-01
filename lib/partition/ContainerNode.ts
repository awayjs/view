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
	CoordinateSystem
} from '@awayjs/core';

import { IPartitionTraverser } from './IPartitionTraverser';
import { INode } from './INode';
import { PickGroup } from '../PickGroup';
import { HierarchicalProperty } from '../base/HierarchicalProperty';
import { IContainer } from '../base/IContainer';
import { INodePool } from '../base/INodePool';
import { BlendMode, Stage, Settings as StageSettings, isNativeBlend } from '@awayjs/stage';
import { AlignmentMode } from '../base/AlignmentMode';
import { OrientationMode } from '../base/OrientationMode';
import { ContainerNodeEvent } from '../events/ContainerNodeEvent';
import { View } from '../View';

export class ContainerNode extends AbstractionBase implements INode {

	private static _nullTransform: Transform = new Transform();
	private static _tempVector3D: Vector3D = new Vector3D();
	public static nullColorTransform = new ColorTransform();

	private _invalidateMatrix3DEvent: ContainerNodeEvent;
	private _invalidateColorTransformEvent: ContainerNodeEvent;

	private _localView: View | undefined;
	private _pickObject: IContainer
	private _pickObjectNode: ContainerNode | undefined;
	private _bitmapMaskNode: ContainerNode | undefined;
	private _scrollRect: Rectangle;
	private _scrollRectNode: ContainerNode;
	private _renderToImage: boolean = false;
	private _isDragEntity: boolean;

	private _position: Vector3D = new Vector3D();
	private _positionDirty: boolean;
	private _scale9Container: IContainer;
	private _matrix3D: Matrix3D = new Matrix3D();
	private _colorTransform: ColorTransform;
	private _inverseMatrix3D: Matrix3D;
	private _inverseMatrix3DDirty: boolean = true;
	private _orientationMatrix: Matrix3D;
	private _transformDisabled: boolean = false;

	private _invisible: boolean;
	private _maskId: number = -1;
	private _mouseChildrenDisabled: boolean;
	private _maskOwners: ContainerNode[];
	private _masks: ContainerNode[] = [];
	private _hasIndependentOwnMask: boolean = false;
	private _root: INode;
	private _globalRoot: INode;

	private _parent: ContainerNode | undefined;
	private _invalidatingProperty: HierarchicalProperty | undefined;
	private _childNodes: ContainerNode[] = [];
	private _numChildNodes: number = 0;

	public _hierarchicalPropsDirty: HierarchicalProperty = HierarchicalProperty.ALL;
	public _collectionMark: number;// = 0;

	public get parent(): ContainerNode | undefined {
		return this._parent;
	}

	public get globalRoot(): INode {
		if (this._globalRoot)
			return this._globalRoot;
		const poolRoot = (<INodePool> this._pool).globalRoot;
		if (poolRoot)
			return poolRoot;
		const root = this.root;
		if (root !== this)
			return root.globalRoot;
		return root;
	}

	public set globalRoot(value: INode) {
		this._globalRoot = value;
	}

	public get container(): IContainer {
		return this._useWeak ? (<WeakRef<IContainer>> this._asset).deref() : <IContainer> this._asset;
	}

	public get pickObjectNode(): ContainerNode | undefined {
		const container = this.container;
		if (this._pickObject != container.pickObject) {
			this._pickObject = container.pickObject;

			if (this._pickObject) {
				this._pickObjectNode = (<INodePool> this._pool).getNode(this._pickObject);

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
		const { blendMode, filters, cacheAsBitmap } = this.container;
		this._renderToImage = this.isRenderable() && (
			cacheAsBitmap ||
			filters && filters.length > 0 ||
			Boolean(blendMode && blendMode !== BlendMode.NORMAL && (StageSettings.USE_NON_NATIVE_BLEND || isNativeBlend(blendMode)))
		);

		if (!this._renderToImage)
			this._localView = undefined;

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

		// Only take a node in this pool when the mask itself is a cache.
		// A stencil sibling would otherwise leave an unparented local
		// node that getMasks prefers over the scene node, baking the
		// mask in the wrong space.
		if (mask && this.renderToImage && ContainerNode._containerRendersToImage(mask)) {
			const node: ContainerNode = (<INodePool> this._pool).getNode(mask);

			const bitmapMaskNode = node.renderToImage ? node : undefined;

			if (this._bitmapMaskNode != bitmapMaskNode) {

				if (this._bitmapMaskNode)
					this._releaseBitmapMaskNode();

				this._bitmapMaskNode = bitmapMaskNode;
			}
		} else if (this._bitmapMaskNode) {
			this._releaseBitmapMaskNode();

			this._bitmapMaskNode = undefined;
		}

		return this._bitmapMaskNode;
	}

	private _releaseBitmapMaskNode(): void {
		const node = this._bitmapMaskNode;
		// An unparented local node exists only as a bitmap-mask handle.
		// Leaving it registered makes getMasks prefer it for a later
		// stencil and bake it in the wrong space. A scene-pool node, or
		// a parented local descendant, stays in the tree.
		if ((<INodePool> this._pool).globalRoot && node.poolId === this.poolId && !node.parent)
			node.onClear();
		else
			node.clear();
	}

	public get scrollRect(): Rectangle {
		const container = this.container;
		const scrollRect = container.scrollRect;

		if (!!this._scrollRect != !!scrollRect) {
			this._scrollRect = scrollRect;

			if (this._scrollRect) {
				this._scrollRectNode = (<INodePool> this._pool).getNode(container.getScrollRectPrimitive());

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

	public set transformDisabled(value: boolean) {
		if (this._transformDisabled == value)
			return;

		this._transformDisabled = value;
	}

	public get transformDisabled(): boolean {
		return this._transformDisabled;
	}

	public get poolId(): number {
		return this._pool.id;
	}

	public getNode(container: IContainer): ContainerNode {
		return (<INodePool> this._pool).getNode(container);
	}


	public get root(): INode {
		if (!this._root) {
			const pool = <INodePool> this._pool;
			if (pool.rootNode) {
				this._root = pool.rootNode;
			} else {
				const rootContainer = pool.rootContainer || <IContainer> <unknown> pool;
				this._root = (this.container == rootContainer) ? this : pool.getNode(rootContainer);
			}
		}
		return this._root;
	}

	public getScale9Container(): IContainer {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.SCALE9) {
			const container: IContainer = this.container;
			this._scale9Container = container.scale9Grid ? container : this._parent?.getScale9Container();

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

	public getMatrix3D(): Matrix3D {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.SCENE_TRANSFORM_POSITION) {
			const container: IContainer = this.container;

			// A cache local root is parented to the outer scene node of the
			// same container. That parent already holds the absolute matrix;
			// do not compose the container transform again. The CacheRenderer
			// view's inverted projection (see RendererBase._initRender) maps
			// these absolute values into cache space, as on current dev.
			if (this._parent && this._parent.container === container) {
				this._matrix3D.copyFrom(this._parent.getMatrix3D());
			} else if (!this._transformDisabled) {
				this._matrix3D.copyFrom(container.transform.matrix3D);

				if (container._registrationMatrix3D) {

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

				// scrollRect-masks are childs of the object that have the scrollRect applied
				// to support scrolling we need to:
				// 		- move objects with scrollRect by negative scrollRect position
				// 		- move scrollRect-masks by positive scrollRect position

				if (container.scrollRect)
					this._matrix3D.prependTranslation(-container.scrollRect.x, -container.scrollRect.y, 0);

			} else {
				this._matrix3D.copyFrom(ContainerNode._nullTransform.matrix3D);
			}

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

			if (!this._colorTransform)
				this._colorTransform = new ColorTransform();

			if (this._parent && this._parent.container === container) {
				this._colorTransform.copyFrom(this._parent.getColorTransform() || container.transform.colorTransform);
			} else if (this._parent && this._parent.getColorTransform()) {
				this._colorTransform.copyFrom(this._parent.getColorTransform());
				// we MUST prepend real transform in cached phase, but reset in cached image render phase
				this._colorTransform.prepend(container.transform.colorTransform);
			} else {
				this._colorTransform.copyFrom(container.transform.colorTransform);
			}

			/*
			// if we will use getter - it return empty blend in USE_UNSAFE_BLEND = false
			if ((<any> container)._blendMode === BlendMode.OVERLAY) {
				// apply 0.5 alpha for object with `overlay` because we not support it now
				this._colorTransform.alphaMultiplier *= 0.5;
			}*/

		}

		return this._colorTransform || ContainerNode.nullColorTransform;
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
		// Outside own masks: getNode on the global (scene) root so the
		// local pool does not init an ancestor. Inside masks already
		// have a node in this pool (from addChildAt).
		const getMaskNode = (mask: IContainer): ContainerNode => {
			const existing = mask._containerNodes[this._pool.id];
			if (existing)
				return existing;
			const globalRoot = <ContainerNode> this.globalRoot;
			if (globalRoot)
				return globalRoot.getNode(mask);
			return this.getNode(mask);
		};

		if (timelineMasks) {
			const len = timelineMasks.length;
			this._masks.length = len;

			for (let i = 0; i < len; i++) {
				this._masks[i] = getMaskNode(timelineMasks[i]);
			}
			if (scriptMask && !timelineMasks.includes(scriptMask))
				this._masks.push(getMaskNode(scriptMask));

		} else if (scriptMask) {
			this._masks = [getMaskNode(scriptMask)];
		} else {
			this._masks.length = 0;
		}

		if (this.scrollRect)
			this._masks.push(this._scrollRectNode);

		// Own masks only: a non-descendant is baked into this cache but
		// does not move with it. Inherited ancestor masks stay on the quad
		// and are not listed here.
		this._hasIndependentOwnMask = false;
		for (let i = 0; i < this._masks.length; i++) {
			if (!this._masks[i].isDescendant(this)) {
				this._hasIndependentOwnMask = true;
				break;
			}
		}

		return this._masks;
	}

	/**
	 * True when an own mask (see getMasks) is not a descendant of this node.
	 * Stored when the mask list is rebuilt; do not recompute on read.
	 */
	public get hasIndependentOwnMask(): boolean {
		return this._hasIndependentOwnMask;
	}

	public getMaskOwners(): ContainerNode[] {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.MASKS) {
			const masks = this.getMasks(true);
			// A pool root (the scene root, or a cache local root) keeps
			// its own masks and does not inherit a parent's.
			this._maskOwners = (this.root !== this && this._parent?.getMaskOwners() && this.getMaskId() == -1)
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

	public init(container: IContainer, pool: INodePool) {
		super.init(container, pool, true);

		const rootContainer = pool.rootContainer || <IContainer> <unknown> pool;
		// A pool root is its own root. Child nodes resolve ._root lazily
		// in the root getter, because AbstractionSet only records this
		// node after init returns, and a cache root already has children.
		if (container == rootContainer)
			this._root = this;

		container._initNode(this);

		container._containerNodes[pool.id] = this;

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

	public onClear(): void {
		const container: IContainer = this.container;

		// Notify owners before this node is unregistered.
		this._invalidateAppliedMaskOwners();

		if (this._bitmapMaskNode) {
			this._bitmapMaskNode.clear();
			this._bitmapMaskNode = undefined;
		}

		if (container)
			delete container._containerNodes[this._pool.id];

		this._localView = null;

		this._maskOwners = null;
		this._hasIndependentOwnMask = false;
		this._root = null;
		this._globalRoot = null;

		this._masks.length = 0;

		if (this._pickObject) {
			this._pickObject = null;
			this._pickObjectNode.setParent(undefined);
			this._pickObjectNode = null;
		}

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
		this._maskOwners = null;
		this._hasIndependentOwnMask = false;
		// Owners must be notified while this node's abstractions are
		// still intact; after super.clear() a MASKS invalidation can
		// re-enter a half-cleared renderer.
		this._invalidateAppliedMaskOwners();

		super.clear();

		for (let i: number = 0; i < this._masks.length; i++)
			this._masks[i].clear();

		for (let i: number = 0; i < this._numChildNodes; i++)
			this._childNodes[i].clear();

		if (this._pickObject)
			this._pickObjectNode.clear();

		if (this._bitmapMaskNode)
			this._bitmapMaskNode.clear();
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

		// The parent is already propagating this property, so the child's
		// call back is redundant. A local root (pool root with a parent)
		// does not bubble at all: the outer node already receives the
		// same change from its own tree, and bubbling would re-enter
		// the CacheRenderer.
		if (this._parent
			&& this._parent._invalidatingProperty === undefined
			&& this.root !== this)
			this._parent.invalidate();

		// A mask node (scene or local) notifies the same-pool owner so a
		// baked sibling or shared mask invalidates the CacheRenderer. Inside
		// masks already reach it through the scene tree; this covers own
		// masks that are not descendants of the owner. Skip when the owner
		// is already in an IHP walk (an inside mask would otherwise re-enter)
		// or when a descendant reports a position-only move.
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
			// IHP MASKS early-returns when the bit is already set, and would
			// not invalidate the CacheRenderer. Still poke the owner then.
			if (owner._hierarchicalPropsDirty & HierarchicalProperty.MASKS)
				owner.invalidate();
			else
				owner.invalidateHierarchicalProperty(HierarchicalProperty.MASKS);
		});
	}

	/**
	 * @internal
	 */
	public isInvisible(): boolean {
		if (this._hierarchicalPropsDirty & HierarchicalProperty.VISIBLE) {
			this._invisible = this._transformDisabled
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

		//get the sub-traverser for the partition, if different, terminate this traversal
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
		const node = (<INodePool> this._pool).getNode(entity);

		// A pool root is already parented to its outer node. An outside
		// mask's init can walk into that container; only getNode, do not
		// re-parent the root into the mask's tree.
		if (node.root === node)
			return node;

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

			if (property & HierarchicalProperty.SCENE_TRANSFORM_POSITION) {
				this._positionDirty = true;
				this._inverseMatrix3DDirty = true;

				this.dispatchEvent(this._invalidateMatrix3DEvent
					|| (this._invalidateMatrix3DEvent = new ContainerNodeEvent(ContainerNodeEvent.INVALIDATE_MATRIX3D)));
			}
		}

		this.invalidate();

		this._invalidatingProperty = undefined;
	}

	public setParent(parent: ContainerNode | undefined): void {

		if (this._parent)
			this.clear();

		this._parent = parent;

		this.invalidateHierarchicalProperty(HierarchicalProperty.ALL);
	}
}
