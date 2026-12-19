export class Outer<T> {
  readonly outerVal: T;
  constructor(outerVal: T) { this.outerVal = outerVal; }
  shadow<T>(inner: T) { return { outer: this.outerVal, inner }; }
}
