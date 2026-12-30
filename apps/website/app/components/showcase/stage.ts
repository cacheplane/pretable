/** Every showcase stage is one fixed height, so a late mount moves nothing. */
export const SHOWCASE_GRID_HEIGHT = 360;

/** The stage adds its 1px border top and bottom. */
export const SHOWCASE_STAGE_HEIGHT = { base: SHOWCASE_GRID_HEIGHT + 2 };

/** Far enough ahead that ordinary scrolling never meets an unmounted grid. */
export const MOUNT_AHEAD = "600px";

/** The row under a stage: caption at the start, controls at the end. */
export const STAGE_FOOTER =
  "mt-3 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2";
