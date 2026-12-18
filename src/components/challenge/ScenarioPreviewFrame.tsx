import type { ReactNode } from "react";

export function ScenarioPreviewFrame({ children }: { children: ReactNode }) {
  return (
    <div className="recorded-stage">
      <div className="scenario-screen">
        <div className="scenario-preview">
          <div className="scenario-backdrop" aria-hidden="true" />
          {children}
        </div>
      </div>
    </div>
  );
}
