import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import UiKitPage from "../../src/pages/UiKitPage";
import "../../src/fonts.css";
import "../../src/index.css";
createRoot(document.getElementById("root")!).render(<BrowserRouter><UiKitPage /></BrowserRouter>);
