import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { currentTheme, setTheme, subscribeTheme, THEMES, type Theme } from "./theme.ts";

const LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };
const ICON = { light: SunIcon, dark: MoonIcon, system: MonitorIcon } as const;

/** The trigger's icon is the resolved scheme (CSS `dark:`), so it needs no state. */
export function ThemeToggle() {
  // The server cannot know the stored preference, so it renders "system".
  const theme = useSyncExternalStore(subscribeTheme, currentTheme, () => "system" as const);

  const choose = (value: string) => {
    setTheme(THEMES.find((candidate) => candidate === value) ?? "system");
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Theme" data-testid="theme-toggle">
          <SunIcon className="dark:hidden" />
          <MoonIcon className="hidden dark:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        <DropdownMenuRadioGroup value={theme} onValueChange={choose}>
          {THEMES.map((value) => {
            const Icon = ICON[value];
            return (
              <DropdownMenuRadioItem key={value} value={value} data-testid={`theme-${value}`}>
                <Icon />
                {LABEL[value]}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
