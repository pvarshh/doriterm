import { lazy, Suspense, useCallback, useState, type ReactNode } from "react";
import { LinkedFile } from "../../viewer/viewer-context.ts";
import { Button, Dialog } from "@doriface/ui";
import type { HcConnection } from "@doriface/client";
import { fileName, viewerKind } from "../../viewer/viewer-kind.ts";
import type { ViewerPatch } from "../../viewer/viewer-control.ts";

const Viewer = lazy(() => import("../../viewer/viewer-pane.tsx").then((m) => ({ default: m.ViewerPane })));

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
  const open = useCallback((file: string) => {
    setPatch({});
    setPath(file);
  }, []);
  return (
    <LinkedFile.Provider value={open}>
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
                  showLocation={false}
                  control={{
                    state: { path, root, ...patch },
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
    </LinkedFile.Provider>
  );
}
