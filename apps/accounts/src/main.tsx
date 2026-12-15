import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import {
  ClerkProvider,
  ClerkLoading,
  ClerkLoaded,
  ClerkFailed,
} from "@clerk/react";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import { appearance, localization } from "./appearance";
import { AccountPage, Message } from "./AccountPage";
import { navigateAccountPage } from "./navigation";
import "./styles.css";
import { LegalDocument } from "../../desktop/src/components/pages/LegalDocument";
import "../../desktop/src/components/pages/legal.css";

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main className="account-page" aria-label="Mivlet account">
      {["/terms", "/privacy"].includes(window.location.pathname) ? (
        <LegalDocument
          kind={window.location.pathname === "/terms" ? "terms" : "privacy"}
        />
      ) : publishableKey ? (
        <ClerkProvider
          publishableKey={publishableKey}
          routerPush={(to) => navigateAccountPage(to)}
          routerReplace={(to) => navigateAccountPage(to, true)}
          allowedRedirectOrigins={
            import.meta.env.VITE_CLERK_ISSUER
              ? [import.meta.env.VITE_CLERK_ISSUER]
              : []
          }
          appearance={appearance}
          localization={localization}
          signInUrl="/sign-in"
          signUpUrl="/sign-up"
          signInFallbackRedirectUrl="/complete"
          signUpFallbackRedirectUrl="/complete"
        >
          <ClerkLoading>
            <Message title="Opening your account">Please wait…</Message>
          </ClerkLoading>
          <ClerkFailed>
            <Message title="Your account could not open">
              Check your connection and reload this page.
            </Message>
          </ClerkFailed>
          <ClerkLoaded>
            <AccountPage />
          </ClerkLoaded>
        </ClerkProvider>
      ) : (
        <Message title="Account setup required">
          The account service is not configured. Please contact the app owner.
        </Message>
      )}
      <footer className="mivlet-legal-footer">
        Read our{" "}
        <a href="/terms" target="_blank" rel="noopener noreferrer">
          Terms of Service
        </a>{" "}
        and{" "}
        <a href="/privacy" target="_blank" rel="noopener noreferrer">
          Privacy Policy
        </a>
      </footer>
    </main>
  </StrictMode>,
);
