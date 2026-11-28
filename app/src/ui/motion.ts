// Motion shared by every screen. Curves and durations follow one rule set:
// press 120 ms, small state changes 180–250 ms, nothing a student waits on.
// Reduced motion keeps colour and opacity changes and drops movement.

import { useSyncExternalStore } from "react";
import { AccessibilityInfo } from "react-native";
import { cubicBezier, Easing, FadeIn, FadeInDown, FadeOutDown, LinearTransition, useReducedMotion } from "react-native-reanimated";

// For CSS transitions and animations (style props).
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);
// For withTiming and layout animations (worklets).
export const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
export const easeInOut = Easing.bezier(0.77, 0, 0.175, 1);

// Layout animations skip themselves when the system asks for less motion.
// Builders are mutable (.delay() changes the builder it is called on), so a
// staggered one is always made fresh.
export const enter = (index = 0) => FadeInDown.duration(320).delay(index * 45).easing(easeOut);
export const appearAt = (delay: number) => FadeIn.duration(220).delay(delay).easing(easeOut);
export const rise = FadeInDown.duration(260).easing(easeOut);
export const sink = FadeOutDown.duration(200).easing(easeOut);
export const appear = FadeIn.duration(220).easing(easeOut);
export const reflow = LinearTransition.duration(250).easing(easeOut);

// Reanimated reads the setting once at start; one listener here also follows
// a change made while the app is open, for screens mounted before or after it.
let less: boolean | null = null; // null until Android has answered
const listeners = new Set<() => void>();
const update = (value: boolean) => {
  less = value;
  listeners.forEach((listener) => listener());
};
AccessibilityInfo.isReduceMotionEnabled().then(update, () => {});
AccessibilityInfo.addEventListener("reduceMotionChanged", update);
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useLessMotion() {
  const atStart = useReducedMotion();
  return useSyncExternalStore(subscribe, () => less) ?? atStart;
}
