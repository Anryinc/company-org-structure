import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/manrope/cyrillic-400.css";
import "@fontsource/manrope/cyrillic-500.css";
import "@fontsource/manrope/cyrillic-600.css";
import "@fontsource/manrope/cyrillic-700.css";
import "@fontsource/manrope/latin-400.css";
import "@fontsource/manrope/latin-500.css";
import "@fontsource/manrope/latin-600.css";
import "@fontsource/manrope/latin-700.css";
import "@fontsource/unbounded/cyrillic-600.css";
import "@fontsource/unbounded/latin-600.css";
import { App } from "./App.js";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Не найден корневой элемент");
const mount = root;

async function start(): Promise<void> {
  if (import.meta.env.VITE_STATIC_DEMO === "true") {
    const { installStaticDemo } = await import("./demo/boot.js");
    installStaticDemo();
  }
  createRoot(mount).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
