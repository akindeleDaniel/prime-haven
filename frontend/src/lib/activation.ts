export function activationPasswordErrors(password: string, confirmation: string): Record<string, string> {
  const errors: Record<string, string> = {};
  if (Array.from(password).length < 10) errors.password = "Use at least 10 characters.";
  if (new TextEncoder().encode(password).length > 72) errors.password = "Use no more than 72 UTF-8 bytes. Some characters use multiple bytes.";
  if (password.includes("\0")) errors.password = "Your password cannot contain a NUL character.";
  if (!confirmation) errors.confirmation = "Confirm your password.";
  else if (confirmation !== password) errors.confirmation = "The passwords do not match.";
  return errors;
}
