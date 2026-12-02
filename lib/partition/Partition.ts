import { AbstractionSet, IAbstraction, IAbstractionPool, IAsset, UUID } from '@awayjs/core';

import { IContainer } from '../base/IContainer';
import { ContainerNode } from './ContainerNode';

/**
 * Pool of ContainerNodes for the container tree under one root.
 *
 * A cache local tree gets its own Partition (see ContainerNode.getLocalNode),
 * sharing the owner's root, so its nodes stay apart from the scene nodes.
 */
export class Partition implements IAbstractionPool {
	private static _store: IAbstraction[] = [];

	private _root: IContainer;

	public readonly id: number = UUID.Next();

	public readonly abstractions: AbstractionSet = new AbstractionSet(this);

	/**
	 * The node of root. Set when that node is created, or copied from the
	 * owning partition for a cache local tree.
	 */
	public rootNode: ContainerNode;

	/**
	 * Partitions of the cache local trees owned by nodes of this partition,
	 * keyed by container id.
	 */
	public localPartitions: Record<number, Partition> = {};

	constructor(root: IContainer) {
		this._root = root;
	}

	public get root(): IContainer {
		return this._root;
	}

	public requestAbstraction(_asset: IAsset): IAbstraction {
		return Partition._store.length ? Partition._store.pop() : new ContainerNode();
	}

	public storeAbstraction(abstraction: IAbstraction): void {
		Partition._store.push(abstraction);
	}

	public getNode(container: IContainer): ContainerNode {
		return container._containerNodes[this.id] || this.abstractions.getAbstraction<ContainerNode>(container);
	}
}
