// Motion shared by every screen. Curves and durations follow one rule set:
// press 120 ms, small state changes 180–250 ms, nothing a student waits on.
// Reduced motion keeps colour and opacity changes and drops movement.

import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { cubicBezier, Easing, FadeIn, FadeInDown, FadeOutDown, LinearTransition, useReducedMotion } from "react-native-reanimated";

// For CSS transitions and animations (style props).
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);
// For withTiming and layout animations (worklets).
export const easeOut = Easing.bezier(0.23, 1, 0.32, 1);
export const easeInOut = Easing.bezier(0.77, 0, 0.175, 1);

// Layout animations skip themselves when the system asks for less motion.
export const enter = (index = 0) => FadeInDown.duration(320).delay(index * 45).easing(easeOut);
export const rise = FadeInDown.duration(260).easing(easeOut);
export const sink = FadeOutDown.duration(200).easing(easeOut);
export const appear = FadeIn.duration(220).easing(easeOut);
export const reflow = LinearTransition.duration(250).easing(easeOut);

// Reanimated reads the setting once; this also follows a change made while the
// app is open.
export function useLessMotion() {
  const initial = useReducedMotion();
  const [less, setLess] = useState(initial);
  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setLess);
    return () => sub.remove();
  }, []);
  return less;
}
