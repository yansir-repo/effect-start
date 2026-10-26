import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { css } from "styled-system/css";
import { Button } from "@/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuRadioItem,
  MenuRadioItemGroup,
  MenuTrigger,
} from "@/components/ui/menu";
import { currentTheme, setTheme, subscribeTheme, THEMES, type Theme } from "./theme.ts";

const LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };
const ICON = { light: SunIcon, dark: MoonIcon, system: MonitorIcon } as const;

/** The trigger's icon is the resolved scheme (the `_dark` condition), so it needs no state. */
export function ThemeToggle() {
  // The server cannot know the stored preference, so it renders "system".
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "system" as const);

  const choose = ({ value }: { readonly value: string }) => {
    setTheme(THEMES.find((candidate) => candidate === value) ?? "system");
  };

  return (
    <Menu positioning={{ placement: "bottom-end", gutter: 4 }}>
      <MenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Theme" data-testid="theme-toggle">
          <SunIcon className={css({ _dark: { display: "none" } })} />
          <MoonIcon className={css({ display: "none", _dark: { display: "block" } })} />
        </Button>
      </MenuTrigger>
      <MenuContent className={css({ width: "36" })}>
        <MenuRadioItemGroup value={theme} onValueChange={choose}>
          {THEMES.map((value) => {
            const Icon = ICON[value];
            return (
              <MenuRadioItem key={value} value={value} data-testid={`theme-${value}`}>
                <Icon />
                {LABEL[value]}
              </MenuRadioItem>
            );
          })}
        </MenuRadioItemGroup>
      </MenuContent>
    </Menu>
  );
}
