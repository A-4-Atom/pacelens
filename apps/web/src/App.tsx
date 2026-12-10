import { BrowserRouter, Route, Routes } from "react-router-dom";
import { GuidePage } from "./pages/GuidePage.js";
import { HomePage } from "./pages/HomePage.js";
import { NotFoundPage } from "./pages/NotFoundPage.js";
import { SessionPage } from "./pages/SessionPage.js";
import { SessionProvider } from "./state/SessionContext.js";

export function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/session" element={<SessionPage />} />
          <Route path="/help/record-acc-telemetry" element={<GuidePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  );
}
