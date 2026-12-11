import type { SignIn } from './signin'

// Tests never start Claude Code: test/setup.ts replaces the sign-in check
// with the answer set here. Signed out unless a test says otherwise.

let answer: SignIn = { signedIn: false, reason: '' }

export const signInForTests = () => answer

export function setSignInForTests(next: SignIn) {
  answer = next
}
