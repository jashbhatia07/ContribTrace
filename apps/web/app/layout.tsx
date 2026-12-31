import "./style.css";
import type { ReactNode } from "react";
export const metadata = {
  title: "ContribTrace · Session workbench",
  description: "Explore research lineage and measured attribution locally.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
