import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Route, Routes } from "react-router-dom";
import "bootstrap/dist/css/bootstrap.min.css";
import "@fontsource/raleway/400.css";
import "@fontsource/raleway/500.css";
import "@fontsource/raleway/700.css";
import { AuthProvider } from "./lib/auth";
import SignInGate from "./components/SignInGate";
import Library from "./pages/Library";
import ExamRunner from "./pages/ExamRunner";
import Results from "./pages/Results";
import Upload from "./pages/Upload";
import "./styles.css";

function App() {
  return (
    <HashRouter>
      <div className="wrapper container-fluid p-0">
        <SignInGate>
          <Routes>
            <Route path="/" element={<Library />} />
            <Route path="/exam/:id" element={<ExamRunner />} />
            <Route path="/results/:attemptId" element={<Results />} />
            <Route path="/upload" element={<Upload />} />
          </Routes>
        </SignInGate>
      </div>
    </HashRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
