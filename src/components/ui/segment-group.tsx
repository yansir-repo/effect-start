import { SegmentGroup as ArkSegmentGroup } from "@ark-ui/react/segment-group";
import type { ComponentProps } from "react";
import { css, cx } from "styled-system/css";
import { toggle } from "styled-system/recipes";

/**
 * Ark's segment group: a radio group (native radios, arrow keys) shown as a
 * row of segments on a muted track. Items use the `toggle` recipe's `segment`
 * variant, so a chosen item is styled by `_on`, like the other segmented
 * controls; the caller decides what "on" means (see the `on` condition).
 */
function SegmentGroup({ className, ...props }: ComponentProps<typeof ArkSegmentGroup.Root>) {
  return (
    <ArkSegmentGroup.Root
      orientation="horizontal"
      className={cx(
        css({ display: "flex", gap: "0.5", borderRadius: "lg", bg: "muted", p: "0.5" }),
        className,
      )}
      {...props}
    />
  );
}

/** One segment: an icon, a screen-reader label and the native radio it stands for. */
function SegmentGroupItem({
  label,
  children,
  className,
  ...props
}: ComponentProps<typeof ArkSegmentGroup.Item> & { readonly label: string }) {
  return (
    <ArkSegmentGroup.Item
      className={cx(toggle({ variant: "segment", size: "icon" }), className)}
      {...props}
    >
      {children}
      <ArkSegmentGroup.ItemText className={css({ srOnly: true })}>{label}</ArkSegmentGroup.ItemText>
      <ArkSegmentGroup.ItemHiddenInput />
    </ArkSegmentGroup.Item>
  );
}

export { SegmentGroup, SegmentGroupItem };
