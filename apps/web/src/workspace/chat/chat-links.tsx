import { lazy, Suspense, useContext, createContext, useState, type ReactNode } from "react";
import { Button, Dialog } from "@doriface/ui";
import type { HcConnection } from "@doriface/client";
import { fileName, viewerKind } from "../../viewer/viewer-kind.ts";
import type { ViewerPatch } from "../../viewer/viewer-control.ts";

const Viewer = lazy(() => import("../../viewer/viewer-pane.tsx").then((m) => ({ default: m.ViewerPane })));
const FileLink = createContext<((path: string) => void) | null>(null);
export const useChatFileLink = () => useContext(FileLink);

export function ChatLinks({
  connection,
  root,
  on,
  children,
}: {
  connection: HcConnection;
  root: string;
  on: string | null;
  children: ReactNode;
}) {
  const [path, setPath] = useState("");
  const [patch, setPatch] = useState<ViewerPatch>({});
  function open(file: string) {
    setPatch({});
    setPath(file);
  }
  return (
    <FileLink.Provider value={open}>
      {children}
      {path && (
        <Dialog
          open
          title={fileName(path)}
          className="w-[min(58rem,calc(100%-2rem))]"
          onOpenChange={(shown) => {
            if (!shown) setPath("");
          }}
          actions={<Button onClick={() => setPath("")}>Close</Button>}
        >
          <div className="flex h-[65dvh] flex-col">
            <Suspense fallback="Opening file…">
              {root && root !== "/" ? (
                <Viewer
                  key={path}
                  connection={connection}
                  kind={viewerKind(path)}
                  path={path}
                  on={on}
                  containedRoot={root}
                  control={{
                    state: { path, root, ...(on ? { on } : {}), ...patch },
                    onChange: (change) => setPatch((old) => ({ ...old, ...change })),
                  }}
                />
              ) : (
                <p>The project folder for this message is unavailable.</p>
              )}
            </Suspense>
          </div>
        </Dialog>
      )}
    </FileLink.Provider>
  );
}
