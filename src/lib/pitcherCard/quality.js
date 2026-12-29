// The at-bat scene's swing timing and contact ring from Savant's bat tracking
// (docs/contact-replay.md §3.4, §6.2, §6.3). Pure, reveal-only like the scene that calls it.
import { clamp } from '../math/number.js'

const DEFAULT_SWING_SEC = 0.16

// §3.4. Null when any input is missing.
export function squaredUp(exitVelo, batSpeed, mph) {
  if (exitVelo == null || !(batSpeed > 0)) return null // a missing bat speed is unknown, not a measured 0 (`1.23 * null` is 0)
  const v = exitVelo / (1.23 * batSpeed + 0.2116 * mph)
  return Number.isFinite(v) ? v : null
}

// §6.2: the swing takes 0.16 s at 72 mph of bat speed, 0.14 to 0.18 s at any other.
export const swingSeconds = (batSpeed) => (batSpeed > 0 ? clamp((DEFAULT_SWING_SEC * 72) / batSpeed, 0.14, 0.18) : DEFAULT_SWING_SEC)

// §6.3: the squared-up fraction, capped at 1; 0.8 until bat speed arrives.
export const ringStrength = (su) => (su == null ? 0.8 : Math.min(1, su))
