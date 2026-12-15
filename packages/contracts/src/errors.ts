import { Schema } from 'effect'

// Errors a client can receive. Each one carries its HTTP status, so the
// API sends it with that status and the typed client decodes it back into
// the same class (`Effect.catchTag('ApplicationNotFound', …)` works on
// both sides). Errors only the server sees, like DatabaseError, live in
// apps/server/src/errors.ts and reach clients as a bare 500.

export class ApplicationNotFound extends Schema.TaggedError<ApplicationNotFound>()(
  'ApplicationNotFound',
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return 'Application not found'
  }
}

export class InterviewNotFound extends Schema.TaggedError<InterviewNotFound>()(
  'InterviewNotFound',
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return 'Interview round not found'
  }
}

/** No valid token, session or (with APP_PASSWORD set) no sign-in. */
export class NotSignedIn extends Schema.TaggedError<NotSignedIn>()('NotSignedIn', {}, { httpApiStatus: 401 }) {
  override get message() {
    return 'Please sign in again'
  }
}

export class WrongPassword extends Schema.TaggedError<WrongPassword>()('WrongPassword', {}, { httpApiStatus: 401 }) {
  override get message() {
    return 'Wrong password'
  }
}

/** Signed in, but not allowed: an agent token asking for a delete, or a browser request from another site. */
export class Forbidden extends Schema.TaggedError<Forbidden>()(
  'Forbidden',
  { reason: Schema.String },
  { httpApiStatus: 403 },
) {
  override get message() {
    return this.reason
  }
}

export class QuestionNotFound extends Schema.TaggedError<QuestionNotFound>()(
  'QuestionNotFound',
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return 'Question not found, or already answered'
  }
}

export class ActivityNotFound extends Schema.TaggedError<ActivityNotFound>()(
  'ActivityNotFound',
  { id: Schema.String },
  { httpApiStatus: 404 },
) {
  override get message() {
    return 'Change not found'
  }
}

/** Too old, already undone, made by you, or what it changed has changed again since. */
export class CannotUndo extends Schema.TaggedError<CannotUndo>()(
  'CannotUndo',
  { reason: Schema.String },
  { httpApiStatus: 409 },
) {
  override get message() {
    return this.reason
  }
}

/** The built-in agent can't run here: Claude Code isn't signed in on the server's computer, or didn't start. */
export class AgentUnavailable extends Schema.TaggedError<AgentUnavailable>()(
  'AgentUnavailable',
  { reason: Schema.String },
  { httpApiStatus: 503 },
) {
  override get message() {
    return this.reason
  }
}

/** Saving an IMAP login: the mail server refused it, or couldn't be reached. `reason` says which, for the person. */
export class MailLoginFailed extends Schema.TaggedError<MailLoginFailed>()(
  'MailLoginFailed',
  { reason: Schema.String },
  { httpApiStatus: 422 },
) {
  override get message() {
    return this.reason
  }
}
