import type { ComponentProps } from "react";
import { cx } from "styled-system/css";
import { field } from "styled-system/recipes";
import { Label } from "@/components/ui/label";

function Field({ className, ...props }: ComponentProps<"div">) {
  return <div role="group" className={cx(field().root, className)} {...props} />;
}

function FieldLabel(props: ComponentProps<typeof Label>) {
  return <Label {...props} />;
}

function FieldError({ className, ...props }: ComponentProps<"div">) {
  return <div role="alert" className={cx(field().error, className)} {...props} />;
}

export { Field, FieldError, FieldLabel };
