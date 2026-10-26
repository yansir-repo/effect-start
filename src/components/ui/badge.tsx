import { ark, type HTMLArkProps } from "@ark-ui/react/factory";
import { cx } from "styled-system/css";
import { badge, type BadgeVariantProps } from "styled-system/recipes";

function Badge({ className, variant, ...props }: HTMLArkProps<"span"> & BadgeVariantProps) {
  return <ark.span className={cx(badge({ variant }), className)} {...props} />;
}

export { Badge };
