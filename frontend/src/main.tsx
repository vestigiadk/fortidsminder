import "@fontsource-variable/hanken-grotesk";
import "@fontsource/grenze/600.css";
import CssBaseline from "@mui/material/CssBaseline";
import { ThemeProvider } from "@mui/material/styles";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { ApiError } from "./api/client";
import { App } from "./App";
import { Boundary } from "./components/Boundary";
import { startOffline } from "./offline";
import { theme } from "./theme";
import { startWidget } from "./widget";

const queries = new QueryClient({
  defaultOptions: {
    // Uden net svarer service workeren med det, der er gemt. Derfor skal der altid spørges.
    queries: { networkMode: "always", refetchOnReconnect: true, staleTime: 60_000, refetchOnWindowFocus: false, retry: (n, e) => n < 2 && !(e instanceof ApiError && e.status < 500) },
  },
});

startOffline();
startWidget();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider theme={theme} defaultMode="system" modeStorageKey="udseende">
      <CssBaseline />
      <QueryClientProvider client={queries}>
        <Boundary message="Der opstod en fejl i guiden."><BrowserRouter><App /></BrowserRouter></Boundary>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
