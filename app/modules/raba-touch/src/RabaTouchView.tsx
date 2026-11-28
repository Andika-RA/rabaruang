import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { RabaTouchViewProps } from "./RabaTouch.types";

// No accessibility props are passed on purpose: React Native would install its
// own accessibility delegate and replace the native ExploreByTouchHelper.
export const RabaTouchView: ComponentType<RabaTouchViewProps> = requireNativeView("RabaTouch");
