import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** The one place class names are merged: later utilities win over earlier ones. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
