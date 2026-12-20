// What `routeShapeOf` reports of a routed link whose shape breaks the kit's (re-exported by types.ts).

/**
 * How a routed link's path breaks the kit's shape (`link-shape`), in its drawing units: only what it breaks is set.
 */
export interface RouteShape {
  /** The link: its `data-entity-id`, or its `data-edge-key`. */
  id: string
  /** Whether it declares it is drawn square (`data-projections-route-shape="square"`): then `link-shape` fails, not advises. */
  square?: boolean
  /** The length of each straight run that is neither horizontal nor vertical. */
  diagonal?: number[]
  /** Each curve that isn't a quarter circle square to the page: how far it turns and its radius. */
  curves?: {degrees: number; radius: number}[]
  /** Each quarter turn's radius that is neither the standard one nor a smaller one using up a short leg. */
  radii?: number[]
  /**
   * Each S that shifts sideways by less than two standard turns with bends and a slant, but stretches further along
   * than a brief S may (two standard turns), slants longer, or bends wider: how far it shifts, reaches and slants.
   */
  swoops?: {shift: number; extent: number; slant: number}[]
  /** How many corners are drawn without a turn: two straight runs meeting at an angle. */
  kinks?: number
}
