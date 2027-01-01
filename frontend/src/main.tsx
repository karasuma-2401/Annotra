import { createRoot } from "react-dom/client";

import { StudioTheme } from "./shared/theme";

import { StudioLocale } from "./shared/i18n";

import { ProUiProvider } from "./shared/ProUi";

import { Gate } from "./app/Gate";

import { App } from "./app/App";

import "./features/account/account.css";

import "./styles/team.css";

import "./features/insights/insights.css";

import "./features/pilot/pilot.css";

import "@radix-ui/themes/styles.css";

import "@fontsource-variable/inter";

import "./styles/editor.css";

import "./features/workspace/workspace.css";

import "./features/workflow/compare.css";

import "./features/projects/projects.css";

import "./shared/pro-ui.css";

createRoot(document.getElementById("root")!).render(
  <StudioLocale>
    <StudioTheme>
      <ProUiProvider>
        <Gate>
          <App />
        </Gate>
      </ProUiProvider>
    </StudioTheme>
  </StudioLocale>,
);
