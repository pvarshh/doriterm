import { Menu, MenuItem } from "@doriface/ui";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { useSessionMenuFocus } from "../session-menu.tsx";

export function RowActions({
  children,
  title,
  kind,
  disabled,
  rename,
  remove,
}: {
  children: ReactNode;
  title: string;
  kind: "agent" | "team";
  disabled?: boolean | undefined;
  rename: () => void;
  remove: () => void;
}) {
  const focus = useSessionMenuFocus();
  return (
    <div className="factory-action-row">
      {children}
      <Menu
        align="end"
        {...focus}
        trigger={
          <button
            type="button"
            className="factory-row-more"
            disabled={disabled}
            aria-label={`Actions for ${kind} ${title}`}
          >
            <Ellipsis size={16} aria-hidden />
          </button>
        }
      >
        <MenuItem icon={<Pencil />} onClick={rename}>
          Rename {kind}
        </MenuItem>
        <MenuItem icon={<Trash2 />} destructive onClick={remove}>
          Delete {kind}…
        </MenuItem>
      </Menu>
    </div>
  );
}
