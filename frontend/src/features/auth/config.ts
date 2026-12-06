export type AuthMode = "login" | "register" | "temporary" | "forgot" | "reset" | "verify" | "resend";
export const authTitles: Record<AuthMode, string> = {
  login: "Welcome back", register: "Create your account", temporary: "Choose your own password",
  forgot: "Forgot your password?", reset: "Reset your password", verify: "Verify your email", resend: "Send another verification email",
};
