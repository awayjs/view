import { AbstractionBase, AbstractionSet, IAbstraction, IAbstractionPool, IAsset } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { ContainerNode } from './ContainerNode';
import { PartitionPool } from './PartitionPool';

/**
 * Pool of ContainerNodes for the container tree under one root.
 *
 * A Partition is an abstraction of its root IContainer, held by weak
 * reference, and clears itself when that container is disposed. A cache
 * local tree gets its own Partition, abstracting the cache owner (see
 * ContainerNode.getLocalNode), so its nodes stay apart from the scene nodes.
 * The scene root and the local trees of one hierarchy come from the same
 * PartitionPool, held on this.pool.
 */
export class Partition extends AbstractionBase implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly abstractions: AbstractionSet;

	/**
	 * The PartitionPool this Partition was created from. Local partitions
	 * for caches under this tree come from the same pool.
	 */
	public pool: PartitionPool;

	constructor() {
		super();
		this.abstractions = new AbstractionSet(this);
	}

	/**
	 * The node of the scene root. Set when that node is created, or copied
	 * from the owning partition for a cache local tree.
	 */
	public rootNode: ContainerNode;

	public get root(): IContainer {
		return this._useWeak ? (<WeakRef<IContainer>> this._asset).deref() : <IContainer> this._asset;
	}

	public init(root: IContainer, pool: PartitionPool): void {
		super.init(root, pool, true);

		this.pool = pool;
	}

	public onClear(): void {
		this.abstractions.forEach((node: IAsset) => (<ContainerNode> node).onClear());

		this.rootNode = null;
		this.pool = null;

		super.onClear();
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return Partition._store.length ? Partition._store.pop() : new ContainerNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		Partition._store.push(abstraction);
	}

	public getNode(container: IContainer): ContainerNode {
		return this.abstractions.getAbstraction<ContainerNode>(container);
	}
}
