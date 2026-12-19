/** A widget. */
export class Widget {
  static readonly version = 1;
  constructor(public readonly name: string) {}
  resize(width: number): void;
  resize(width: number, height: number): void;
  resize(width: number, height?: number): void {}
  get area(): number { return 0; }
}
