// How square routes are read back and carried while they move (`routes/square.ts`, `routes/course.ts`).

/**
 * How far a heading may lean off the page's axes, as the other component of its unit vector, and still head square
 * across or along: what path data rounded to hundredths leaves of a straight run's handles, with room to spare.
 */
export const squareSlope = 0.01
/** The fewest runs a carried course has with a run beside each end free to move: two end runs and one between. */
export const freeEndRuns = 3
