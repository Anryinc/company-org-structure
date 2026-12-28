import { setApiHandler } from "../api.js";
import { setPhotoResolver } from "../photos.js";
import { bindDemoStore, demoApi, getDemoStore } from "./api.js";
import { createDemoStore } from "./store.js";
import { browserStorage } from "./storage.js";

export function installStaticDemo(): void {
  const store = createDemoStore(browserStorage());
  bindDemoStore(store);
  setApiHandler(demoApi);
  setPhotoResolver((photoId) => getDemoStore().photoUrl(photoId) ?? "");
}
