import { AbstractionSet, IAbstraction, IAbstractionPool, IAsset, UUID } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { PartitionNode } from './PartitionNode';

/**
 * One independent ContainerNode hierarchy.
 *
 * A Partition stores and reuses PartitionNodes, one per IContainer in
 * this hierarchy: the scene root and the cache local trees. Cleared
 * PartitionNodes are stored and reused.
 */
export class Partition implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly id: number;

	public readonly abstractions: AbstractionSet;

	constructor() {
		this.id = UUID.Next();
		this.abstractions = new AbstractionSet(this);
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return Partition._store.length ? Partition._store.pop() : new PartitionNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		Partition._store.push(abstraction);
	}

	public getPartition(container: IContainer): PartitionNode {
		return this.abstractions.getAbstraction<PartitionNode>(container);
	}
}
