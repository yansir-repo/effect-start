import { ark, type HTMLArkProps } from "@ark-ui/react/factory";
import { cx } from "styled-system/css";
import { button, type ButtonVariantProps } from "styled-system/recipes";

/** `asChild` renders the child (a link) with the button's props and classes. */
function Button({
  className,
  variant,
  size,
  ...props
}: HTMLArkProps<"button"> & ButtonVariantProps) {
  return <ark.button className={cx(button({ variant, size }), className)} {...props} />;
}

export { Button };
