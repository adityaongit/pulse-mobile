// Weights in the person's units, for the strength screens.
import { quantity } from "@/lib/units";
import { valueText } from "@/screens/labs/parts";

/** A weight in kg as shown ("102.5 kg", "226 lb"); one decimal at most. */
export const weightText = (kg: number) => {
  const q = quantity("kg");
  return `${valueText(q.value(kg), 1)} ${q.unit}`;
};
/** A load in kg as shown, whole ("12,350 kg"). */
export const loadText = (kg: number) => {
  const q = quantity("kg");
  return `${valueText(q.value(kg), 0)} ${q.unit}`;
};
export const weightUnit = () => quantity("kg").unit;
export const toKg = (shown: number) => quantity("kg").stored(shown);
export const fromKg = (kg: number) => quantity("kg").value(kg);
