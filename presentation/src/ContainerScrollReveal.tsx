import React, { type ReactNode } from 'react';

export function ContainerScrollReveal({ children }: { children: ReactNode }) {
  return <div className="launch-screen-scroll">
    <div className="launch-screen-panel">{children}</div>
  </div>;
}
