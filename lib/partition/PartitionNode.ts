import { AbstractionBase, AbstractionSet, IAbstraction, IAbstractionPool, IAsset } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { ContainerNode } from './ContainerNode';
import { Partition } from './Partition';

/**
 * A data point in a Partition: the pool of ContainerNodes for one
 * container in the hierarchy.
 *
 * A PartitionNode is an abstraction of its root IContainer, held by weak
 * reference, and clears itself when that container is disposed. A cache
 * local tree gets its own PartitionNode, abstracting the cache owner (see
 * ContainerNode.getLocalNode), so its nodes stay apart from the scene
 * nodes. The global container and the local trees of one hierarchy come
 * from the same Partition, held on this.partition. The hierarchy's global
 * ContainerNode is this.globalNode, stored on that Partition.
 */
export class PartitionNode extends AbstractionBase implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly abstractions: AbstractionSet;

	constructor() {
		super();
		this.abstractions = new AbstractionSet(this);
	}

	public get root(): IContainer {
		return this._useWeak ? (<WeakRef<IContainer>> this._asset).deref() : <IContainer> this._asset;
	}

	/**
	 * The Partition this PartitionNode was created from. Local
	 * PartitionNodes for caches under this tree come from the same
	 * Partition.
	 */
	public get partition(): Partition {
		return <Partition> this._pool;
	}

	/**
	 * The ContainerNode of this hierarchy's global container, stored on
	 * the Partition.
	 */
	public get globalNode(): ContainerNode {
		return (<Partition> this._pool).globalNode;
	}

	public init(root: IContainer, partition: Partition): void {
		super.init(root, partition, true);
	}

	public onClear(): void {
		this.abstractions.forEach((node: IAsset) => (<ContainerNode> node).onClear());

		super.onClear();
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return PartitionNode._store.length ? PartitionNode._store.pop() : new ContainerNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		PartitionNode._store.push(abstraction);
	}

	public getNode(container: IContainer): ContainerNode {
		const node: ContainerNode = this.abstractions.getAbstraction<ContainerNode>(container);
		const adopter: ContainerNode = this.partition.adopter;

		// Parentless tops adopt the adopter node, so they share its transform.
		if (adopter && !node.parent && !container.parent && node !== adopter
			&& node !== this.globalNode && this === this.globalNode.partitionNode)
			node.setParent(adopter);

		return node;
	}

}
