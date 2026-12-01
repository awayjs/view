import { IAbstractionPool } from '@awayjs/core';

import { ContainerNode } from '../partition/ContainerNode';
import { IContainer } from './IContainer';

/**
 * A pool that can create ContainerNode abstractions. DisplayObject is the
 * usual pool (the scene tree). A CacheRenderer supplies one for its local tree.
 */
export interface INodePool extends IAbstractionPool
{
	getNode(container: IContainer): ContainerNode;

	readonly rootContainer?: IContainer;

	/** In-progress or finished pool root, when the pool tracks one. */
	readonly rootNode?: ContainerNode;

	/** Scene (or draw) root, when this pool is a cache local tree. */
	readonly globalRoot?: ContainerNode;
}
