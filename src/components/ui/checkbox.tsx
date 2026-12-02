import { Checkbox as ArkCheckbox } from "@ark-ui/react/checkbox";
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, type ComponentProps, type ReactNode } from "react";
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
  // Controlled, the native input must say what `checked` says. A click
  // toggles the native input before zag asks `onCheckedChange`; when the
  // owner does not change `checked` (it waits for the server), zag leaves
  // the input toggled, so assistive technology and the form would read a
  // state the page does not show. Every render puts it back. Remove when
  // Ark/zag syncs the hidden input to a controlled `checked` that did not move.
  const input = useRef<HTMLInputElement>(null);
  const { checked } = props;
  useEffect(() => {
    if (input.current !== null && typeof checked === "boolean") input.current.checked = checked;
  });
  return (
    <Root {...props}>
      <Control>
        <Indicator>
          <CheckIcon />
        </Indicator>
      </Control>
      <Label>{label}</Label>
      <ArkCheckbox.HiddenInput ref={input} />
    </Root>
  );
}

export { Checkbox };
