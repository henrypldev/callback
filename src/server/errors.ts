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
