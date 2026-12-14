export function triggerHaptic(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate(pattern);
    } catch (e) {
      // Safe fail
    }
  }
}

export const haptics = {
  lightClick: () => triggerHaptic(12),
  success: () => triggerHaptic(30),
  doubleTap: () => triggerHaptic([15, 40, 15]),
  error: () => triggerHaptic([60, 40, 60]),
  warning: () => triggerHaptic([30, 30, 30]),
};
