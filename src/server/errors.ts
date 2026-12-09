import { Schema } from 'effect'

// Typed errors. In Effect, failures are part of a function's type
// (`Effect<Success, Error, Requirements>`), so callers see exactly what can
// go wrong and handle it with `Effect.catchTag("ApplicationNotFound", ...)`
// instead of try/catch + instanceof guessing.

export class ApplicationNotFound extends Schema.TaggedError<ApplicationNotFound>()('ApplicationNotFound', {
  id: Schema.String,
}) {
  override get message() {
    return 'Application not found'
  }
}

/** Anything the database driver threw. `cause` keeps the original error for logs. */
export class DatabaseError extends Schema.TaggedError<DatabaseError>()('DatabaseError', {
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'Database error'
  }
}

export class DatabaseNotConfigured extends Schema.TaggedError<DatabaseNotConfigured>()('DatabaseNotConfigured', {}) {
  override get message() {
    return 'No database configured. Set a HYPERDRIVE binding or DATABASE_URL secret.'
  }
}

export class ClassifierError extends Schema.TaggedError<ClassifierError>()('ClassifierError', {
  classifier: Schema.String,
  cause: Schema.Defect(),
}) {}

export class NotSignedIn extends Schema.TaggedError<NotSignedIn>()('NotSignedIn', {}) {
  override get message() {
    return 'Please sign in again'
  }
}

/** A required secret or var is missing. `name` says which, so the fix is obvious from the log. */
export class NotConfigured extends Schema.TaggedError<NotConfigured>()('NotConfigured', {
  name: Schema.String,
}) {
  override get message() {
    return `Server is missing configuration: ${this.name}. See README → "Google sign-in and the optional Gmail API sync".`
  }
}

/** Google said the grant is no longer valid (revoked, expired, password changed). The person must reconnect. */
export class MailAuthError extends Schema.TaggedError<MailAuthError>()('MailAuthError', {
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'Gmail access has expired. Reconnect Gmail to keep syncing.'
  }
}

/** Any other failure talking to Google (network, 5xx, quota). Retried on the next run. */
export class MailError extends Schema.TaggedError<MailError>()('MailError', {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Gmail request failed (${this.operation})`
  }
}

/** The OAuth callback couldn't complete (bad state, denied consent, missing scope). */
export class OAuthError extends Schema.TaggedError<OAuthError>()('OAuthError', {
  reason: Schema.String,
}) {
  override get message() {
    return `Google sign-in failed: ${this.reason}`
  }
}

export class TokenCryptoError extends Schema.TaggedError<TokenCryptoError>()('TokenCryptoError', {
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'Could not decrypt a stored token'
  }
}

/** The sign-in provider (Clerk) failed or returned an account we can't use. */
export class AuthProviderError extends Schema.TaggedError<AuthProviderError>()('AuthProviderError', {
  provider: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'Sign-in failed. Please try again.'
  }
}
