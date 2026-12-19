/**
 * A widget, documented differently.
 */
export class Widget {
  get area(): number { return 0 }
  constructor(public readonly name: string) {}
  // Overloads keep their order; the members around them move.
  resize(width: number): void;
  resize(width: number, height: number): void;
  resize(width: number, height?: number): void {}
  static readonly version = 1
}
