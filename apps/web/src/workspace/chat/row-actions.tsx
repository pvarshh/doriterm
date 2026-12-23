import { Menu, MenuItem } from "@doriface/ui";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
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
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { popupRef } = focus;
  useEffect(() => {
    if (!open) return;
    // Assistive activation can send a click without the pointerdown used for outside dismissal.
    function closeOutside(event: MouseEvent) {
      const path = event.composedPath();
      if (popupRef.current && path.includes(popupRef.current)) return;
      if (trigger.current && path.includes(trigger.current)) return;
      setOpen(false);
    }
    document.addEventListener("click", closeOutside, true);
    return () => document.removeEventListener("click", closeOutside, true);
  }, [open, popupRef]);
  return (
    <div className="factory-action-row">
      {children}
      <Menu
        open={open}
        onOpenChange={setOpen}
        modal={false}
        disabled={disabled ?? false}
        align="end"
        {...focus}
        trigger={
          <button
            ref={trigger}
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
