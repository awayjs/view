import { AbstractionSet, IAbstraction, IAbstractionPool, IAsset, UUID } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import type { ContainerNode } from './ContainerNode';
import { PartitionNode } from './PartitionNode';

/**
 * One independent ContainerNode hierarchy.
 *
 * A Partition stores and reuses PartitionNodes, one per IContainer in
 * this hierarchy: the global container and the cache local trees.
 * The constructor takes the global container and creates globalNode,
 * the ContainerNode for that container. Cleared PartitionNodes are
 * stored and reused.
 */
export class Partition implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	// Global containers of every Partition.
	private static _globalContainers: WeakSet<IContainer> = new WeakSet<IContainer>();

	public readonly id: number;

	public readonly abstractions: AbstractionSet;

	public readonly globalNode: ContainerNode;

	// Bumped when the global node's transform changes.
	public globalTransformVersion: number = 0;

	constructor(global: IContainer) {
		this.id = UUID.Next();
		this.abstractions = new AbstractionSet(this);
		this.globalNode = this.getNode(global).getNode(global);
		Partition._globalContainers.add(global);
	}

	public static isGlobalContainer(container: IContainer): boolean {
		return Partition._globalContainers.has(container);
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return Partition._store.length ? Partition._store.pop() : new PartitionNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		Partition._store.push(abstraction);
	}

	public getNode(container: IContainer): PartitionNode {
		return this.abstractions.getAbstraction<PartitionNode>(container);
	}
}
