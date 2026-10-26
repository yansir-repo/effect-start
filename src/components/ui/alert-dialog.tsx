import { Dialog, useDialogContext } from "@ark-ui/react/dialog";
import { Portal } from "@ark-ui/react/portal";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { createSlotRecipeContext } from "styled-system/jsx";
import { css } from "styled-system/css";
import { dialog } from "styled-system/recipes";
import { Button } from "@/components/ui/button";

const { withRootProvider, withContext } = createSlotRecipeContext(dialog);

const Root = withRootProvider(Dialog.Root);
const Backdrop = withContext(Dialog.Backdrop, "backdrop");
const Positioner = withContext(Dialog.Positioner, "positioner");
const Content = withContext(Dialog.Content, "content");

/**
 * A confirmation: Ark's dialog with `role="alertdialog"`, so the machine
 * neither closes on an outside click nor focuses anything but the cancel
 * button (its close trigger) first. Focus is trapped while open and Escape
 * cancels. Mounted only while open: one per row would otherwise all be in
 * the DOM.
 */
function AlertDialog(props: Omit<ComponentProps<typeof Dialog.Root>, "role">) {
  return <Root role="alertdialog" lazyMount unmountOnExit {...props} />;
}

const AlertDialogTrigger = Dialog.Trigger;
const AlertDialogTitle = withContext(Dialog.Title, "title");
const AlertDialogDescription = withContext(Dialog.Description, "description");

function AlertDialogContent({ children }: { readonly children: ReactNode }) {
  return (
    <Portal>
      <Backdrop />
      <Positioner>
        <Content>{children}</Content>
      </Positioner>
    </Portal>
  );
}

function AlertDialogHeader(props: ComponentProps<"div">) {
  return <div className={css({ display: "grid", gap: "1.5" })} {...props} />;
}

function AlertDialogFooter(props: ComponentProps<"div">) {
  return (
    <div
      className={css({ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "2" })}
      {...props}
    />
  );
}

/** Cancel is the dialog's close trigger, so it is the initial focus. */
function AlertDialogCancel(props: Omit<ComponentProps<typeof Button>, "variant">) {
  return (
    <Dialog.CloseTrigger asChild>
      <Button variant="outline" {...props} />
    </Dialog.CloseTrigger>
  );
}

/** Runs its action, then closes the dialog. */
function AlertDialogAction({ onClick, ...props }: ComponentProps<typeof Button>) {
  const dialog = useDialogContext();
  return (
    <Button
      {...props}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        dialog.setOpen(false);
      }}
    />
  );
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
};
