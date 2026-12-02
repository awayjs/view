import { AbstractionSet, IAbstraction, IAbstractionPool, IAsset, UUID } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { Partition } from './Partition';

/**
 * Pool of Partitions, one per IContainer. Cleared Partitions are stored
 * and reused.
 */
export class PartitionPool implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	/**
	 * The pool of the Partitions for the root containers of scenes.
	 */
	public static readonly root: PartitionPool = new PartitionPool();

	public readonly id: number = UUID.Next();

	public readonly abstractions: AbstractionSet = new AbstractionSet(this);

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
