import { ark } from "@ark-ui/react/factory";
import { createSlotRecipeContext } from "styled-system/jsx";
import { alert } from "styled-system/recipes";

/** Children: an icon, an `AlertDescription`, an `AlertAction`. */
const { withProvider, withContext } = createSlotRecipeContext(alert);

const Alert = withProvider(ark.div, "root", { defaultProps: { role: "alert" } });
const AlertDescription = withContext(ark.div, "description");
const AlertAction = withContext(ark.div, "action");

export { Alert, AlertAction, AlertDescription };
