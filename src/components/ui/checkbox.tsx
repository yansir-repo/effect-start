import { Checkbox as ArkCheckbox } from "@ark-ui/react/checkbox";
import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { createSlotRecipeContext } from "styled-system/jsx";
import { checkbox } from "styled-system/recipes";

const { withProvider, withContext } = createSlotRecipeContext(checkbox);

const Root = withProvider(ArkCheckbox.Root, "root");
const Control = withContext(ArkCheckbox.Control, "control");
const Indicator = withContext(ArkCheckbox.Indicator, "indicator");
const Label = withContext(ArkCheckbox.Label, "label");

/**
 * Ark's checkbox: a `<label>` around a visually hidden native
 * `<input type="checkbox">` (the accessible control, and what a form
 * submits) and a decorative control. `label` is the accessible name; it is
 * visually hidden by the recipe.
 */
function Checkbox({
  label,
  ...props
}: Omit<ComponentProps<typeof Root>, "children"> & { readonly label: ReactNode }) {
  return (
    <Root {...props}>
      <Control>
        <Indicator>
          <CheckIcon />
        </Indicator>
      </Control>
      <Label>{label}</Label>
      <ArkCheckbox.HiddenInput />
    </Root>
  );
}

export { Checkbox };
