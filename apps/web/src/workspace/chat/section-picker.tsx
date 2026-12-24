import { useState } from "react";
import { Button, Dialog, Input, Menu, MenuCheckboxItem, MenuItem, MenuSeparator } from "@doriface/ui";
import { Plus, Star } from "lucide-react";

export interface SidebarSection {
  name: string;
  channels: string[];
}

export function SectionPicker({
  id,
  label,
  favorite,
  sections,
  moveChannel,
}: {
  id: string;
  label: string;
  favorite: boolean;
  sections: SidebarSection[];
  moveChannel: (id: string, destination: boolean | string) => void;
}) {
  const [name, setName] = useState<string | null>(null);
  const sectionName = name?.trim() ?? "";
  const validSection =
    !!sectionName &&
    !["Starred", "Channels", "Direct messages", ...sections.map((s) => s.name)].some(
      (n) => n.toLowerCase() === sectionName.toLowerCase(),
    );
  return (
    <>
      <Menu
        className="channel-section-picker"
        alignOffset={-64}
        modal={false}
        align="start"
        trigger={
          <button type="button" className="move-channel" aria-label={label} title={label}>
            <Star size={18} fill={favorite ? "currentColor" : "none"} />
          </button>
        }
      >
        <div className="section-picker-caption">Move to…</div>
        <MenuCheckboxItem closeOnClick checked={favorite} onCheckedChange={(checked) => moveChannel(id, checked)}>
          <Star size={16} aria-hidden /> Starred
        </MenuCheckboxItem>
        {sections.map((section) => (
          <MenuCheckboxItem
            closeOnClick
            key={section.name}
            checked={section.channels.includes(id)}
            onCheckedChange={(checked) => moveChannel(id, checked ? section.name : false)}
          >
            {section.name}
          </MenuCheckboxItem>
        ))}
        <MenuSeparator />
        <MenuItem icon={<Plus />} onClick={() => setName("")}>
          {sections.length ? "Create section" : "Create your first section"}
        </MenuItem>
      </Menu>
      {name !== null && (
        <Dialog
          open
          title="Create a sidebar section"
          onOpenChange={(shown) => {
            if (!shown) setName(null);
          }}
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (validSection) {
                moveChannel(id, sectionName);
                setName(null);
              }
            }}
          >
            <label>
              Section name
              <Input autoFocus maxLength={80} value={name} onValueChange={(value) => setName(value)} />
            </label>
            {sectionName && !validSection && <p role="alert">A section already uses this name.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setName(null)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={!validSection}>
                Create
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
