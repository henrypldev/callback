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

export class InterviewNotFound extends Schema.TaggedError<InterviewNotFound>()('InterviewNotFound', {
  id: Schema.String,
}) {
  override get message() {
    return 'Interview round not found'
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
    return 'No database configured. Set DATABASE_URL.'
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

/** A required setting is missing. `name` says which, so the fix is obvious from the log. */
export class NotConfigured extends Schema.TaggedError<NotConfigured>()('NotConfigured', {
  name: Schema.String,
}) {
  override get message() {
    return `Server is missing configuration: ${this.name}. See .env.example.`
  }
}

/** The mail server refused our login (wrong app password, IMAP turned off). Retrying won't help until the config changes. */
export class MailAuthError extends Schema.TaggedError<MailAuthError>()('MailAuthError', {
  cause: Schema.Defect(),
}) {
  override get message() {
    return 'The mail server refused the login. Check IMAP_USER and IMAP_PASSWORD in .env, then restart.'
  }
}

/** Any other failure talking to the mail server (network, timeout, missing folder). Retried on the next run. */
export class MailError extends Schema.TaggedError<MailError>()('MailError', {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {
  override get message() {
    const detail = this.cause instanceof Error ? `: ${this.cause.message}` : ''
    return `Mail server request failed (${this.operation})${detail}`
  }
}
