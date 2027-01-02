import { createTheme } from "@mui/material/styles";

declare module "@mui/material/styles" {
  interface TypeBackground {
    /** Knapper og felter oven på fladen. */
    raised: string;
    /** Under musen. */
    hover: string;
    /** Et mærke, der er sat, og det samme under musen. */
    marked: string;
    markedHover: string;
  }
}

/** Farven fra temaet, hvor en sx-egenskab ikke selv slår den op. Den skifter med lyst og mørkt. */
export const themeColor = (name: "text-primary" | "background-paper" | "background-raised" | "text-secondary" | "divider") => `var(--mui-palette-${name})`;

/** Til kortet, som tegnes uden CSS. */
export const ink = "#1d2b2a";

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "data-farver" },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: "#24564f", contrastText: "#ffffff" },
        text: { primary: ink, secondary: "#4e5d5a" },
        background: { default: "#f4f6f3", paper: "#fbfcfa", raised: "#ffffff", hover: "#e6ebe4", marked: "#dbe7e1", markedHover: "#cfdfd7" },
        divider: "#cfd6cf",
      },
    },
    dark: {
      palette: {
        primary: { main: "#8fcabd", contrastText: "#10201d" },
        text: { primary: "#e4eae6", secondary: "#a8b6b1" },
        background: { default: "#101716", paper: "#17201f", raised: "#202b2a", hover: "#2a3735", marked: "#25423c", markedHover: "#2e5049" },
        divider: "#35423f",
      },
    },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: "'Hanken Grotesk Variable', system-ui, sans-serif",
    h1: { fontFamily: "Grenze, Georgia, serif", fontWeight: 600, fontSize: "2.375rem", lineHeight: 1.05 },
    h2: { fontFamily: "Grenze, Georgia, serif", fontWeight: 600, fontSize: "1.5rem", lineHeight: 1.15 },
    body1: { fontSize: "1rem", lineHeight: 1.5 },
    body2: { fontSize: "0.9375rem", lineHeight: 1.45 },
    button: { textTransform: "none", fontWeight: 600, fontSize: "0.9375rem" },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        "html, body, #root": { height: "100%" },
        body: { overflow: "hidden" },
        ":focus-visible": { outline: `3px solid #e0a400`, outlineOffset: 2 },
        "@media (prefers-reduced-motion: reduce)": { "*": { transition: "none !important", animation: "none !important" } },
        // Kortbibliotekets egne knapper og tekster findes kun i lyst.
        "[data-farver=dark]": {
          "& .maplibregl-ctrl-group": { backgroundColor: themeColor("background-raised"), "& button + button": { borderTopColor: "#35423f" }, "& .maplibregl-ctrl-icon": { filter: "invert(1)" } },
          "& .maplibregl-ctrl-scale": { backgroundColor: "rgb(23 32 31 / 0.75)", color: themeColor("text-primary"), borderColor: themeColor("text-primary") },
          "& .maplibregl-ctrl.maplibregl-ctrl-attrib": { backgroundColor: "rgb(23 32 31 / 0.75)", color: themeColor("text-primary"), "& a": { color: themeColor("text-primary") } },
        },
      },
    },
    // Uden det lægger mørkt et lysere slør over menuer og paneler, som så ikke passer til resten.
    MuiPaper: { styleOverrides: { root: { backgroundImage: "none" } } },
    // Uden det ligger beskederne under telefonens statuslinje og hak. De midterste må ikke skubbes til siden.
    MuiSnackbar: { styleOverrides: { root: { marginTop: "env(safe-area-inset-top)", marginBottom: "env(safe-area-inset-bottom)" }, anchorOriginBottomLeft: { marginLeft: "env(safe-area-inset-left)", marginRight: "env(safe-area-inset-right)" } } },
    MuiButton: { defaultProps: { disableElevation: true }, styleOverrides: { root: { minHeight: 44 } } },
    MuiButtonBase: { defaultProps: { disableRipple: true }, styleOverrides: { root: { fontFamily: "inherit" } } },
    MuiInputBase: { styleOverrides: { input: { "&::placeholder": { color: themeColor("text-secondary"), opacity: 1 } } } },
  },
});
