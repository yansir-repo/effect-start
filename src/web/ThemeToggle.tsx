import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { SegmentGroup, SegmentGroupItem } from "@/components/ui/segment-group";
import { currentTheme, setTheme, subscribeTheme, THEMES, type Theme } from "./theme.ts";

const LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };
const ICON = { light: SunIcon, dark: MoonIcon, system: MonitorIcon } as const;

/**
 * Light / dark / system as one radio group. Which segment looks chosen is the
 * `on` condition on `<html data-theme>` (set by the boot script before paint),
 * not the group's state: the server cannot know the stored preference and
 * renders "system", and styling from `data-state` would show that until
 * hydration.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "system" as const);

  return (
    <SegmentGroup
      aria-label="Theme"
      data-testid="theme-toggle"
      value={theme}
      onValueChange={({ value }) =>
        setTheme(THEMES.find((candidate) => candidate === value) ?? "system")
      }
    >
      {THEMES.map((value) => {
        const Icon = ICON[value];
        return (
          <SegmentGroupItem
            key={value}
            value={value}
            label={LABEL[value]}
            title={LABEL[value]}
            data-theme-option={value}
            data-testid={`theme-${value}`}
          >
            <Icon />
          </SegmentGroupItem>
        );
      })}
    </SegmentGroup>
  );
}
