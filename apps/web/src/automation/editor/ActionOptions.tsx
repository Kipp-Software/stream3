import { useState } from "react";
import { CopyPlus, Folder, MoreHorizontal, Star } from "lucide-react";
import type { AutomationDefinition } from "@stream3/contracts";
import { Button } from "../../ui/Button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../../ui/Menu";
import { Dialog, DialogActions } from "../../ui/Dialog";
import { Field, Input } from "../../ui/Field";

export function ActionOptions({
  definition,
  change,
  duplicate,
  atCapacity,
}: {
  definition: AutomationDefinition;
  change: (next: AutomationDefinition) => void;
  duplicate: () => void;
  atCapacity: boolean;
}) {
  const [group, setGroup] = useState<string | null>(null);
  return (
    <>
      <Menu>
        <MenuTrigger
          render={
            <Button
              size="icon"
              aria-label="Action options"
              title="Action options"
            />
          }
        >
          <MoreHorizontal size={14} />
        </MenuTrigger>
        <MenuPopup label="Action options">
          <MenuItem
            onClick={() =>
              change({ ...definition, favorite: !definition.favorite })
            }
          >
            <Star size={14} />
            {definition.favorite ? "Remove favorite" : "Favorite"}
          </MenuItem>
          <MenuItem onClick={() => setGroup(definition.group ?? "")}>
            <Folder size={14} />
            Change group
          </MenuItem>
          <MenuItem disabled={atCapacity} onClick={duplicate}>
            <CopyPlus size={14} />
            Duplicate action
          </MenuItem>
        </MenuPopup>
      </Menu>
      {group !== null && (
        <Dialog onClose={() => setGroup(null)} title="Action group">
          <Field label="Group">
            <Input
              value={group ?? ""}
              maxLength={100}
              placeholder="Ungrouped"
              onChange={(event) => setGroup(event.target.value)}
            />
          </Field>
          <DialogActions>
            <Button onClick={() => setGroup(null)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                change({ ...definition, group: group?.trim() ?? "" });
                setGroup(null);
              }}
            >
              Apply
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
