/**
 * HID keyboard-wedge scanner detection.
 *
 * A USB/Bluetooth scanner in "HID keyboard emulation" mode "types" the barcode very fast
 * (typically 2–15 ms between keys) and ends with Enter (or Tab). A human types at 80–250 ms.
 * We use that timing gap to tell them apart, so the POS can:
 *   - capture scans GLOBALLY, even when focus is in the quantity box or nowhere at all,
 *   - stop the scanned characters from leaking into whatever input is focused,
 *   - still let a cashier type a barcode by hand into the search box and press Enter.
 *
 * Pure state machine: feed it (key, timestampMs) and it returns events. The browser
 * adapter (see docs/03-ux-design-system.md) wires it to `keydown` with `capture: true`.
 */

export interface ScanDetectorOptions {
  /** max gap between consecutive scanner keystrokes (ms). Default 35. */
  maxInterKeyMs?: number;
  /** minimum characters for a burst to count as a scan. Default 4. */
  minLength?: number;
  /** keys that terminate a scan. Default Enter + Tab. */
  terminators?: string[];
  /** some scanners send a prefix character (configurable in scanner settings), e.g. "§". */
  prefix?: string;
}

export type DetectorEvent =
  | { type: "scan"; code: string }
  /** the key belongs to a possible scan burst — the adapter should preventDefault() it */
  | { type: "swallow" }
  /** normal human keystroke(s); pass through. `replay` = buffered keys that turned out to be human */
  | { type: "pass"; replay: string };

export class ScanDetector {
  private buf = "";
  private lastTs = -Infinity;
  private armed = false; // prefix seen
  private readonly o: Required<ScanDetectorOptions>;

  constructor(opts: ScanDetectorOptions = {}) {
    this.o = {
      maxInterKeyMs: opts.maxInterKeyMs ?? 35,
      minLength: opts.minLength ?? 4,
      terminators: opts.terminators ?? ["Enter", "Tab"],
      prefix: opts.prefix ?? "",
    };
  }

  feed(key: string, ts: number): DetectorEvent {
    const gap = ts - this.lastTs;
    this.lastTs = ts;

    if (this.o.prefix && key === this.o.prefix) {
      this.armed = true;
      this.buf = "";
      return { type: "swallow" };
    }

    if (this.o.terminators.includes(key)) {
      const code = this.buf;
      const fastEnough = gap <= this.o.maxInterKeyMs * 3; // Enter may lag a little
      const isScan = code.length >= this.o.minLength && (this.armed || fastEnough);
      this.reset();
      if (isScan) return { type: "scan", code };
      return { type: "pass", replay: code };
    }

    if (key.length !== 1) {
      // Shift, arrows, F-keys… flush buffer as human input
      const replay = this.buf;
      this.reset();
      return { type: "pass", replay };
    }

    if (this.buf.length === 0 || this.armed || gap <= this.o.maxInterKeyMs) {
      // start or continue a candidate burst
      this.buf += key;
      return { type: "swallow" };
    }

    // slow key after buffered chars → those were human typing; this key may start a new burst
    const replay = this.buf;
    this.buf = key;
    return { type: "pass", replay };
  }

  /**
   * Call on a timer (~maxInterKeyMs after the last key). If the burst went quiet without a
   * terminator it was a human typing one character; hand it back to the focused input.
   */
  flushIfIdle(now: number): DetectorEvent | null {
    if (this.buf && !this.armed && now - this.lastTs > this.o.maxInterKeyMs) {
      const replay = this.buf;
      this.reset();
      return { type: "pass", replay };
    }
    return null;
  }

  private reset() {
    this.buf = "";
    this.armed = false;
  }
}
