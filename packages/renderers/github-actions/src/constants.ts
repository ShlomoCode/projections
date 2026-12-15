// Named sizes, thresholds, limits and timings of this package (docs/maintainers/linting.md#rules-of-our-own).

// panels.ts

/** The most cells a matrix draws as grids; past it, its runs are listed (a matrix has at most 256 runs a revision). */
export const cellLimit = 1024
/** The most runs a matrix has in a revision, GitHub's limit: what an over-limit matrix is said to exceed when it doesn't say. */
export const matrixRunLimit = 256

// stage.ts

/** Padding around the stage's content, in CSS px; at the top and bottom, at least this beside what the host overlays. */
export const stagePadding = 16

// straighten.ts

/** The least room kept between a card slid into line and its neighbours in the same column. */
export const slideClearance = 24
/** The least room kept between a card slid into line and any other arrow. */
export const routeClearance = 8
/** How close the straightened arrow may come to another arrow, away from where arrows meet at a card. */
export const shaftClearance = 4
/** How far from an arrow's ends other arrows may meet it: arrows into one card arrive at its edge together. */
export const endReach = 12

// direction.ts, straighten.ts

/** Half a CSS pixel: widths or shifts within this are equal, apart from layout's rounding (as the kit's). */
export const pixelTolerance = 0.5

// view.tsx

/** Where a view opens across before it is laid out, as a share of its width: centred. */
export const centredAcross = 0.5

// arrows.tsx

/** The fewest points a route has where its arrow can end on a card's edge: a start, two bends and an end. */
export const endedRoutePoints = 4

// layouts.tsx

/** Decimal places the opening floor's scale is reported to, so measurements differing only by float noise agree. */
export const floorScalePrecision = 1e6

// model.ts

/** Characters of a commit SHA a ref shows, as GitHub abbreviates one. */
export const shortShaLength = 7

// view.tsx (opening)

/** Room kept clear around the cards a view opens on, CSS px: the kit's default. */
export const openingMargin = 12

// staged.tsx

/**
 * Where in its own step a changed card that both revisions have swaps its Before content for its After content, as
 * shares of the step's motion (`TransitionNode.local`): around the middle, once its emphasis has risen.
 */
export const crossfadeStart = 0.3
export const crossfadeEnd = 0.7
/** Where in the swap the Before content has faded out of the card and the After content starts to fade in. */
export const swapPoint = 0.5

// anchored.ts

/**
 * How far apart, across a card's face, arrows drawn differently leave or enter it (a change beside a plain need), at
 * their change's full emphasis: as the kit spreads a face's ports, so neither line hides the other.
 */
export const facePortSpacing = 16
/** How far apart, along the flow, arrows drawn differently cross one gap between stages, at full emphasis. */
export const gapTrackSpacing = 8
