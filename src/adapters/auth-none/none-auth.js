// src/adapters/auth-none/none-auth.js — the Auth port (src/ports/auth.js)
// for a relay with no login (/auth-config is 404): does nothing, never calls
// back, no user. The page shows no login button with it.

/** @returns {import("../../ports/auth.js").Auth} */
export function createNoneAuth(){
  const nothing = async () => {};
  return {
    available: false,
    signInGoogle: nothing, signInEmail: nothing, signUpEmail: nothing,
    resetPassword: nothing, resendConfirm: nothing, signOut: nothing,
    onToken(){},
    user: () => null,
  };
}
