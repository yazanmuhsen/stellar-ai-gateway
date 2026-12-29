// The limit meter: a number, and a tape of fine lines that moves under a fixed needle. One line is
// 0.0001, so that a payment far below a cent still moves it by an amount you can see.
import { formatUnits, parseUnits } from './stellar.js';

const SVG = 'http://www.w3.org/2000/svg';
const UNITS_PER_LINE = 1000; // 0.0001
const LINES_PER_LABEL = 10;
const LINE_GAP = 9; // pixels
const NEEDLE = 0.6; // of the width
const MOVE_MS = 1100;
const LIMITS_KEY = 'limits'; // what was allowed in this browser. The gateway knows only what is left

export const still = matchMedia('(prefers-reduced-motion: reduce)');

/** Drop needless zeros but keep two decimals: "0.1000000" becomes "0.10". */
export function shortAmount(amount) {
  return amount.replace(/(\.\d\d\d*?)0+$/, '$1');
}

/** The limit that this browser last set for a wallet and asset: { units, until }, or undefined. */
export function savedLimit(address, code) {
  return JSON.parse(localStorage.getItem(LIMITS_KEY) ?? '{}')[`${address} ${code}`];
}

export function saveLimit(address, code, limit) {
  const limits = JSON.parse(localStorage.getItem(LIMITS_KEY) ?? '{}');
  limits[`${address} ${code}`] = limit;
  localStorage.setItem(LIMITS_KEY, JSON.stringify(limits));
}

export class Meter {
  constructor(number, tape) {
    this.number = number;
    this.tape = tape;
    this.units = null; // what is shown now
    this.limit = null;
    this.moving = 0;
    new ResizeObserver(() => this.draw(this.units)).observe(tape);
  }

  /** `amount` as the gateway writes it. `limit` in units, or null if this browser does not know it. */
  show(amount, limit) {
    const target = Number(parseUnits(amount));
    const isSameLimit = this.limit === limit;
    this.limit = limit;
    const from = this.units;
    this.units = target;
    if (from === target) return this.draw(target);
    // Only a payment moves the tape. Another asset, a new limit or the first look sets it at once.
    if (from === null || !isSameLimit || target > from || still.matches) return this.set(target);
    this.move(from, target);
  }

  clear() {
    this.moving += 1;
    this.units = null;
    this.limit = null;
    this.number.textContent = 'No limit yet';
    this.draw(null);
  }

  set(units) {
    this.moving += 1;
    this.number.textContent = shortAmount(formatUnits(BigInt(units)));
    this.draw(units);
  }

  move(from, to) {
    this.moving += 1;
    const move = this.moving;
    const started = performance.now();
    const frame = (now) => {
      if (move !== this.moving) return;
      const part = Math.min((now - started) / MOVE_MS, 1);
      if (part === 1) return this.set(to);
      const eased = 1 - (1 - part) ** 4;
      const units = Math.round(from + (to - from) * eased);
      this.number.textContent = formatUnits(BigInt(units));
      this.draw(units);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** Left of the needle is money that is left. Right of it, up to the limit, is what was used. */
  draw(units) {
    const { width, height } = this.tape.getBoundingClientRect();
    if (!width) return;
    const needle = Math.round(width * NEEDLE);
    const parts = [];
    if (units !== null) {
      const x = (value) => needle + ((value - units) / UNITS_PER_LINE) * LINE_GAP;
      const zero = Math.max(x(0), 0);
      if (units > 0) {
        parts.push(shape('rect', { class: 'money', x: zero, y: 0, width: needle - zero, height }));
      }
      if (this.limit !== null && this.limit > units) {
        const end = Math.min(x(this.limit), width);
        parts.push(shape('rect', { class: 'used', x: needle, y: 0, width: end - needle, height }));
      }
      const first = Math.max(Math.ceil((units - (needle / LINE_GAP) * UNITS_PER_LINE) / UNITS_PER_LINE), 0);
      let lines = '';
      for (let line = first; x(line * UNITS_PER_LINE) <= width; line += 1) {
        const at = x(line * UNITS_PER_LINE).toFixed(1);
        const isLabelled = line % LINES_PER_LABEL === 0;
        lines += `M${at} 0V${isLabelled ? 16 : line % 5 === 0 ? 11 : 7}`;
        if (isLabelled && Math.abs(at - needle) > 20) { // not under the needle
          const label = shape('text', { x: at, y: 31 });
          label.textContent = (line / 10_000).toFixed(3);
          parts.push(label);
        }
      }
      parts.push(shape('path', { class: 'lines', d: lines }));
    }
    parts.push(shape('path', { class: 'needle', d: `M${needle} 0V${height}` }));
    this.tape.replaceChildren(...parts);
  }
}

function shape(name, attributes) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}
