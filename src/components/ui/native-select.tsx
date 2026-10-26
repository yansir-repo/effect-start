import { ChevronDownIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { cx } from "styled-system/css";
import { nativeSelect, type NativeSelectVariantProps } from "styled-system/recipes";

function NativeSelect({
  className,
  size,
  ...props
}: Omit<ComponentProps<"select">, "size"> & NativeSelectVariantProps) {
  const styles = nativeSelect({ size });
  return (
    <div className={cx(styles.root, className)}>
      <select className={styles.field} {...props} />
      <ChevronDownIcon className={styles.icon} aria-hidden="true" />
    </div>
  );
}

function NativeSelectOption(props: ComponentProps<"option">) {
  return <option {...props} />;
}

export { NativeSelect, NativeSelectOption };
