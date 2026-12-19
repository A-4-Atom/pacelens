import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.js";
import { ComparePage } from "./pages/ComparePage.js";
import { GuidePage } from "./pages/GuidePage.js";
import { HomePage } from "./pages/HomePage.js";
import { LoginPage } from "./pages/LoginPage.js";
import { NotFoundPage } from "./pages/NotFoundPage.js";
import { PrivacyPage } from "./pages/PrivacyPage.js";
import { ProfilePage } from "./pages/ProfilePage.js";
import { SessionPage } from "./pages/SessionPage.js";
import { SessionsPage } from "./pages/SessionsPage.js";
import { SharedSessionPage } from "./pages/SharedSessionPage.js";
import { SessionProvider } from "./state/SessionContext.js";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SessionProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/session" element={<SessionPage />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/s/:id" element={<SharedSessionPage />} />
              <Route path="/sessions" element={<SessionsPage />} />
              <Route path="/profile" element={<ProfilePage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/signup" element={<LoginPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/help/record-acc-telemetry" element={<GuidePage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </BrowserRouter>
        </SessionProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
