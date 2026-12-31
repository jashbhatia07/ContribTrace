import Workbench from "./workbench";
import { loadTrace } from "./data";
export const dynamic = "force-dynamic";
export default function Page() {
  return <Workbench initial={loadTrace()} />;
}
