/** A plan, row or payment that does not exist or is not this user's: the route answers 404. */
export class InstallmentNotFoundError extends Error {
  constructor(message = "not found") {
    super(message);
    this.name = "InstallmentNotFoundError";
  }
}

/** The plan changed while the user was editing it: the route answers 409. */
export class InstallmentConflictError extends Error {
  constructor(message = "the plan changed while you were editing it") {
    super(message);
    this.name = "InstallmentConflictError";
  }
}

/** A plan problem the user can fix by changing the form: the route answers 400. */
export class InstallmentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InstallmentValidationError";
  }
}
