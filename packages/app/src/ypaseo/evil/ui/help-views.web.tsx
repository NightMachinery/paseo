// YPaseo fork: see YPASEO.md. Renders the open help view, if any (engine/help.web.ts opens them).
import { createPortal } from "react-dom";
import { useEvilUiStore, type EvilHelpState } from "../engine/store";
import { EvilBindings } from "./help-bindings.web";
import { EvilCheatsheet } from "./help-cheatsheet.web";
import { EvilDescribeCommand, EvilDescribeKey } from "./help-describe.web";

function HelpView({ help }: { help: EvilHelpState }) {
  if (help.kind === "cheatsheet") {
    return <EvilCheatsheet />;
  }
  if (help.kind === "bindings") {
    return <EvilBindings filter={help.filter} place={help.place} />;
  }
  if (help.kind === "describe-key") {
    return (
      <EvilDescribeKey
        strokes={help.strokes}
        done={help.done}
        place={help.place}
        normal={help.normal}
      />
    );
  }
  return <EvilDescribeCommand command={help.command} />;
}

export function EvilHelpViews() {
  const help = useEvilUiStore((state) => state.help);
  if (!help) {
    return null;
  }
  return createPortal(<HelpView help={help} key={help.kind} />, document.body);
}
