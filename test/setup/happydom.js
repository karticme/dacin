import { GlobalRegistrator } from "@happy-dom/global-registrator";

// Runs before setup.js: ES imports are evaluated before a module's body, so the DOM must exist
// before any module imports Testing Library (its `screen` binds to `document` on load).
GlobalRegistrator.register({ url: "http://localhost:1208" });
