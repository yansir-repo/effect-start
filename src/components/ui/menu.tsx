import { Menu as ArkMenu } from "@ark-ui/react/menu";
import { Portal } from "@ark-ui/react/portal";
import { CheckIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { createSlotRecipeContext } from "styled-system/jsx";
import { menu } from "styled-system/recipes";

const { withRootProvider, withContext } = createSlotRecipeContext(menu);

const Menu = withRootProvider(ArkMenu.Root);
const MenuTrigger = ArkMenu.Trigger;
const Positioner = withContext(ArkMenu.Positioner, "positioner");
const Content = withContext(ArkMenu.Content, "content");
const MenuRadioItemGroup = withContext(ArkMenu.RadioItemGroup, "itemGroup");
const Item = withContext(ArkMenu.RadioItem, "item");
const ItemIndicator = withContext(ArkMenu.ItemIndicator, "itemIndicator");

function MenuContent(props: ComponentProps<typeof Content>) {
  return (
    <Portal>
      <Positioner>
        <Content {...props} />
      </Positioner>
    </Portal>
  );
}

/** A radio item: its children are the label; the check marks the chosen one. */
function MenuRadioItem({ children, ...props }: ComponentProps<typeof Item>) {
  return (
    <Item {...props}>
      {children}
      <ItemIndicator>
        <CheckIcon />
      </ItemIndicator>
    </Item>
  );
}

export { Menu, MenuContent, MenuRadioItem, MenuRadioItemGroup, MenuTrigger };
