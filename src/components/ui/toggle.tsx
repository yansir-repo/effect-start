import { Toggle as ArkToggle } from "@ark-ui/react/toggle";
import type { ComponentProps } from "react";
import { cx } from "styled-system/css";
import { toggle, type ToggleVariantProps } from "styled-system/recipes";

/** Ark's toggle: a button whose state is `aria-pressed` (`_on` in the recipe). */
function Toggle({
  className,
  variant,
  size,
  ...props
}: ComponentProps<typeof ArkToggle.Root> & ToggleVariantProps) {
  return <ArkToggle.Root className={cx(toggle({ variant, size }), className)} {...props} />;
}

export { Toggle };
