/** Build-time flag. Vite replaces this with a constant, so production bundles can drop demo code. */
export const isStaticDemo = import.meta.env.VITE_STATIC_DEMO === "true";
