// The moving field of dots behind the headline. A payment runs through it once, in marigold.
const COLUMNS = 92;
const ROWS = 30;
const PAY_MS = 2200;

export class Field {
  /** `still` is the media query for people who want no motion: they get one quiet picture. */
  constructor(canvas, still) {
    this.canvas = canvas;
    this.still = still;
    this.pen = canvas.getContext('2d');
    this.paidAt = -Infinity;
    this.isSeen = true;
    this.running = false;
    new ResizeObserver(() => this.resize()).observe(canvas);
    new IntersectionObserver(([{ isIntersecting }]) => {
      this.isSeen = isIntersecting;
      this.run();
    }).observe(canvas);
    still.addEventListener('change', () => this.run());
  }

  pay() {
    this.paidAt = performance.now();
  }

  resize() {
    const { width, height } = this.canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio, 2);
    Object.assign(this.canvas, { width: width * scale, height: height * scale });
    this.pen.setTransform(scale, 0, 0, scale, 0, 0);
    Object.assign(this, { width, height });
    this.draw(performance.now());
  }

  run() {
    if (this.running || !this.isSeen || this.still.matches) return;
    this.running = true;
    const frame = (now) => {
      this.running = this.isSeen && !this.still.matches;
      this.draw(this.still.matches ? 0 : now);
      if (this.running) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** A plane seen from low above: far rows are close together, dim and high up. */
  draw(now) {
    const { pen, width, height } = this;
    if (!width) return;
    pen.clearRect(0, 0, width, height);
    const time = now / 2600;
    const wave = (now - this.paidAt) / PAY_MS; // 0 to 1 while a payment runs from left to right
    for (let row = 0; row < ROWS; row += 1) {
      const near = (row / (ROWS - 1)) ** 1.7;
      const spread = width * (1.05 + near * 0.9);
      for (let column = 0; column < COLUMNS; column += 1) {
        const across = column / (COLUMNS - 1);
        const x = width / 2 + (across - 0.5) * spread;
        if (x < -4 || x > width + 4) continue;
        const swell = Math.sin(across * 7 + time) * 0.6
          + Math.sin(across * 13 - row * 0.32 + time * 1.4) * 0.4
          + 1.5 * Math.exp(-(((across - 0.5) * 5.5) ** 2)) * Math.sin(row * 0.28 - time * 1.2);
        const y = height * (0.42 + near * 0.55) - swell * height * (0.035 + near * 0.06);
        const lit = wave < 1 ? Math.max(0, 1 - Math.abs(across - wave * 1.2 + 0.1) * 9) : 0;
        const light = (0.16 + near * 0.5) * (0.62 + swell * 0.28);
        pen.globalAlpha = Math.min(1, Math.max(0.05, light) + lit);
        pen.fillStyle = lit > 0.05 ? '#ffb800' : '#f1f0ea';
        const size = 0.9 + near * 1.3 + lit * 1.6;
        pen.fillRect(x, y, size, size);
      }
    }
    pen.globalAlpha = 1;
  }
}
