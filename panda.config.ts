import { defineConfig } from "@pandacss/dev";
import base from "@pandacss/preset-base";
import { chosenThemeOption } from "./src/core/web/theme.ts";
import { recipes, slotRecipes } from "./theme/recipes.ts";

/**
 * The one token set. `strictTokens` makes any value that is not one of these
 * tokens a type error in `css()` and in the recipes, and `strictPropertyValues`
 * does the same for CSS keywords. There is no default palette (only
 * `@pandacss/preset-base`, which brings utilities and conditions, not tokens).
 *
 * Theme: `<html data-theme="light|dark|system">` (set before paint by
 * `src/core/web/theme.ts`) chooses `color-scheme`; every color is one `light-dark()`
 * pair, so light and dark are one fact per token. `_dark` is the same
 * predicate for the rare style that is not a color.
 */

/** The spacing scale (`4` is 1rem), shared by margins, paddings, gaps and sizes. */
const SPACING = [
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 24, 32, 36,
] as const;
const spacing = {
  ...Object.fromEntries(
    SPACING.map((step) => [String(step), { value: step === 0 ? "0" : `${step / 4}rem` }]),
  ),
  "1/2": { value: "50%" },
};

export default defineConfig({
  presets: [base],
  preflight: true,
  strictTokens: true,
  strictPropertyValues: true,
  jsxFramework: "react",
  include: ["./src/**/*.{ts,tsx}"],
  exclude: [],
  outdir: "styled-system",
  importMap: "styled-system",

  conditions: {
    extend: {
      dark: {
        "&:where([data-theme=dark], [data-theme=dark] *)": "@slot",
        "@media (prefers-color-scheme: dark)": {
          "&:where([data-theme=system], [data-theme=system] *)": "@slot",
        },
      },
      /** A part that contains a disabled control (a native select's wrapper). */
      hasDisabled: "&:has(:disabled)",
      /** A task row's state (`data-done` on the row, read by its parts). */
      done: "&[data-done]",
      /** Row-scoped reveal: `data-row` marks the row whose hover shows its actions. */
      rowHover: "[data-row]:hover &",
      /**
       * A toggle is on when pressed (a button), current (a link) or, for a theme
       * option, the theme `<html data-theme>` holds (right from first paint).
       */
      on: `&:is([aria-pressed=true], [data-pressed], [aria-current=page], ${chosenThemeOption})`,
      /** Inside a section whose page answers another URL than the current one. */
      switching: "[data-switching] &",
      /** A row with a write in flight (`aria-busy`): written, not yet reloaded. */
      busy: "&[aria-busy=true]",
    },
  },

  globalCss: {
    html: {
      colorScheme: "light dark",
      "--global-font-body": "fonts.sans",
      "--global-font-mono": "fonts.mono",
      "--global-color-border": "colors.border",
      "--global-color-placeholder": "colors.muted.foreground",
    },
    "[data-theme=light]": { colorScheme: "light" },
    "[data-theme=dark]": { colorScheme: "dark" },
    body: {
      minHeight: "dvh",
      bg: "background",
      color: "foreground",
      fontFamily: "sans",
      WebkitFontSmoothing: "antialiased",
    },
    "*, *::before, *::after": {
      _motionReduce: {
        animationDuration: "0.01ms !important",
        transitionDuration: "0.01ms !important",
      },
    },
  },

  theme: {
    breakpoints: { sm: "40rem", md: "48rem" },
    tokens: {
      colors: {
        transparent: { value: "transparent" },
        current: { value: "currentColor" },
      },
      spacing,
      sizes: {
        ...spacing,
        full: { value: "100%" },
        fit: { value: "fit-content" },
        dvh: { value: "100dvh" },
        xs: { value: "20rem" },
        "3xl": { value: "48rem" },
        tableBody: { value: "28rem" },
        // The assistant's message log scrolls past this height (src/tasks/web/ChatPane.tsx).
        chatLog: { value: "24rem" },
      },
      fonts: {
        sans: {
          value: [
            "ui-sans-serif",
            "system-ui",
            "-apple-system",
            '"Segoe UI"',
            '"Helvetica Neue"',
            "sans-serif",
          ],
        },
        mono: { value: ["ui-monospace", '"SF Mono"', "SFMono-Regular", "Menlo", "monospace"] },
      },
      fontSizes: {
        xs: { value: "0.75rem" },
        sm: { value: "0.875rem" },
        md: { value: "1rem" },
        lg: { value: "1.125rem" },
        "3xl": { value: "1.875rem" },
      },
      fontWeights: {
        normal: { value: "400" },
        medium: { value: "500" },
        semibold: { value: "600" },
      },
      lineHeights: {
        none: { value: "1" },
        tight: { value: "1.25" },
        snug: { value: "1.375" },
        normal: { value: "1.5" },
      },
      letterSpacings: {
        tight: { value: "-0.025em" },
        wide: { value: "0.025em" },
      },
      radii: {
        lg: { value: "0.75rem" },
        sm: { value: "calc({radii.lg} - 4px)" },
        md: { value: "calc({radii.lg} - 2px)" },
        xl: { value: "calc({radii.lg} + 4px)" },
        full: { value: "9999px" },
      },
      borderWidths: {
        thin: { value: "1px" },
        ring: { value: "3px" },
      },
      shadows: {
        xs: { value: "0 1px 2px 0 rgb(0 0 0 / 0.05)" },
        sm: { value: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)" },
        md: { value: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)" },
      },
      blurs: { md: { value: "12px" }, xs: { value: "4px" } },
      opacity: {
        hidden: { value: "0" },
        disabled: { value: "0.5" },
        dim: { value: "0.6" },
        visible: { value: "1" },
      },
      durations: { fast: { value: "100ms" }, normal: { value: "150ms" }, slow: { value: "1s" } },
      easings: { default: { value: "cubic-bezier(0.4, 0, 0.2, 1)" } },
      zIndex: { sticky: { value: 10 }, overlay: { value: 50 } },
      animations: {
        spin: { value: "spin 1s linear infinite" },
        pulse: { value: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite" },
        fadeIn: { value: "fadeIn 100ms ease-out" },
        fadeOut: { value: "fadeOut 100ms ease-in" },
        popIn: { value: "fadeIn 100ms ease-out, zoomIn 100ms ease-out" },
        popOut: { value: "fadeOut 100ms ease-in, zoomOut 100ms ease-in" },
      },
    },
    semanticTokens: {
      colors: {
        background: { value: "light-dark(#f6f5f2, #121211)" },
        foreground: { value: "light-dark(#1c1b18, #ecebe6)" },
        card: {
          DEFAULT: { value: "light-dark(#ffffff, #1a1a18)" },
          foreground: { value: "{colors.foreground}" },
        },
        popover: {
          DEFAULT: { value: "{colors.card}" },
          foreground: { value: "{colors.foreground}" },
        },
        primary: {
          DEFAULT: { value: "light-dark(#3b5bdb, #8ea2ff)" },
          foreground: { value: "light-dark(#ffffff, #10131f)" },
        },
        muted: {
          DEFAULT: { value: "light-dark(#f1f0ec, #232320)" },
          foreground: { value: "light-dark(#64625b, #a3a097)" },
        },
        accent: {
          DEFAULT: { value: "light-dark(#eaeefc, #232a45)" },
          foreground: { value: "light-dark(#2f4bc0, #b9c6ff)" },
        },
        destructive: { value: "light-dark(#c0392b, #f08a7e)" },
        border: { value: "light-dark(#e7e5df, #2a2a27)" },
        input: { value: "light-dark(#d5d2ca, #3a3935)" },
        ring: { value: "{colors.primary}" },
        /** The scrim behind the delete confirmation. */
        overlay: { value: "light-dark(rgb(0 0 0 / 0.1), rgb(0 0 0 / 0.4))" },
        priority: {
          low: { value: "#8a9a8f" },
          medium: { value: "#c58b2a" },
          high: { value: "#c0392b" },
        },
      },
    },
    keyframes: {
      spin: { to: { transform: "rotate(360deg)" } },
      pulse: { "50%": { opacity: "0.5" } },
      fadeIn: { from: { opacity: "0" } },
      fadeOut: { to: { opacity: "0" } },
      zoomIn: { from: { transform: "scale(0.95)" } },
      zoomOut: { to: { transform: "scale(0.95)" } },
    },
    recipes,
    slotRecipes,
  },
});
