import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  SignIn,
  SignUp,
  OAuthConsent,
  Show,
  RedirectToSignIn,
  useClerk,
} from "@clerk/react";
import { accountRoute } from "./routes";
import { DesktopEntry } from "./DesktopEntry";
import { desktopContinuation, desktopFormUrl } from "./desktop-entry";
import { accountLocation, subscribeAccountLocation } from "./navigation";
import symbol from "../../desktop/public/brand/mivlet-symbol-light.png";

export function Message({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="account-message">
      <img src={symbol} width="110" height="61" alt="Mivlet" />
      <h1>{title}</h1>
      <p>{children}</p>
    </section>
  );
}

function CompleteDesktop({ authorizationUrl }: { authorizationUrl?: string }) {
  const clerk = useClerk();
  const started = useRef(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (authorizationUrl && !started.current) {
      started.current = true;
      void clerk.redirectWithAuth(authorizationUrl).catch(() => setError(true));
    }
  }, [authorizationUrl, clerk]);
  return (
    <Message
      title={
        authorizationUrl ? "Returning to Mivlet" : "Browser sign-in complete"
      }
    >
      {authorizationUrl ? (
        <>
          {error
            ? "Could not finish authorization. "
            : "Finishing desktop authorization… "}
          {error && (
            <button
              className="account-continue"
              onClick={() => {
                setError(false);
                void clerk
                  .redirectWithAuth(authorizationUrl)
                  .catch(() => setError(true));
              }}
            >
              Continue to Mivlet
            </button>
          )}
        </>
      ) : (
        "This browser session is signed in. Open Log in in Mivlet to connect it to your workspace; you can reuse this account."
      )}
    </Message>
  );
}

export function AccountPage() {
  useSyncExternalStore(subscribeAccountLocation, accountLocation);
  const route = accountRoute(window.location.pathname);
  if (route === "desktop-entry") return <DesktopEntry />;
  let continuation: string | undefined;
  let signInUrl = "/sign-in";
  let signUpUrl = "/sign-up";
  if (
    route === "sign-in" ||
    route === "sign-up" ||
    route === "complete" ||
    route === "consent"
  ) {
    try {
      const entry = desktopContinuation(
        window.location.search,
        import.meta.env.VITE_CLERK_ISSUER?.trim() ?? "",
        import.meta.env.VITE_CLERK_OAUTH_CLIENT_ID?.trim() ?? "",
        window.sessionStorage,
      );
      if (entry) {
        continuation = entry.authorizationUrl;
        signInUrl = desktopFormUrl(
          { ...entry, mode: "sign-in" },
          window.location.origin,
        );
        signUpUrl = desktopFormUrl(
          { ...entry, mode: "sign-up" },
          window.location.origin,
        );
      }
    } catch {
      return (
        <Message title="Account unavailable">
          Start again from Mivlet to open your account.
        </Message>
      );
    }
  }
  if (route === "consent")
    return (
      <>
        <Show when="signed-in">
          <OAuthConsent />
        </Show>
        <Show when="signed-out">
          <RedirectToSignIn redirectUrl={window.location.href} />
        </Show>
      </>
    );
  if (route === "sign-up")
    return (
      <SignUp
        routing="path"
        path="/sign-up"
        signInUrl={signInUrl}
        forceRedirectUrl={continuation ? "/complete" : undefined}
        signInForceRedirectUrl={continuation ? "/complete" : undefined}
      />
    );
  if (route === "sign-in")
    return (
      <SignIn
        routing="path"
        path="/sign-in"
        signUpUrl={signUpUrl}
        forceRedirectUrl={continuation ? "/complete" : undefined}
        signUpForceRedirectUrl={continuation ? "/complete" : undefined}
      />
    );
  if (route === "not-found")
    return (
      <Message title="Page not found">
        <a href="/sign-in">Go to log in</a>
      </Message>
    );
  return (
    <>
      <Show when="signed-out">
        <RedirectToSignIn />
      </Show>
      <Show when="signed-in">
        <CompleteDesktop authorizationUrl={continuation} />
      </Show>
    </>
  );
}
