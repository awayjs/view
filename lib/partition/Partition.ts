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
 */
export class Partition extends AbstractionBase implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly abstractions: AbstractionSet = new AbstractionSet(this);

	/**
	 * Pool of the Partitions for the cache local trees owned by containers
	 * of this partition.
	 */
	public readonly localPartitions: PartitionPool = new PartitionPool();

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
	}

	public onClear(): void {
		this.abstractions.forEach((node: IAsset) => (<ContainerNode> node).onClear());
		this.localPartitions.abstractions.forEach((partition: IAsset) => (<Partition> partition).onClear());

		this.rootNode = null;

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
