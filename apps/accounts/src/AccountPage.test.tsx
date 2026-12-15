// @vitest-environment jsdom
import { StrictMode, type ReactNode } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AccountPage } from "./AccountPage";
import { navigateAccountPage } from "./navigation";

const auth = vi.hoisted(() => ({
  session: null as { id: string } | null,
  signOut: vi.fn(),
  redirectWithAuth: vi.fn(),
  form: vi.fn(),
}));
vi.mock("@clerk/react", () => ({
  useClerk: () => auth,
  SignIn: (props: Record<string, unknown>) => {
    auth.form(props);
    return <h1>Log in form</h1>;
  },
  SignUp: (props: Record<string, unknown>) => {
    auth.form(props);
    return <h1>Sign up form</h1>;
  },
  Show: ({ when, children }: { when: string; children: ReactNode }) =>
    Boolean(auth.session) === (when === "signed-in") ? children : null,
  RedirectToSignIn: () => <p>Sign in required</p>,
  OAuthConsent: () => <p>Consent</p>,
}));

function start(mode = "sign-in") {
  const authorization = new URL("https://clerk.example.test/oauth/authorize");
  authorization.search = new URLSearchParams({
    client_id: "desktop",
    response_type: "code",
    redirect_uri: "http://127.0.0.1:54321/callback",
    scope: "openid profile email offline_access",
    state: "s".repeat(43),
    code_challenge: "c".repeat(43),
    code_challenge_method: "S256",
  }).toString();
  window.history.replaceState(
    null,
    "",
    `/desktop/start?${new URLSearchParams({ mode, authorization_url: authorization.href })}`,
  );
  return authorization.href;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("VITE_CLERK_ISSUER", "https://clerk.example.test");
  vi.stubEnv("VITE_CLERK_OAUTH_CLIENT_ID", "desktop");
  window.sessionStorage.clear();
  auth.session = null;
  auth.signOut.mockResolvedValue(undefined);
  auth.redirectWithAuth.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it.each(["sign-in", "sign-up"])(
  "opens %s without a second document or Clerk instance",
  async (mode) => {
    start(mode);
    const navigation = vi.spyOn(window.history, "replaceState");
    render(
      <StrictMode>
        <AccountPage />
      </StrictMode>,
    );
    expect(
      await screen.findByRole("heading", {
        name: mode === "sign-in" ? "Log in form" : "Sign up form",
      }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe(`/${mode}`);
    expect(navigation).toHaveBeenCalledTimes(1);
    expect(auth.form).toHaveBeenLastCalledWith(
      expect.objectContaining({ forceRedirectUrl: "/complete" }),
    );
    expect(auth.signOut).not.toHaveBeenCalled();
  },
);

it("preserves the browser session when continuing an existing account", async () => {
  const authorization = start();
  auth.session = { id: "existing" };
  render(<AccountPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Continue with this account" }),
  );
  await waitFor(() =>
    expect(auth.redirectWithAuth).toHaveBeenCalledExactlyOnceWith(
      authorization,
    ),
  );
  expect(auth.signOut).not.toHaveBeenCalled();
});

it("returns once through Clerk after authentication, preserving the original PKCE request", async () => {
  const authorization = start("sign-up");
  render(
    <StrictMode>
      <AccountPage />
    </StrictMode>,
  );
  await screen.findByRole("heading", { name: "Sign up form" });
  auth.session = { id: "new-session" };
  act(() => navigateAccountPage("/complete", true));
  await waitFor(() =>
    expect(auth.redirectWithAuth).toHaveBeenCalledExactlyOnceWith(
      authorization,
    ),
  );
  expect(auth.signOut).not.toHaveBeenCalled();
});

it("fails closed before redirecting an invalid desktop request", async () => {
  start();
  window.history.replaceState(
    null,
    "",
    window.location.href.replace("54321", "54321%2Fother"),
  );
  render(<AccountPage />);
  await screen.findByRole("heading", { name: "Account unavailable" });
  expect(auth.redirectWithAuth).not.toHaveBeenCalled();
  expect(auth.form).not.toHaveBeenCalled();
});

it("offers a retry through Clerk when the final handoff fails", async () => {
  start();
  render(<AccountPage />);
  await screen.findByRole("heading", { name: "Log in form" });
  auth.session = { id: "new-session" };
  auth.redirectWithAuth.mockRejectedValueOnce(new Error("offline"));
  act(() => navigateAccountPage("/complete", true));
  await screen.findByText(/Could not finish authorization/);
  fireEvent.click(screen.getByRole("button", { name: "Continue to Mivlet" }));
  expect(auth.redirectWithAuth).toHaveBeenCalledTimes(2);
});
