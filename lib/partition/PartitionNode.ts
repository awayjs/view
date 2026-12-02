import { AbstractionBase, AbstractionSet, IAbstraction, IAbstractionPool, IAsset } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { ContainerNode } from './ContainerNode';
import { Partition } from './Partition';

/**
 * A data point in a Partition: the pool of ContainerNodes for the
 * container tree under one root.
 *
 * A PartitionNode is an abstraction of its root IContainer, held by weak
 * reference, and clears itself when that container is disposed. A cache
 * local tree gets its own PartitionNode, abstracting the cache owner (see
 * ContainerNode.getLocalNode), so its nodes stay apart from the scene
 * nodes. The scene root and the local trees of one hierarchy come from
 * the same Partition, held on this.partition.
 */
export class PartitionNode extends AbstractionBase implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly abstractions: AbstractionSet;

	/**
	 * The Partition this PartitionNode was created from. Local
	 * PartitionNodes for caches under this tree come from the same
	 * Partition.
	 */
	public partition: Partition;

	constructor() {
		super();
		this.abstractions = new AbstractionSet(this);
	}

	/**
	 * The node of the scene root. Set when that node is created, or copied
	 * from the owning PartitionNode for a cache local tree.
	 */
	public rootNode: ContainerNode;

	public get root(): IContainer {
		return this._useWeak ? (<WeakRef<IContainer>> this._asset).deref() : <IContainer> this._asset;
	}

	public init(root: IContainer, partition: Partition): void {
		super.init(root, partition, true);

		this.partition = partition;
	}

	public onClear(): void {
		this.abstractions.forEach((node: IAsset) => (<ContainerNode> node).onClear());

		this.rootNode = null;
		this.partition = null;

		super.onClear();
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return PartitionNode._store.length ? PartitionNode._store.pop() : new ContainerNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		PartitionNode._store.push(abstraction);
	}

	public getNode(container: IContainer): ContainerNode {
		return this.abstractions.getAbstraction<ContainerNode>(container);
	}
}
