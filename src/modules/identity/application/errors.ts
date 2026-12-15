/** Raised by UserRepository.create when the email is already registered (including a lost race). */
export class EmailInUseError extends Error {
  constructor() {
    super("Email already in use");
    this.name = "EmailInUseError";
  }
}
