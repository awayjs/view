import { AbstractionSet, IAbstraction, IAbstractionPool, IAsset, UUID } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { Partition } from './Partition';

/**
 * Pool of Partitions for one ContainerNode hierarchy. Cleared Partitions
 * are stored and reused. The scene root and the cache local trees of that
 * hierarchy both come from this pool.
 */
export class PartitionPool implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	public readonly id: number;

	public readonly abstractions: AbstractionSet;

	constructor() {
		this.id = UUID.Next();
		this.abstractions = new AbstractionSet(this);
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return PartitionPool._store.length ? PartitionPool._store.pop() : new Partition();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		PartitionPool._store.push(abstraction);
	}

	public getPartition(container: IContainer): Partition {
		return this.abstractions.getAbstraction<Partition>(container);
	}
}
