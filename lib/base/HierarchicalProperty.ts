/**
 *
 */
export enum HierarchicalProperty {
	/**
	 *
	 */
	MOUSE_ENABLED = 1,

	/**
	 *
	 */
	VISIBLE = 2,

	/**
	 *
	 */
	MASK_ID = 4,

	/**
	 *
	 */
	MASKS = 8,

	/**
	 *
	 */
	COLOR_TRANSFORM = 16,

	/**
	 *
	 */
	SCENE_TRANSFORM = 32,

	/**
	 *
	 */
	SCALE9 = 64,

	/**
	 *
	 */
	SCENE_POSITION = 128,

	/**
	 * SCENE_TRANSFORM | SCENE_POSITION
	 */
	SCENE_TRANSFORM_POSITION = 160,

	/**
	 *
	 */
	ALL = 255,
}