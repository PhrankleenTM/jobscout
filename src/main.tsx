import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

class Boundary extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: "" };
  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : "Something went wrong." };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: "system-ui", maxWidth: 560, margin: "40px auto" }}>
        <h2 style={{ margin: 0 }}>Something went wrong</h2>
        <p style={{ color: "#555" }}>{this.state.error}</p>
        <button onClick={() => { localStorage.clear(); sessionStorage.clear(); location.href = "/"; }} style={{ padding: "10px 14px" }}>
          Sign out and reload
        </button>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(<Boundary><App /></Boundary>);
