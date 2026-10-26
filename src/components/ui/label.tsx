import type { ComponentProps } from "react";
import { cx } from "styled-system/css";
import { label } from "styled-system/recipes";

function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cx(label(), className)} {...props} />;
}

export { Label };
