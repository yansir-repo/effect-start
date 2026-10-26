import type { ComponentProps } from "react";
import { cx } from "styled-system/css";
import { input, type InputVariantProps } from "styled-system/recipes";

function Input({
  className,
  size,
  variant,
  ...props
}: Omit<ComponentProps<"input">, "size"> & InputVariantProps) {
  return <input className={cx(input({ size, variant }), className)} {...props} />;
}

export { Input };
