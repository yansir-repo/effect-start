/**
 * The component recipes. Ark components get slot recipes whose `slots` are
 * Ark's own anatomy (`xAnatomy.keys()`), so part names have one source: the
 * `data-scope`/`data-part` attributes Ark renders and the recipe's slots are
 * the same list. These are config recipes (evaluated by `panda codegen`), not
 * inline `sva()` calls: static extraction cannot evaluate an imported
 * `keys()` in a component file. State styling reads the attributes Ark's
 * machines emit (`data-state`, `data-checked`, `data-highlighted`, …) through
 * conditions.
 */
import { defineRecipe, defineSlotRecipe } from "@pandacss/dev";
import { checkboxAnatomy, dialogAnatomy, menuAnatomy } from "@ark-ui/react/anatomy";

/** The keyboard focus ring, one definition for every control. */
const focusRing = {
  outlineWidth: "ring",
  outlineStyle: "solid",
  outlineColor: "ring/50",
  outlineOffset: "0",
} as const;

const invalidRing = {
  borderColor: "destructive",
  outlineWidth: "ring",
  outlineStyle: "solid",
  outlineColor: "destructive/20",
} as const;

export const button = defineRecipe({
  className: "button",
  base: {
    display: "inline-flex",
    flexShrink: "0",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: "lg",
    borderWidth: "thin",
    borderColor: "transparent",
    backgroundClip: "padding-box",
    fontSize: "sm",
    fontWeight: "medium",
    whiteSpace: "nowrap",
    textDecoration: "none",
    cursor: "pointer",
    userSelect: "none",
    outline: "none",
    transitionProperty: "color, background-color, border-color, opacity",
    transitionDuration: "normal",
    _focusVisible: { borderColor: "ring", ...focusRing },
    _disabled: { pointerEvents: "none", opacity: "disabled" },
    _icon: { pointerEvents: "none", flexShrink: "0", width: "4", height: "4" },
  },
  variants: {
    variant: {
      primary: { bg: "primary", color: "primary.foreground", _hover: { bg: "primary/80" } },
      outline: {
        borderColor: "border",
        bg: "background",
        _hover: { bg: "muted", color: "foreground" },
        _dark: { borderColor: "input", bg: "input/30", _hover: { bg: "input/50" } },
      },
      ghost: {
        bg: "transparent",
        _hover: { bg: "muted", color: "foreground" },
        _expanded: { bg: "muted", color: "foreground" },
      },
      destructive: {
        bg: "destructive/10",
        color: "destructive",
        _hover: { bg: "destructive/20" },
        _focusVisible: { borderColor: "destructive/40", outlineColor: "destructive/20" },
      },
    },
    size: {
      sm: { height: "7", gap: "1", px: "2.5", borderRadius: "md", fontSize: "xs" },
      md: { height: "8", gap: "1.5", px: "2.5" },
      lg: { height: "9", gap: "1.5", px: "3" },
      icon: { width: "8", height: "8" },
      iconSm: { width: "7", height: "7", borderRadius: "md" },
      iconXs: {
        width: "6",
        height: "6",
        borderRadius: "md",
        _icon: { width: "3", height: "3" },
      },
    },
  },
  defaultVariants: { variant: "primary", size: "md" },
});

/** A pressable that is on or off: Ark's `Toggle` (aria-pressed) or a current link. */
export const toggle = defineRecipe({
  className: "toggle",
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "1",
    borderRadius: "md",
    fontSize: "sm",
    fontWeight: "medium",
    whiteSpace: "nowrap",
    textDecoration: "none",
    color: "muted.foreground",
    cursor: "pointer",
    outline: "none",
    transitionProperty: "color, background-color, box-shadow, opacity",
    transitionDuration: "normal",
    _hover: { bg: "muted", color: "foreground" },
    _focusVisible: focusRing,
    _disabled: { pointerEvents: "none", opacity: "disabled" },
    _icon: { pointerEvents: "none", flexShrink: "0", width: "4", height: "4" },
  },
  variants: {
    variant: {
      /** Stands alone; on is a filled chip. */
      ghost: { _on: { bg: "muted", color: "foreground" } },
      /** One of a segmented group on a muted track; on is lifted. */
      segment: { _on: { bg: "card", color: "foreground", boxShadow: "xs" } },
    },
    size: {
      sm: { height: "7", minWidth: "7", px: "3", fontSize: "xs" },
      icon: { width: "7", height: "7" },
    },
  },
  defaultVariants: { variant: "ghost", size: "sm" },
});

export const badge = defineRecipe({
  className: "badge",
  base: {
    display: "inline-flex",
    height: "5",
    width: "fit",
    flexShrink: "0",
    alignItems: "center",
    justifyContent: "center",
    gap: "1",
    overflow: "hidden",
    borderRadius: "full",
    borderWidth: "thin",
    borderColor: "transparent",
    px: "2",
    py: "0.5",
    fontSize: "xs",
    fontWeight: "medium",
    whiteSpace: "nowrap",
  },
  variants: {
    variant: {
      secondary: { bg: "muted", color: "foreground" },
      outline: { borderColor: "border", color: "foreground" },
    },
  },
  defaultVariants: { variant: "secondary" },
});

const control = {
  width: "full",
  minWidth: "0",
  borderRadius: "lg",
  borderWidth: "thin",
  borderColor: "input",
  bg: "transparent",
  fontSize: "sm",
  outline: "none",
  transitionProperty: "color, background-color, border-color",
  transitionDuration: "normal",
  _placeholder: { color: "muted.foreground" },
  _focusVisible: { borderColor: "ring", ...focusRing },
  _disabled: { pointerEvents: "none", cursor: "not-allowed", opacity: "disabled" },
  _invalid: invalidRing,
  _dark: { bg: "input/30" },
} as const;

export const input = defineRecipe({
  className: "input",
  base: { ...control, px: "2.5", py: "1" },
  variants: {
    size: { md: { height: "8" }, lg: { height: "9" } },
    variant: {
      outline: {},
      /** A search box on the toolbar: no border until focused. */
      filled: { borderColor: "transparent", bg: "muted", _dark: { bg: "muted" } },
    },
  },
  defaultVariants: { size: "md", variant: "outline" },
});

export const label = defineRecipe({
  className: "label",
  base: {
    display: "flex",
    alignItems: "center",
    gap: "2",
    fontSize: "sm",
    lineHeight: "none",
    fontWeight: "medium",
    userSelect: "none",
  },
});

/** A plain `<select>` with a chevron; not an Ark component, so its slots are literal. */
export const nativeSelect = defineSlotRecipe({
  className: "native-select",
  slots: ["root", "field", "icon"],
  base: {
    root: { position: "relative", width: "full", _hasDisabled: { opacity: "disabled" } },
    field: { ...control, appearance: "none", py: "1", pr: "8", pl: "2.5" },
    icon: {
      pointerEvents: "none",
      position: "absolute",
      top: "1/2",
      right: "2.5",
      width: "4",
      height: "4",
      transform: "translateY(-50%)",
      color: "muted.foreground",
    },
  },
  variants: {
    size: { md: { field: { height: "8" } }, lg: { field: { height: "9" } } },
  },
  defaultVariants: { size: "md" },
});

export const field = defineSlotRecipe({
  className: "field",
  slots: ["root", "error"],
  base: {
    root: { display: "flex", flexDirection: "column", width: "full", gap: "1.5" },
    error: { fontSize: "sm", fontWeight: "normal", color: "destructive" },
  },
});

export const alert = defineSlotRecipe({
  className: "alert",
  slots: ["root", "description", "action"],
  base: {
    root: {
      position: "relative",
      display: "grid",
      gridTemplateColumns: "auto 1fr",
      columnGap: "2",
      width: "full",
      borderRadius: "lg",
      borderWidth: "thin",
      bg: "card",
      px: "2.5",
      py: "2",
      pr: "12",
      textAlign: "left",
      fontSize: "sm",
      _icon: { width: "4", height: "4", translate: "0 0.125rem", color: "current" },
    },
    description: { fontSize: "sm", color: "muted.foreground", textWrap: "balance" },
    action: { position: "absolute", top: "2", right: "2" },
  },
  variants: {
    variant: {
      info: { root: { color: "card.foreground" } },
      destructive: {
        root: { color: "destructive" },
        description: { color: "destructive/90" },
      },
    },
  },
  defaultVariants: { variant: "info" },
});

export const checkbox = defineSlotRecipe({
  className: "checkbox",
  slots: checkboxAnatomy.keys(),
  base: {
    root: {
      position: "relative",
      display: "inline-flex",
      alignItems: "center",
      cursor: "pointer",
      _disabled: { cursor: "not-allowed" },
    },
    control: {
      display: "flex",
      width: "5",
      height: "5",
      flexShrink: "0",
      alignItems: "center",
      justifyContent: "center",
      borderRadius: "full",
      borderWidth: "thin",
      borderColor: "input",
      transitionProperty: "color, background-color, border-color",
      transitionDuration: "normal",
      _dark: { bg: "input/30" },
      _checked: { borderColor: "primary", bg: "primary", color: "primary.foreground" },
      _focusVisible: { borderColor: "ring", ...focusRing },
      _disabled: { opacity: "disabled" },
      _invalid: invalidRing,
      // A larger hit area than the visible circle.
      _after: { content: '""', position: "absolute", inset: "-2" },
    },
    indicator: { display: "grid", placeContent: "center", _icon: { width: "3.5", height: "3.5" } },
    label: { srOnly: true },
  },
});

export const dialog = defineSlotRecipe({
  className: "dialog",
  slots: dialogAnatomy.keys(),
  base: {
    backdrop: {
      position: "fixed",
      inset: "0",
      zIndex: "overlay",
      bg: "overlay",
      backdropFilter: "auto",
      backdropBlur: "xs",
      _open: { animation: "fadeIn" },
      _closed: { animation: "fadeOut" },
    },
    positioner: {
      position: "fixed",
      inset: "0",
      zIndex: "overlay",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      p: "4",
    },
    content: {
      display: "grid",
      gap: "4",
      width: "full",
      maxWidth: "xs",
      overflow: "hidden",
      borderRadius: "xl",
      borderWidth: "thin",
      bg: "popover",
      color: "popover.foreground",
      p: "4",
      boxShadow: "md",
      outline: "none",
      _open: { animation: "popIn" },
      _closed: { animation: "popOut" },
    },
    title: { fontSize: "md", fontWeight: "medium" },
    description: { fontSize: "sm", color: "muted.foreground", textWrap: "pretty" },
  },
});

export const menu = defineSlotRecipe({
  className: "menu",
  slots: menuAnatomy.keys(),
  base: {
    content: {
      zIndex: "overlay",
      minWidth: "32",
      overflow: "hidden",
      borderRadius: "lg",
      borderWidth: "thin",
      bg: "popover",
      color: "popover.foreground",
      p: "1",
      boxShadow: "md",
      outline: "none",
      _open: { animation: "popIn" },
      _closed: { animation: "popOut" },
    },
    item: {
      position: "relative",
      display: "flex",
      alignItems: "center",
      gap: "1.5",
      borderRadius: "md",
      py: "1",
      pr: "8",
      pl: "1.5",
      fontSize: "sm",
      cursor: "default",
      userSelect: "none",
      outline: "none",
      _highlighted: { bg: "accent", color: "accent.foreground" },
      _disabled: { pointerEvents: "none", opacity: "disabled" },
      _icon: { pointerEvents: "none", flexShrink: "0", width: "4", height: "4" },
    },
    itemIndicator: {
      position: "absolute",
      right: "2",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    },
  },
});

export const recipes = { button, toggle, badge, input, label };
export const slotRecipes = { nativeSelect, field, alert, checkbox, dialog, menu };
