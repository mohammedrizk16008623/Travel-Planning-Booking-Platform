"use client";

import { Component, type ReactNode } from "react";

/** Keeps a 3D scene that fails (no WebGPU or WebGL2 here, a shader that
 * will not build) from taking the page down with it: it draws nothing
 * instead, and says so */
export class SceneGuard extends Component<{ children: ReactNode; onFail?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onFail?.();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
