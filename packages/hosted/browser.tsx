import { createRoot } from "react-dom/client";
import { fixture } from "../../scripts/fixture.ts";
import Workbench from "../../apps/web/app/workbench.tsx";
import { createSandbox } from "../../apps/web/app/sandbox.tsx";
createRoot(document.getElementById("app")!).render(
  <Workbench initial={fixture} sandbox={createSandbox()} startOpen={location.pathname === "/try"} />,
);
