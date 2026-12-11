/** A reversible, time-based transition shared by the camera and held scanner. */
export class PlacementMotion {
  progress = 0;
  target = 0;
  readonly duration = 1.2;
  setPlaced(placed: boolean) { this.target = placed ? 1 : 0; }
  tick(dt: number) {
    const step = Math.max(0, dt) / this.duration;
    this.progress = this.target > this.progress ? Math.min(this.target, this.progress + step) : Math.max(this.target, this.progress - step);
  }
  get amount() { return this.progress * this.progress * (3 - 2 * this.progress); }
  get moving() { return Math.abs(this.progress - this.target) > .0001; }
  get grounded() { return this.target === 1 && !this.moving; }
  get eyeHeight() { return 1.7 - .82 * this.amount; }
}
