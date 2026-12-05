import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthForm } from "../features/auth/AuthForm";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ResetPasswordPage } from "../pages/ResetPasswordPage";

const SESSION = { access_token: "token", user: { id: "owner-1", email: "ali@gmail.com" } };

const mocks = vi.hoisted(() => ({
  session: null as unknown,
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("../lib/supabase", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/supabase")>();
  return {
    ...actual,
    getSupabaseClient: () => ({
      auth: {
        getSession: () => Promise.resolve({ data: { session: mocks.session } }),
        onAuthStateChange: (callback: (event: string, value: unknown) => void) => {
          callback("INITIAL_SESSION", mocks.session);
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
        resetPasswordForEmail: mocks.resetPasswordForEmail,
        updateUser: mocks.updateUser,
      },
    }),
  };
});

function renderUi(ui: React.ReactElement) {
  return render(
    <LanguageProvider>
      <MemoryRouter>{ui}</MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.session = null;
});

describe("Forgot password", () => {
  it("sends a reset link to the trimmed email and says so without revealing if the account exists", async () => {
    mocks.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    renderUi(<AuthForm />);

    await user.click(screen.getByRole("button", { name: "Forgot password?" }));
    expect(screen.getByRole("heading", { name: "Reset your password" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Email"), "  Ali@Gmail.com ");
    await user.click(screen.getByRole("button", { name: "Send reset link" }));

    await waitFor(() =>
      expect(mocks.resetPasswordForEmail).toHaveBeenCalledWith("ali@gmail.com", {
        redirectTo: `${window.location.origin}/reset-password`,
      }),
    );
    expect(await screen.findByText(/If ali@gmail.com has an account/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("checks the email before sending", async () => {
    const user = userEvent.setup();
    renderUi(<AuthForm initialMode="reset" />);
    await user.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByText(/Enter a valid email address/)).toBeInTheDocument();
    expect(mocks.resetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("Set a new password page", () => {
  it("explains an expired link and offers a new one when nobody is signed in", async () => {
    renderUi(<ResetPasswordPage />);
    expect(await screen.findByText(/This reset link has expired/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Send a new link" })).toHaveAttribute(
      "href",
      "/login?mode=reset",
    );
  });

  it("asks for the new password twice and saves it", async () => {
    mocks.session = SESSION;
    mocks.updateUser.mockResolvedValue({ data: {}, error: null });
    const user = userEvent.setup();
    renderUi(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText("New password"), "newpass1");
    await user.type(screen.getByLabelText("Type the new password again"), "newpass2");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByText("The two passwords are not the same.")).toBeInTheDocument();
    expect(mocks.updateUser).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText("Type the new password again"));
    await user.type(screen.getByLabelText("Type the new password again"), "newpass1");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    await waitFor(() => expect(mocks.updateUser).toHaveBeenCalledWith({ password: "newpass1" }));
    expect(await screen.findByText("Your new password is saved.")).toBeInTheDocument();
  });

  it("explains when the new password is the same as the old one", async () => {
    mocks.session = SESSION;
    mocks.updateUser.mockResolvedValue({ data: {}, error: { code: "same_password" } });
    const user = userEvent.setup();
    renderUi(<ResetPasswordPage />);

    await user.type(await screen.findByLabelText("New password"), "oldpass1");
    await user.type(screen.getByLabelText("Type the new password again"), "oldpass1");
    await user.click(screen.getByRole("button", { name: "Save new password" }));
    expect(
      await screen.findByText("Choose a password that is different from your old one."),
    ).toBeInTheDocument();
  });
});
